from typing import List, Dict, Set, Tuple
from models import SchedulerInput, TimetableEntry, Diagnostic
from time_utils import time_to_minutes, gap_crosses_break, get_weekday


def validate_timetable(data: SchedulerInput, timetable: List[TimetableEntry]) -> List[Diagnostic]:
    diagnostics: List[Diagnostic] = []

    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    period_idx_by_id = {p.id: idx for idx, p in enumerate(periods)}
    period_by_id = {p.id: p for p in periods}
    breaks_min = [(time_to_minutes(b.startTime), time_to_minutes(b.endTime)) for b in data.configuration.breaks]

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

    # Seed fixed occupancy from other published timetables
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

    # Track daily/weekly faculty minutes & period indices for workload/consecutive checks
    fac_day_mins: Dict[Tuple[str, str], int] = {}
    fac_week_mins: Dict[str, int] = {}
    fac_day_p_indices: Dict[Tuple[str, str], Set[int]] = {}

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

        # Consecutive / break check
        if len(entry.periodIds) != s.durationPeriods:
            diagnostics.append(Diagnostic(code="VALIDATION_DURATION", message=f"Session {s.id} duration mismatch", sessionId=s.id))
        p_indices = [period_idx_by_id.get(pid) for pid in entry.periodIds]
        if any(idx is None for idx in p_indices):
            diagnostics.append(Diagnostic(code="VALIDATION_INVALID_PERIOD", message=f"Session {s.id} has unknown periodId", sessionId=s.id))
            continue
        p_indices_sorted = sorted(p_indices)
        for i in range(len(p_indices_sorted) - 1):
            if p_indices_sorted[i + 1] - p_indices_sorted[i] != 1:
                diagnostics.append(Diagnostic(code="VALIDATION_NON_CONSECUTIVE", message=f"Session {s.id} periods are not consecutive", sessionId=s.id))
                break
            curr_p = periods[p_indices_sorted[i]]
            next_p = periods[p_indices_sorted[i + 1]]
            if gap_crosses_break(time_to_minutes(curr_p.endTime), time_to_minutes(next_p.startTime), breaks_min):
                diagnostics.append(Diagnostic(code="VALIDATION_CROSSES_BREAK", message=f"Session {s.id} crosses a configured break", sessionId=s.id))
                break

        # Leave & mandatory break check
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

        # Workload accumulation
        mins = sum(period_by_id[pid].durationMinutes for pid in entry.periodIds if pid in period_by_id)
        fac_day_mins[(f.id, entry.day)] = fac_day_mins.get((f.id, entry.day), 0) + mins
        fac_week_mins[f.id] = fac_week_mins.get(f.id, 0) + mins
        fac_day_p_indices.setdefault((f.id, entry.day), set()).update(p_indices_sorted)

        ws_req = s.resourceRequirement.minimumWorkstations or 0
        for pid in entry.periodIds:
            # Faculty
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

            # Resource (respect maxSimultaneousBatches & workstations)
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

    return diagnostics
