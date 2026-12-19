from ortools.sat.python import cp_model
from typing import List, Dict, Set, Tuple
from models import SchedulerInput, Session, Constraint, Faculty
from candidate_generator import Candidate
from time_utils import time_to_minutes, gap_crosses_break
from variables import VariableManager


def _get_consecutive_period_runs(data: SchedulerInput) -> List[List[int]]:
    """
    Splits sorted period indices into maximal runs of contiguous teaching periods
    that are NOT separated by a configured break or gap.
    """
    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    if not periods:
        return []
    breaks_min = [(time_to_minutes(b.startTime), time_to_minutes(b.endTime)) for b in data.configuration.breaks]
    runs: List[List[int]] = [[0]]
    for i in range(len(periods) - 1):
        curr_end = time_to_minutes(periods[i].endTime)
        next_start = time_to_minutes(periods[i + 1].startTime)
        if gap_crosses_break(curr_end, next_start, breaks_min) or periods[i].endTime != periods[i + 1].startTime:
            runs.append([i + 1])
        else:
            runs[-1].append(i + 1)
    return runs


def _matching_faculty_for_constraint(c: Constraint, faculty_list: List[Faculty]) -> List[Faculty]:
    if c.scope == "COLLEGE":
        return faculty_list
    if c.scope == "DEPARTMENT":
        dept_id = c.target.get("departmentId")
        return [f for f in faculty_list if f.departmentId == dept_id]
    if c.scope == "FACULTY":
        fid = c.target.get("facultyId")
        return [f for f in faculty_list if f.id == fid]
    return []


def apply_exactly_once(model: cp_model.CpModel, var_manager: VariableManager, sessions: List[Session]):
    for session in sessions:
        vars_for_session = var_manager.get_session_vars(session.id)
        if vars_for_session:
            model.AddExactlyOne(vars_for_session)


def apply_collisions(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput):
    resource_map = {r.id: r for r in data.resources}
    batches_by_div: Dict[str, Set[str]] = {}
    for b in data.batches:
        batches_by_div.setdefault(b.divisionId, set()).add(b.id)
    for s in data.sessions:
        if s.batchId:
            batches_by_div.setdefault(s.divisionId, set()).add(s.batchId)

    faculty_collisions: Dict[Tuple[str, str, str], List[cp_model.IntVar]] = {}
    # Resource tracking: split division-wide vs batch candidates per (resourceId, day, pid)
    resource_div_vars: Dict[Tuple[str, str, str], List[cp_model.IntVar]] = {}
    resource_batch_vars: Dict[Tuple[str, str, str], List[Tuple[cp_model.IntVar, int]]] = {}

    # Division / Batch tracking per (divisionId, day, pid)
    div_wide_vars: Dict[Tuple[str, str, str], List[cp_model.IntVar]] = {}
    batch_vars: Dict[Tuple[str, str, str, str], List[cp_model.IntVar]] = {}

    for c, var in var_manager.variables.items():
        ws_req = c.session.resourceRequirement.minimumWorkstations or 0
        for pid in c.period_ids:
            # 1. Faculty collision
            faculty_collisions.setdefault((c.faculty.id, c.day, pid), []).append(var)

            # 2. Resource collision
            r_key = (c.resource.id, c.day, pid)
            if c.session.batchId is None:
                resource_div_vars.setdefault(r_key, []).append(var)
            else:
                resource_batch_vars.setdefault(r_key, []).append((var, ws_req))

            # 3. Division & Batch collision
            if c.session.batchId is None:
                div_wide_vars.setdefault((c.session.divisionId, c.day, pid), []).append(var)
            else:
                batch_vars.setdefault((c.session.divisionId, c.session.batchId, c.day, pid), []).append(var)

    # Apply Faculty AtMostOne
    for vars_list in faculty_collisions.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)

    # Apply Resource collisions respecting maxSimultaneousBatches & workstations
    all_r_keys = set(resource_div_vars.keys()) | set(resource_batch_vars.keys())
    for r_key in all_r_keys:
        rid, _day, _pid = r_key
        res = resource_map.get(rid)
        max_batches = max(1, res.maxSimultaneousBatches if res else 1)
        d_vars = resource_div_vars.get(r_key, [])
        b_items = resource_batch_vars.get(r_key, [])
        b_vars = [v for v, _ in b_items]

        if max_batches == 1:
            combined = d_vars + b_vars
            if len(combined) > 1:
                model.AddAtMostOne(combined)
        else:
            # A division-wide session uses the entire room exclusively;
            # batch sessions can share up to max_batches simultaneously.
            if d_vars or len(b_vars) > max_batches:
                model.Add(max_batches * sum(d_vars) + sum(b_vars) <= max_batches)
            if res and res.workstations > 0 and b_items:
                if any(ws > 0 for _, ws in b_items):
                    model.Add(sum(v * ws for v, ws in b_items) <= res.workstations)

    # Apply Division & Batch collisions:
    # - Division-wide lectures block the whole division (and every batch).
    # - Batch sessions block only their own batch + any division-wide session,
    #   allowing parallel batch labs (Batch A in Lab 1 while Batch B in Lab 2).
    div_day_pids: Set[Tuple[str, str, str]] = set(div_wide_vars.keys())
    for div_id, _bid, day, pid in batch_vars.keys():
        div_day_pids.add((div_id, day, pid))

    for div_id, day, pid in div_day_pids:
        dw_list = div_wide_vars.get((div_id, day, pid), [])
        div_batches = batches_by_div.get(div_id, set())

        if len(dw_list) > 1:
            model.AddAtMostOne(dw_list)

        for bid in div_batches:
            b_list = batch_vars.get((div_id, bid, day, pid), [])
            combined = dw_list + b_list
            if len(combined) > 1:
                model.AddAtMostOne(combined)


