from typing import List, Dict, Set, Tuple
from models import SchedulerInput, TimetableEntry, Diagnostic
from time_utils import time_to_minutes, gap_crosses_break, get_weekday


def _get_consecutive_runs(periods, breaks_min: List[Tuple[int, int]]) -> List[List[int]]:
    if not periods:
        return []
    runs: List[List[int]] = [[0]]
    for i in range(len(periods) - 1):
        curr_end = time_to_minutes(periods[i].endTime)
        next_start = time_to_minutes(periods[i + 1].startTime)
        if gap_crosses_break(curr_end, next_start, breaks_min) or periods[i].endTime != periods[i + 1].startTime:
            runs.append([i + 1])
        else:
            runs[-1].append(i + 1)
    return runs


def _matching_faculty_ids(constraint, faculty_list) -> List[str]:
    if constraint.scope == "COLLEGE":
        return [f.id for f in faculty_list]
    if constraint.scope == "DEPARTMENT":
        dept_id = str(constraint.target.get("departmentId", ""))
        return [f.id for f in faculty_list if str(f.departmentId) == dept_id]
    if constraint.scope == "FACULTY":
        fid = constraint.target.get("facultyId")
        return [str(fid)] if fid else []
    return []


def validate_timetable(data: SchedulerInput, timetable: List[TimetableEntry]) -> List[Diagnostic]:
    diagnostics: List[Diagnostic] = []

    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    period_idx_by_id = {p.id: idx for idx, p in enumerate(periods)}
    period_by_id = {p.id: p for p in periods}
    breaks_min = [(time_to_minutes(b.startTime), time_to_minutes(b.endTime)) for b in data.configuration.breaks]
    runs = _get_consecutive_runs(periods, breaks_min)
    allowed_days = set(data.configuration.days)
    day_allowed_periods: Dict[str, Set[str]] = {}
    for ds in getattr(data.configuration, "daySchedules", []) or []:
        if ds.enabledPeriodIds:
            day_allowed_periods[ds.day] = set(ds.enabledPeriodIds)

    # 1. Exactly Once
    session_counts: Dict[str, int] = {}
    for entry in timetable:
        session_counts[entry.sessionId] = session_counts.get(entry.sessionId, 0) + 1

    for s in data.sessions:
        if session_counts.get(s.id, 0) != 1:
            diagnostics.append(
                Diagnostic(
                    code="VALIDATION_EXACTLY_ONCE",
                    message=f"Session {s.id} scheduled {session_counts.get(s.id, 0)} times.",
                    sessionId=s.id,
                )
            )

    session_map = {s.id: s for s in data.sessions}
    faculty_map = {f.id: f for f in data.faculty}
    resource_map = {r.id: r for r in data.resources}

    faculty_used: Set[Tuple[str, str, str]] = set()
    resource_div_used: Set[Tuple[str, str, str]] = set()
    resource_batch_counts: Dict[Tuple[str, str, str], int] = {}
    resource_ws_used: Dict[Tuple[str, str, str], int] = {}
    division_wide_used: Set[Tuple[str, str, str]] = set()
    division_any_batch_used: Set[Tuple[str, str, str]] = set()
    batch_used: Set[Tuple[str, str, str, str]] = set()

    # Seed fixed occupancy from other published / EXTERNAL_FIXED timetables
    for occ in data.fixedOccupancy:
        for pid in occ.periodIds:
            if occ.facultyId:
                faculty_used.add((occ.facultyId, occ.day, pid))
            if occ.resourceId:
                r_key = (occ.resourceId, occ.day, pid)
                if not occ.batchIds:
                    resource_div_used.add(r_key)
                else:
                    resource_batch_counts[r_key] = resource_batch_counts.get(r_key, 0) + 1
            if occ.divisionId:
                d_key = (occ.divisionId, occ.day, pid)
                if not occ.batchIds:
                    division_wide_used.add(d_key)
                else:
                    division_any_batch_used.add(d_key)
                    for bid in occ.batchIds:
                        batch_used.add((occ.divisionId, bid, occ.day, pid))

    # Track daily/weekly workload & indices
    fac_day_mins: Dict[Tuple[str, str], int] = {}
    fac_day_periods: Dict[Tuple[str, str], int] = {}
    fac_week_mins: Dict[str, int] = {}
    fac_week_periods: Dict[str, int] = {}
    fac_day_p_indices: Dict[Tuple[str, str], Set[int]] = {}
    div_day_p_indices: Dict[Tuple[str, str], Set[int]] = {}

    for entry in timetable:
        s = session_map.get(entry.sessionId)
        if not s:
            diagnostics.append(Diagnostic(code="VALIDATION_UNKNOWN_SESSION", message=f"Unknown session {entry.sessionId}", sessionId=entry.sessionId))
            continue

        f = faculty_map.get(entry.facultyId)
        r = resource_map.get(entry.resourceId)
        if not f:
            diagnostics.append(Diagnostic(code="VALIDATION_UNKNOWN_FACULTY", message=f"Unknown faculty {entry.facultyId}", sessionId=entry.sessionId))
            continue
        if not r:
            diagnostics.append(Diagnostic(code="VALIDATION_UNKNOWN_RESOURCE", message=f"Unknown resource {entry.resourceId}", sessionId=entry.sessionId))
            continue

        if s.eligibleFacultyIds and entry.facultyId not in s.eligibleFacultyIds:
            diagnostics.append(
                Diagnostic(
                    code="VALIDATION_FACULTY_NOT_ELIGIBLE",
                    message=f"Faculty {f.id} is not eligible for session {s.id}.",
                    sessionId=s.id,
                )
            )

        if entry.day not in allowed_days:
            diagnostics.append(Diagnostic(code="VALIDATION_INVALID_DAY", message=f"Day {entry.day} is not an active working day.", sessionId=s.id))

        # Day schedule enabled period override (short Saturday etc.)
        allowed_for_day = day_allowed_periods.get(entry.day)
        if allowed_for_day is not None:
            for pid in entry.periodIds:
                if pid not in allowed_for_day:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_DAY_SCHEDULE",
                            message=f"Period {pid} is disabled on {entry.day} by daySchedules.",
                            sessionId=s.id,
                        )
                    )

        # Consecutive / break check
        if len(entry.periodIds) != s.durationPeriods:
            diagnostics.append(Diagnostic(code="VALIDATION_DURATION", message=f"Session {s.id} duration mismatch", sessionId=s.id))
        p_indices = [period_idx_by_id.get(pid) for pid in entry.periodIds]
        if any(idx is None for idx in p_indices):
            diagnostics.append(Diagnostic(code="VALIDATION_INVALID_PERIOD", message=f"Session {s.id} has unknown periodId", sessionId=s.id))
            continue
        p_indices_sorted = sorted(p_indices)
        if p_indices_sorted and periods[p_indices_sorted[0]].id != entry.startPeriodId:
            diagnostics.append(
                Diagnostic(
                    code="VALIDATION_START_PERIOD_MISMATCH",
                    message=f"Session {s.id} startPeriodId {entry.startPeriodId} does not match earliest occupied period.",
                    sessionId=s.id,
                )
            )
        for i in range(len(p_indices_sorted) - 1):
            if p_indices_sorted[i + 1] - p_indices_sorted[i] != 1:
                diagnostics.append(Diagnostic(code="VALIDATION_NON_CONSECUTIVE", message=f"Session {s.id} periods are not consecutive", sessionId=s.id))
                break
            curr_p = periods[p_indices_sorted[i]]
            next_p = periods[p_indices_sorted[i + 1]]
            if gap_crosses_break(time_to_minutes(curr_p.endTime), time_to_minutes(next_p.startTime), breaks_min):
                diagnostics.append(Diagnostic(code="VALIDATION_CROSSES_BREAK", message=f"Session {s.id} crosses a configured break", sessionId=s.id))
                break
            if curr_p.endTime != next_p.startTime:
                diagnostics.append(Diagnostic(code="VALIDATION_UNSCHEDULED_GAP", message=f"Session {s.id} spans an unscheduled time gap", sessionId=s.id))
                break

        # Faculty Availability, Mandatory Breaks & Leaves
        if f.availability:
            fac_day_avail = next((a for a in f.availability if a.day == entry.day), None)
            if not fac_day_avail or not all(pid in fac_day_avail.availablePeriods for pid in entry.periodIds):
                diagnostics.append(
                    Diagnostic(
                        code="VALIDATION_FACULTY_UNAVAILABLE",
                        message=f"Faculty {f.id} is not available on {entry.day} for {entry.periodIds}.",
                        sessionId=s.id,
                    )
                )

        mandatory_breaks = set(f.mandatoryBreakPeriods or [])
        if any(pid in mandatory_breaks for pid in entry.periodIds):
            diagnostics.append(Diagnostic(code="VALIDATION_MANDATORY_BREAK", message=f"Faculty {f.id} scheduled during mandatory break", sessionId=s.id))

        for leave in f.leaves:
            if get_weekday(leave.date) == entry.day:
                if not leave.fromPeriod and not leave.toPeriod:
                    diagnostics.append(Diagnostic(code="VALIDATION_FACULTY_LEAVE", message=f"Faculty {f.id} is on full-day leave on {entry.day}", sessionId=s.id))
                else:
                    l_s = period_idx_by_id.get(leave.fromPeriod, 0)
                    l_e = period_idx_by_id.get(leave.toPeriod, len(periods) - 1)
                    if max(min(l_s, l_e), min(p_indices_sorted)) <= min(max(l_s, l_e), max(p_indices_sorted)):
                        diagnostics.append(Diagnostic(code="VALIDATION_FACULTY_LEAVE", message=f"Faculty {f.id} is on partial leave on {entry.day}", sessionId=s.id))

        # Resource compatibility & availability
        req = s.resourceRequirement
        if req.resourceTypeId and r.resourceTypeId != req.resourceTypeId:
            diagnostics.append(Diagnostic(code="VALIDATION_RESOURCE_TYPE_MISMATCH", message=f"Resource {r.id} does not match required type.", sessionId=s.id))
        if req.laboratoryMandatory and r.resourceCategory != "LAB":
            diagnostics.append(Diagnostic(code="VALIDATION_LAB_MANDATORY", message=f"Session {s.id} requires a LAB resource.", sessionId=s.id))
        if req.minimumCapacity and r.capacity < req.minimumCapacity:
            diagnostics.append(Diagnostic(code="VALIDATION_CAPACITY_EXCEEDED", message=f"Resource {r.id} capacity below minimum.", sessionId=s.id))
        if req.minimumWorkstations > 0 and r.workstations < req.minimumWorkstations:
            diagnostics.append(Diagnostic(code="VALIDATION_WORKSTATIONS_INSUFFICIENT", message=f"Resource {r.id} workstations insufficient.", sessionId=s.id))
        if req.requiredSimultaneousBatches > max(1, r.maxSimultaneousBatches):
            diagnostics.append(Diagnostic(code="VALIDATION_SIMULTANEOUS_BATCHES_UNSUPPORTED", message=f"Resource {r.id} batch concurrency unsupported.", sessionId=s.id))
        if req.requiredEquipmentIds:
            res_eq = set(r.equipmentIds or [])
            if any(eq not in res_eq for eq in req.requiredEquipmentIds):
                diagnostics.append(Diagnostic(code="VALIDATION_EQUIPMENT_MISSING", message=f"Resource {r.id} missing required equipment.", sessionId=s.id))
        if r.availability:
            r_avail = next((a for a in r.availability if a.day == entry.day), None)
            allowed_pids = (r_avail.availablePeriods if r_avail and r_avail.availablePeriods else (r_avail.periodIds or [] if r_avail else []))
            if not r_avail or not all(pid in allowed_pids for pid in entry.periodIds):
                diagnostics.append(Diagnostic(code="VALIDATION_RESOURCE_UNAVAILABLE", message=f"Resource {r.id} unavailable on {entry.day}.", sessionId=s.id))

        # Workload accumulation
        mins = sum(period_by_id[pid].durationMinutes for pid in entry.periodIds if pid in period_by_id)
        fac_day_mins[(f.id, entry.day)] = fac_day_mins.get((f.id, entry.day), 0) + mins
        fac_day_periods[(f.id, entry.day)] = fac_day_periods.get((f.id, entry.day), 0) + len(entry.periodIds)
        fac_week_mins[f.id] = fac_week_mins.get(f.id, 0) + mins
        fac_week_periods[f.id] = fac_week_periods.get(f.id, 0) + len(entry.periodIds)
        fac_day_p_indices.setdefault((f.id, entry.day), set()).update(p_indices_sorted)
        div_day_p_indices.setdefault((s.divisionId, entry.day), set()).update(p_indices_sorted)

        ws_req = s.resourceRequirement.minimumWorkstations or 0
        for pid in entry.periodIds:
            # Faculty collision
            f_key = (entry.facultyId, entry.day, pid)
            if f_key in faculty_used:
                diagnostics.append(
                    Diagnostic(
                        code="VALIDATION_FACULTY_COLLISION",
                        message=f"Faculty {entry.facultyId} has collision on {entry.day} period {pid}.",
                        sessionId=entry.sessionId,
                    )
                )
            faculty_used.add(f_key)

            # Resource collision (respect maxSimultaneousBatches & workstations)
            r_key = (entry.resourceId, entry.day, pid)
            max_batches = max(1, r.maxSimultaneousBatches)
            if s.batchId is None:
                if r_key in resource_div_used or resource_batch_counts.get(r_key, 0) > 0:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_RESOURCE_COLLISION",
                            message=f"Resource {entry.resourceId} has collision on {entry.day} period {pid}.",
                            sessionId=entry.sessionId,
                        )
                    )
                resource_div_used.add(r_key)
            else:
                if r_key in resource_div_used or resource_batch_counts.get(r_key, 0) + 1 > max_batches:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_RESOURCE_COLLISION",
                            message=f"Resource {entry.resourceId} exceeded maxSimultaneousBatches ({max_batches}) on {entry.day} period {pid}.",
                            sessionId=entry.sessionId,
                        )
                    )
                resource_batch_counts[r_key] = resource_batch_counts.get(r_key, 0) + 1
                if r.workstations > 0 and ws_req > 0:
                    resource_ws_used[r_key] = resource_ws_used.get(r_key, 0) + ws_req
                    if resource_ws_used[r_key] > r.workstations:
                        diagnostics.append(
                            Diagnostic(
                                code="VALIDATION_WORKSTATIONS_EXCEEDED",
                                message=f"Resource {entry.resourceId} workstations exceeded on {entry.day} period {pid}.",
                                sessionId=entry.sessionId,
                            )
                        )

            # Division vs Batch collisions
            d_key = (s.divisionId, entry.day, pid)
            if s.batchId is None:
                if d_key in division_wide_used or d_key in division_any_batch_used:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_DIVISION_COLLISION",
                            message=f"Division {s.divisionId} has collision on {entry.day} period {pid}.",
                            sessionId=entry.sessionId,
                        )
                    )
                division_wide_used.add(d_key)
            else:
                if d_key in division_wide_used:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_DIVISION_COLLISION",
                            message=f"Batch {s.batchId} collides with division-wide lecture on {entry.day} period {pid}.",
                            sessionId=entry.sessionId,
                        )
                    )
                division_any_batch_used.add(d_key)
                b_key = (s.divisionId, s.batchId, entry.day, pid)
                if b_key in batch_used:
                    diagnostics.append(
                        Diagnostic(
                            code="VALIDATION_BATCH_COLLISION",
                            message=f"Batch {s.batchId} has collision on {entry.day} period {pid}.",
                            sessionId=entry.sessionId,
                        )
                    )
                batch_used.add(b_key)

    # Faculty-model workload, consecutive periods & break limits
    configured_break_durations = [
        time_to_minutes(b.endTime) - time_to_minutes(b.startTime)
        for b in data.configuration.breaks
    ]
    for f in data.faculty:
        if f.maxHoursPerDay is not None:
            for day in data.configuration.days:
                if fac_day_mins.get((f.id, day), 0) > f.maxHoursPerDay * 60 + 1e-6:
                    diagnostics.append(Diagnostic(code="VALIDATION_MAX_DAILY_HOURS", message=f"Faculty {f.id} exceeds maxHoursPerDay on {day}."))
        if f.maxHoursPerWeek is not None:
            if fac_week_mins.get(f.id, 0) > f.maxHoursPerWeek * 60 + 1e-6:
                diagnostics.append(Diagnostic(code="VALIDATION_MAX_WEEKLY_HOURS", message=f"Faculty {f.id} exceeds maxHoursPerWeek."))
        if f.maxConsecutivePeriods:
            k = int(f.maxConsecutivePeriods)
            for day in data.configuration.days:
                idx_set = fac_day_p_indices.get((f.id, day), set())
                for run in runs:
                    for i in range(max(0, len(run) - k)):
                        if all(idx in idx_set for idx in run[i : i + k + 1]):
                            diagnostics.append(Diagnostic(code="VALIDATION_MAX_CONSECUTIVE", message=f"Faculty {f.id} exceeds maxConsecutivePeriods on {day}."))
                            break
        req_breaks = max(1 if f.requiresBreak else 0, int(f.minBreaksPerDay or 0))
        if req_breaks > 0:
            min_brk = int(f.minBreakDurationMinutes or 0)
            cfg_breaks = sum(1 for d in configured_break_durations if d >= min_brk)
            remaining = max(0, req_breaks - cfg_breaks)
            if remaining > 0:
                eligible_indices = [idx for idx, p in enumerate(periods) if p.durationMinutes >= min_brk]
                if not eligible_indices:
                    eligible_indices = list(range(len(periods)))
                for day in data.configuration.days:
                    if len(eligible_indices) >= remaining:
                        idx_set = fac_day_p_indices.get((f.id, day), set())
                        free_count = sum(1 for idx in eligible_indices if idx not in idx_set)
                        if free_count < remaining:
                            diagnostics.append(Diagnostic(code="VALIDATION_FACULTY_BREAK", message=f"Faculty {f.id} lacks {req_breaks} break(s) on {day}."))

    # Explicit HARD constraints
    for c in data.constraints:
        if c.type != "HARD":
            continue
        if c.code == "MAX_FACULTY_DAILY_HOURS":
            max_p = c.parameters.get("maximumPeriods")
            max_h = c.parameters.get("maximumHours", c.parameters.get("maximum"))
            for fid in _matching_faculty_ids(c, data.faculty):
                for day in data.configuration.days:
                    if max_p is not None and fac_day_periods.get((fid, day), 0) > int(max_p):
                        diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"MAX_FACULTY_DAILY_HOURS periods exceeded on {day}."))
                    if max_h is not None and fac_day_mins.get((fid, day), 0) > float(max_h) * 60 + 1e-6:
                        diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"MAX_FACULTY_DAILY_HOURS hours exceeded on {day}."))
        elif c.code == "MAX_FACULTY_WEEKLY_HOURS":
            max_p = c.parameters.get("maximumPeriods")
            max_h = c.parameters.get("maximumHours", c.parameters.get("maximum"))
            for fid in _matching_faculty_ids(c, data.faculty):
                if max_p is not None and fac_week_periods.get(fid, 0) > int(max_p):
                    diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message="MAX_FACULTY_WEEKLY_HOURS periods exceeded."))
                if max_h is not None and fac_week_mins.get(fid, 0) > float(max_h) * 60 + 1e-6:
                    diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message="MAX_FACULTY_WEEKLY_HOURS hours exceeded."))
        elif c.code == "MAX_CONSECUTIVE_LECTURES":
            k = int(c.parameters.get("maximum", 3))
            if c.scope in ("FACULTY", "DEPARTMENT", "COLLEGE"):
                for fid in _matching_faculty_ids(c, data.faculty):
                    for day in data.configuration.days:
                        idx_set = fac_day_p_indices.get((fid, day), set())
                        for run in runs:
                            for i in range(max(0, len(run) - k)):
                                if all(idx in idx_set for idx in run[i : i + k + 1]):
                                    diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"MAX_CONSECUTIVE_LECTURES exceeded for faculty on {day}."))
                                    break
            if c.scope in ("DIVISION", "COLLEGE"):
                target_divs = [str(c.target.get("divisionId"))] if c.scope == "DIVISION" and c.target.get("divisionId") else [d.id for d in data.divisions]
                for div_id in target_divs:
                    for day in data.configuration.days:
                        idx_set = div_day_p_indices.get((div_id, day), set())
                        for run in runs:
                            for i in range(max(0, len(run) - k)):
                                if all(idx in idx_set for idx in run[i : i + k + 1]):
                                    diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"MAX_CONSECUTIVE_LECTURES exceeded for division on {day}."))
                                    break
        elif c.code == "MINIMUM_FACULTY_BREAK":
            after_k = int(c.parameters.get("afterConsecutivePeriods", 2))
            brk_len = int(c.parameters.get("breakDurationPeriods", 1))
            for fid in _matching_faculty_ids(c, data.faculty):
                for day in data.configuration.days:
                    idx_set = fac_day_p_indices.get((fid, day), set())
                    for run in runs:
                        for i in range(max(0, len(run) - (after_k + brk_len) + 1)):
                            k_slice = run[i : i + after_k]
                            b_slice = run[i + after_k : i + after_k + brk_len]
                            if all(idx in idx_set for idx in k_slice) and any(idx in idx_set for idx in b_slice):
                                diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"MINIMUM_FACULTY_BREAK violated on {day}."))
                                break
        elif c.code == "AVOID_GAPS":
            max_gaps = int(c.parameters.get("maxGapsPerDay", 0))
            target_divs = [str(c.target.get("divisionId"))] if c.scope == "DIVISION" and c.target.get("divisionId") else [d.id for d in data.divisions]
            for div_id in target_divs:
                for day in data.configuration.days:
                    idx_set = div_day_p_indices.get((div_id, day))
                    if not idx_set or len(idx_set) < 2:
                        continue
                    s_indices = sorted(idx_set)
                    gaps = sum(1 for idx in range(s_indices[0] + 1, s_indices[-1]) if idx not in idx_set)
                    if gaps > max_gaps:
                        diagnostics.append(Diagnostic(code="VALIDATION_CONSTRAINT", message=f"AVOID_GAPS exceeded on {day}."))

    return diagnostics
