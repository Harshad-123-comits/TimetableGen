from typing import List, Dict, Tuple, Any, Set
from models import SchedulerInput, Session, Faculty, Resource, Period
from diagnostics import DiagnosticLogger
from time_utils import time_to_minutes, get_weekday, gap_crosses_break

class Candidate:
    def __init__(self, session: Session, faculty: Faculty, resource: Resource, day: str, start_period: Period, period_ids: List[str]):
        self.session = session
        self.faculty = faculty
        self.resource = resource
        self.day = day
        self.start_period = start_period
        self.period_ids = period_ids

# time helpers imported from time_utils

def is_consecutive_block(start_idx: int, duration: int, periods: List[Period], breaks: List[Any]) -> Tuple[bool, List[str]]:
    if duration <= 0 or start_idx + duration > len(periods):
        return False, []

    selected_periods = periods[start_idx : start_idx + duration]
    breaks_min = [(time_to_minutes(b.startTime), time_to_minutes(b.endTime)) for b in breaks]

    for i in range(len(selected_periods) - 1):
        curr_end = time_to_minutes(selected_periods[i].endTime)
        next_start = time_to_minutes(selected_periods[i + 1].startTime)
        if gap_crosses_break(curr_end, next_start, breaks_min):
            return False, []
        if selected_periods[i].endTime != selected_periods[i + 1].startTime:
            return False, []

    return True, [p.id for p in selected_periods]