def apply_faculty_workload_and_breaks(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput):
    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    period_durations = {p.id: p.durationMinutes for p in periods}
    period_idx_by_id = {p.id: idx for idx, p in enumerate(periods)}
    runs = _get_consecutive_period_runs(data)

    # Map (facultyId, day, period_idx) -> list of vars occupying that period
    fac_slot_vars: Dict[Tuple[str, str, int], List[cp_model.IntVar]] = {}
    daily_vars: Dict[Tuple[str, str], List[Tuple[cp_model.IntVar, int, int]]] = {}
    weekly_vars: Dict[str, List[Tuple[cp_model.IntVar, int, int]]] = {}

    # Also track division slot vars for division-scoped constraints
    div_slot_vars: Dict[Tuple[str, str, int], List[cp_model.IntVar]] = {}

    for c, var in var_manager.variables.items():
        fid = c.faculty.id
        day = c.day
        dur_mins = sum(period_durations.get(pid, 0) for pid in c.period_ids)
        dur_periods = len(c.period_ids)

        daily_vars.setdefault((fid, day), []).append((var, dur_mins, dur_periods))
        weekly_vars.setdefault(fid, []).append((var, dur_mins, dur_periods))

        for pid in c.period_ids:
            p_idx = period_idx_by_id.get(pid)
            if p_idx is not None:
                fac_slot_vars.setdefault((fid, day, p_idx), []).append(var)
                div_slot_vars.setdefault((c.session.divisionId, day, p_idx), []).append(var)

    # Configured break durations
    configured_break_durations = [
        time_to_minutes(b.endTime) - time_to_minutes(b.startTime)
        for b in data.configuration.breaks
    ]

    # 1. Faculty-model workload, consecutive periods & break rules
    for f in data.faculty:
        if f.maxHoursPerDay is not None:
            max_mins_day = int(f.maxHoursPerDay * 60)
            for day in data.configuration.days:
                items = daily_vars.get((f.id, day), [])
                if items:
                    model.Add(sum(v * mins for v, mins, _ in items) <= max_mins_day)

        if f.maxHoursPerWeek is not None:
            max_mins_week = int(f.maxHoursPerWeek * 60)
            items = weekly_vars.get(f.id, [])
            if items:
                model.Add(sum(v * mins for v, mins, _ in items) <= max_mins_week)

        if f.maxConsecutivePeriods is not None and f.maxConsecutivePeriods >= 1:
            k = int(f.maxConsecutivePeriods)
            for day in data.configuration.days:
                for run in runs:
                    if len(run) > k:
                        for start in range(len(run) - k):
                            window = run[start : start + k + 1]
                            window_vars = []
                            for p_idx in window:
                                window_vars.extend(fac_slot_vars.get((f.id, day, p_idx), []))
                            if len(window_vars) > k:
                                model.Add(sum(window_vars) <= k)

        # Break requirements
        req_breaks = max(1 if f.requiresBreak else 0, int(f.minBreaksPerDay or 0))
        if req_breaks > 0:
            min_break_mins = int(f.minBreakDurationMinutes or 0)
            valid_cfg_breaks = sum(1 for d in configured_break_durations if d >= min_break_mins)
            remaining = max(0, req_breaks - valid_cfg_breaks)
            if remaining > 0:
                eligible_p_indices = [
                    idx for idx, p in enumerate(periods) if p.durationMinutes >= min_break_mins
                ]
                if not eligible_p_indices:
                    eligible_p_indices = list(range(len(periods)))
                for day in data.configuration.days:
                    # Only enforce if faculty can actually teach >= 1 period on that day
                    if len(eligible_p_indices) >= remaining:
                        # sum(1 - busy[p_idx]) >= remaining  <=>  sum(busy[p_idx]) <= len(eligible) - remaining
                        busy_exprs = []
                        for p_idx in eligible_p_indices:
                            busy_exprs.extend(fac_slot_vars.get((f.id, day, p_idx), []))
                        model.Add(sum(busy_exprs) <= len(eligible_p_indices) - remaining)

    # 2. Explicit HARD constraints from Constraint collection
    for c in data.constraints:
        if c.type != "HARD":
            continue

        if c.code == "MAX_FACULTY_DAILY_HOURS":
            targets = _matching_faculty_for_constraint(c, data.faculty)
            max_periods = c.parameters.get("maximumPeriods")
            max_hours = c.parameters.get("maximumHours", c.parameters.get("maximum"))
            for f in targets:
                for day in data.configuration.days:
                    items = daily_vars.get((f.id, day), [])
                    if not items:
                        continue
                    if max_periods is not None:
                        model.Add(sum(v * per for v, _, per in items) <= int(max_periods))
                    if max_hours is not None:
                        model.Add(sum(v * mins for v, mins, _ in items) <= int(float(max_hours) * 60))

        elif c.code == "MAX_FACULTY_WEEKLY_HOURS":
            targets = _matching_faculty_for_constraint(c, data.faculty)
            max_periods = c.parameters.get("maximumPeriods")
            max_hours = c.parameters.get("maximumHours", c.parameters.get("maximum"))
            for f in targets:
                items = weekly_vars.get(f.id, [])
                if not items:
                    continue
                if max_periods is not None:
                    model.Add(sum(v * per for v, _, per in items) <= int(max_periods))
                if max_hours is not None:
                    model.Add(sum(v * mins for v, mins, _ in items) <= int(float(max_hours) * 60))

        elif c.code == "MAX_CONSECUTIVE_LECTURES":
            k = int(c.parameters.get("maximum", 3))
            if c.scope in ("FACULTY", "DEPARTMENT", "COLLEGE"):
                targets = _matching_faculty_for_constraint(c, data.faculty)
                for f in targets:
                    for day in data.configuration.days:
                        for run in runs:
                            if len(run) > k:
                                for start in range(len(run) - k):
                                    window = run[start : start + k + 1]
                                    w_vars = []
                                    for p_idx in window:
                                        w_vars.extend(fac_slot_vars.get((f.id, day, p_idx), []))
                                    if len(w_vars) > k:
                                        model.Add(sum(w_vars) <= k)
            if c.scope in ("DIVISION", "COLLEGE"):
                target_divs = (
                    [c.target.get("divisionId")]
                    if c.scope == "DIVISION"
                    else [d.id for d in data.divisions]
                )
                for div_id in target_divs:
                    if not div_id:
                        continue
                    for day in data.configuration.days:
                        busy_by_p: Dict[int, cp_model.IntVar] = {}
                        for p_idx in range(len(periods)):
                            s_vars = div_slot_vars.get((div_id, day, p_idx), [])
                            if s_vars:
                                b_var = model.NewBoolVar(f"divconsec_{div_id}_{day}_{p_idx}_{c.id}")
                                model.AddMaxEquality(b_var, s_vars)
                                busy_by_p[p_idx] = b_var
                        for run in runs:
                            if len(run) > k:
                                for start in range(len(run) - k):
                                    window = run[start : start + k + 1]
                                    w_vars = [busy_by_p[p_idx] for p_idx in window if p_idx in busy_by_p]
                                    if len(w_vars) > k:
                                        model.Add(sum(w_vars) <= k)

        elif c.code == "MINIMUM_FACULTY_BREAK":
            after_k = int(c.parameters.get("afterConsecutivePeriods", 2))
            brk_len = int(c.parameters.get("breakDurationPeriods", 1))
            targets = _matching_faculty_for_constraint(c, data.faculty)
            for f in targets:
                for day in data.configuration.days:
                    for run in runs:
                        if len(run) >= after_k + brk_len:
                            for start in range(len(run) - (after_k + brk_len) + 1):
                                k_slice = run[start : start + after_k]
                                b_slice = run[start + after_k : start + after_k + brk_len]
                                k_vars = [v for idx in k_slice for v in fac_slot_vars.get((f.id, day, idx), [])]
                                b_vars = [v for idx in b_slice for v in fac_slot_vars.get((f.id, day, idx), [])]
                                if k_vars and b_vars:
                                    all_k_busy = model.NewBoolVar(f"kbusy_{f.id}_{day}_{start}")
                                    model.Add(sum(k_vars) == after_k).OnlyEnforceIf(all_k_busy)
                                    model.Add(sum(k_vars) <= after_k - 1).OnlyEnforceIf(all_k_busy.Not())
                                    model.Add(sum(b_vars) == 0).OnlyEnforceIf(all_k_busy)

        elif c.code == "AVOID_GAPS":
            max_gaps = int(c.parameters.get("maxGapsPerDay", 0))
            target_divs = (
                [c.target.get("divisionId")]
                if c.scope == "DIVISION" and c.target.get("divisionId")
                else [d.id for d in data.divisions]
            )
            for div_id in target_divs:
                for day in data.configuration.days:
                    n = len(periods)
                    if n < 3:
                        continue
                    slot_busy = []
                    for p_idx in range(n):
                        b_var = model.NewBoolVar(f"divbusy_{div_id}_{day}_{p_idx}")
                        s_vars = div_slot_vars.get((div_id, day, p_idx), [])
                        if s_vars:
                            model.AddMaxEquality(b_var, s_vars)
                        else:
                            model.Add(b_var == 0)
                        slot_busy.append(b_var)

                    # A gap at p_idx occurs if some earlier slot is busy, some later slot is busy, and p_idx is idle
                    gap_vars = []
                    for p_idx in range(1, n - 1):
                        has_before = model.NewBoolVar(f"hb_{div_id}_{day}_{p_idx}")
                        has_after = model.NewBoolVar(f"ha_{div_id}_{day}_{p_idx}")
                        is_gap = model.NewBoolVar(f"gap_{div_id}_{day}_{p_idx}")
                        model.AddMaxEquality(has_before, slot_busy[:p_idx])
                        model.AddMaxEquality(has_after, slot_busy[p_idx + 1 :])
                        # is_gap == 1 iff has_before & has_after & ~slot_busy[p_idx]
                        model.Add(has_before + has_after + (1 - slot_busy[p_idx]) - 2 <= is_gap)
                        model.Add(is_gap <= has_before)
                        model.Add(is_gap <= has_after)
                        model.Add(is_gap <= 1 - slot_busy[p_idx])
                        gap_vars.append(is_gap)
                    if gap_vars:
                        model.Add(sum(gap_vars) <= max_gaps)


def apply_locked_assignments(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput):
    if not getattr(data, "lockedAssignments", None):
        return
    by_session: Dict[str, List[Tuple[Candidate, cp_model.IntVar]]] = {}
    for c, var in var_manager.variables.items():
        by_session.setdefault(c.session.id, []).append((c, var))

    for lock in data.lockedAssignments:
        pairs = by_session.get(lock.sessionId, [])
        matched = [
            var
            for c, var in pairs
            if c.faculty.id == lock.facultyId
            and c.resource.id == lock.resourceId
            and c.day == lock.day
            and list(c.period_ids) == list(lock.periodIds)
        ]
        if matched:
            model.Add(sum(matched) == 1)
        else:
            # Locked assignment cannot be satisfied with current availability/constraints
            model.AddBoolOr([])


def apply_structural_hard_constraints(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput, _candidates: List[Candidate]):
    apply_exactly_once(model, var_manager, data.sessions)
    apply_locked_assignments(model, var_manager, data)
    apply_collisions(model, var_manager, data)
    apply_faculty_workload_and_breaks(model, var_manager, data)