def generate_candidates(data: SchedulerInput, logger: DiagnosticLogger) -> List[Candidate]:
    candidates: List[Candidate] = []

    # Copy & sort periods without mutating input data
    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    period_idx_by_id = {p.id: idx for idx, p in enumerate(periods)}
    num_periods = len(periods)

    faculty_map = {f.id: f for f in data.faculty}

    # Pre-index fixed occupancy from external published / EXTERNAL_FIXED timetables
    fixed_faculty_slots: Set[Tuple[str, str, str]] = set()
    fixed_resource_full_slots: Set[Tuple[str, str, str]] = set()
    fixed_resource_batch_counts: Dict[Tuple[str, str, str], int] = {}
    fixed_division_full_slots: Set[Tuple[str, str, str]] = set()
    fixed_division_any_batch_slots: Set[Tuple[str, str, str]] = set()
    fixed_batch_slots: Set[Tuple[str, str, str]] = set()
    resource_map = {r.id: r for r in data.resources}

    for occ in data.fixedOccupancy:
        for pid in occ.periodIds:
            if occ.facultyId:
                fixed_faculty_slots.add((occ.facultyId, occ.day, pid))
            if occ.resourceId:
                r_obj = resource_map.get(occ.resourceId)
                if not occ.batchIds or (r_obj and r_obj.maxSimultaneousBatches <= 1):
                    fixed_resource_full_slots.add((occ.resourceId, occ.day, pid))
                else:
                    key = (occ.resourceId, occ.day, pid)
                    fixed_resource_batch_counts[key] = fixed_resource_batch_counts.get(key, 0) + 1
            if occ.divisionId:
                if not occ.batchIds:
                    fixed_division_full_slots.add((occ.divisionId, occ.day, pid))
                else:
                    fixed_division_any_batch_slots.add((occ.divisionId, occ.day, pid))
                    for bid in occ.batchIds:
                        fixed_batch_slots.add((bid, occ.day, pid))

    # Pre-index per-day enabled period overrides (e.g., short Saturday)
    day_allowed_periods: Dict[str, Set[str]] = {}
    for ds in getattr(data.configuration, "daySchedules", []) or []:
        if ds.enabledPeriodIds:
            day_allowed_periods[ds.day] = set(ds.enabledPeriodIds)

    # Pre-index valid consecutive blocks by duration
    durations_needed = {s.durationPeriods for s in data.sessions}
    blocks_by_duration: Dict[int, List[Tuple[int, Period, Tuple[str, ...]]]] = {}
    for dur in durations_needed:
        blocks = []
        for i in range(num_periods):
            ok, pids = is_consecutive_block(i, dur, periods, data.configuration.breaks)
            if ok:
                blocks.append((i, periods[i], tuple(pids)))
        blocks_by_duration[dur] = blocks

    # Pre-index faculty availability, mandatory breaks, and leaves -> blocked (day, pid)
    faculty_blocked_slots: Dict[str, Set[Tuple[str, str]]] = {}
    faculty_allowed_slots: Dict[str, Dict[str, Set[str]]] = {}

    for f in data.faculty:
        avail_map = {a.day: set(a.availablePeriods) for a in f.availability}
        faculty_allowed_slots[f.id] = avail_map

        blocked: Set[Tuple[str, str]] = set()
        mandatory_breaks = set(f.mandatoryBreakPeriods or [])
        for day in data.configuration.days:
            for pid in mandatory_breaks:
                blocked.add((day, pid))

        for leave in f.leaves:
            leave_day = get_weekday(leave.date)
            if not leave_day:
                continue
            if not leave.fromPeriod and not leave.toPeriod:
                for p in periods:
                    blocked.add((leave_day, p.id))
            else:
                l_start = period_idx_by_id.get(leave.fromPeriod, 0)
                l_end = period_idx_by_id.get(leave.toPeriod, num_periods - 1)
                if l_start > l_end:
                    l_start, l_end = l_end, l_start
                for idx in range(l_start, l_end + 1):
                    blocked.add((leave_day, periods[idx].id))

        for (fid, day, pid) in fixed_faculty_slots:
            if fid == f.id:
                blocked.add((day, pid))

        faculty_blocked_slots[f.id] = blocked

    # Pre-index resource availability
    resource_avail_map: Dict[str, Dict[str, Set[str]]] = {}
    resource_has_restrictions: Dict[str, bool] = {}
    resource_equip_sets: Dict[str, Set[str]] = {}
    for r in data.resources:
        resource_has_restrictions[r.id] = len(r.availability) > 0
        r_days: Dict[str, Set[str]] = {}
        for a in r.availability:
            pids = a.availablePeriods if a.availablePeriods else (a.periodIds or [])
            r_days[a.day] = set(pids)
        resource_avail_map[r.id] = r_days
        resource_equip_sets[r.id] = set(r.equipmentIds)

    for session in data.sessions:
        duration = session.durationPeriods
        valid_faculty = [faculty_map[fid] for fid in session.eligibleFacultyIds if fid in faculty_map]
        if not valid_faculty:
            logger.error("NO_AVAILABLE_FACULTY", f"Session {session.id} has no eligible faculty.", session.id)
            continue

        req = session.resourceRequirement
        req_equip = set(req.requiredEquipmentIds)
        valid_resources: List[Resource] = []

        for r in data.resources:
            if req.resourceTypeId and r.resourceTypeId != req.resourceTypeId:
                continue
            if req.laboratoryMandatory and r.resourceCategory != "LAB":
                continue
            if r.capacity < req.minimumCapacity:
                continue
            if req.minimumWorkstations > 0 and r.workstations < req.minimumWorkstations:
                continue
            if req.requiredSimultaneousBatches > r.maxSimultaneousBatches:
                continue
            if req_equip and not req_equip.issubset(resource_equip_sets[r.id]):
                continue
            valid_resources.append(r)

        if not valid_resources:
            logger.error("NO_COMPATIBLE_RESOURCE", f"Session {session.id} has no compatible resources.", session.id)
            continue

        blocks = blocks_by_duration.get(duration, [])
        if not blocks:
            logger.error(
                "NO_VALID_TIME_BLOCK",
                f"Session {session.id} (duration {duration}) cannot fit into any consecutive period block without crossing a break.",
                session.id,
            )
            continue

        session_candidates: List[Candidate] = []
        is_batch_session = session.batchId is not None

        for day in data.configuration.days:
            day_enabled = day_allowed_periods.get(day)
            for _start_idx, start_period, period_ids in blocks:
                if day_enabled is not None and not all(pid in day_enabled for pid in period_ids):
                    continue
                # Check fixed occupancy on division / batch
                div_blocked = False
                for pid in period_ids:
                    if (session.divisionId, day, pid) in fixed_division_full_slots:
                        div_blocked = True
                        break
                    if not is_batch_session and (session.divisionId, day, pid) in fixed_division_any_batch_slots:
                        div_blocked = True
                        break
                    if is_batch_session and (session.batchId, day, pid) in fixed_batch_slots:
                        div_blocked = True
                        break
                if div_blocked:
                    continue
                # Filter faculty valid for (day, period_ids)
                day_faculty = []
                for f in valid_faculty:
                    avail_days = faculty_allowed_slots[f.id]
                    if day not in avail_days:
                        continue
                    avail_pids = avail_days[day]
                    blocked = faculty_blocked_slots[f.id]
                    if all(pid in avail_pids and (day, pid) not in blocked for pid in period_ids):
                        day_faculty.append(f)

                if not day_faculty:
                    continue

                # Filter resources valid for (day, period_ids)
                day_resources = []
                for r in valid_resources:
                    if resource_has_restrictions[r.id]:
                        r_days = resource_avail_map[r.id]
                        if day not in r_days:
                            continue
                        r_pids = r_days[day]
                        if not all(pid in r_pids for pid in period_ids):
                            continue

                    # Check fixed occupancy on resource
                    blocked_by_fixed = False
                    for pid in period_ids:
                        if (r.id, day, pid) in fixed_resource_full_slots:
                            blocked_by_fixed = True
                            break
                        if not is_batch_session and fixed_resource_batch_counts.get((r.id, day, pid), 0) > 0:
                            blocked_by_fixed = True
                            break
                        if is_batch_session and fixed_resource_batch_counts.get((r.id, day, pid), 0) >= r.maxSimultaneousBatches:
                            blocked_by_fixed = True
                            break
                    if not blocked_by_fixed:
                        day_resources.append(r)

                if not day_resources:
                    continue

                pid_list = list(period_ids)
                for f in day_faculty:
                    for r in day_resources:
                        session_candidates.append(Candidate(session, f, r, day, start_period, pid_list))

        if not session_candidates:
            logger.error(
                "NO_CANDIDATES",
                f"Session {session.id} cannot be scheduled (no valid time/faculty/resource combination).",
                session.id,
            )
        else:
            candidates.extend(session_candidates)

    return candidates
