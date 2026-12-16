from ortools.sat.python import cp_model
from models import Constraint
from time_utils import time_to_minutes
from objective import ObjectiveBuilder


def apply_soft_constraint(constraint: Constraint, obj_builder: ObjectiveBuilder):
    code = constraint.code
    weight = constraint.weight or 1.0
    periods = sorted(obj_builder.data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    period_by_id = {p.id: p for p in periods}

    if code == "FACULTY_PREFERRED_DAY":
        target = constraint.target
        fid = target.get("facultyId")
        pref_days = set(target.get("preferredDays", []))
        for c, var in obj_builder.var_manager.variables.items():
            if c.faculty.id == fid and c.day in pref_days:
                obj_builder.add_term(var, weight)

    elif code == "FACULTY_PREFERRED_PERIOD":
        target = constraint.target
        fid = target.get("facultyId")
        pref_periods = set(target.get("preferredPeriods", []))
        for c, var in obj_builder.var_manager.variables.items():
            if c.faculty.id == fid:
                overlap = sum(1 for p in c.period_ids if p in pref_periods)
                if overlap > 0:
                    obj_builder.add_term(var * overlap, weight)

    elif code == "PREFERRED_RESOURCE":
        target = constraint.target
        sid = target.get("sessionId")
        rid = target.get("resourceId")
        for c, var in obj_builder.var_manager.variables.items():
            if c.session.id == sid and c.resource.id == rid:
                obj_builder.add_term(var, weight)

    elif code == "AVOID_LATE_PERIODS":
        late_periods = set(constraint.parameters.get("latePeriods", []))
        for c, var in obj_builder.var_manager.variables.items():
            overlap = sum(1 for p in c.period_ids if p in late_periods)
            if overlap > 0:
                obj_builder.add_term(var * overlap, -weight)

    elif code == "PREFERRED_END_TIME":
        end_time_str = constraint.parameters.get("endTime", "17:00")
        end_mins = time_to_minutes(end_time_str)
        fid = constraint.target.get("facultyId")
        div_id = constraint.target.get("divisionId")
        for c, var in obj_builder.var_manager.variables.items():
            if fid and c.faculty.id != fid:
                continue
            if div_id and c.session.divisionId != div_id:
                continue
            last_pid = c.period_ids[-1]
            p_obj = period_by_id.get(last_pid)
            if p_obj and time_to_minutes(p_obj.endTime) > end_mins:
                obj_builder.add_term(var, -weight)

    elif code in ("MAX_CONSECUTIVE_LECTURES", "MAX_FACULTY_DAILY_HOURS", "MINIMUM_FACULTY_BREAK", "AVOID_GAPS"):
        # Soft versions: penalize violations using slack variables
        if code == "AVOID_GAPS":
            target_divs = (
                [constraint.target.get("divisionId")]
                if constraint.scope == "DIVISION" and constraint.target.get("divisionId")
                else [d.id for d in obj_builder.data.divisions]
            )
            period_idx = {p.id: idx for idx, p in enumerate(periods)}
            div_slot_vars = {}
            for c, var in obj_builder.var_manager.variables.items():
                for pid in c.period_ids:
                    idx = period_idx.get(pid)
                    if idx is not None:
                        div_slot_vars.setdefault((c.session.divisionId, c.day, idx), []).append(var)
            n = len(periods)
            if n >= 3:
                for div_id in target_divs:
                    for day in obj_builder.data.configuration.days:
                        slot_busy = []
                        for p_idx in range(n):
                            b = obj_builder.model.NewBoolVar(f"sdivbusy_{div_id}_{day}_{p_idx}")
                            sv = div_slot_vars.get((div_id, day, p_idx), [])
                            if sv:
                                obj_builder.model.AddMaxEquality(b, sv)
                            else:
                                obj_builder.model.Add(b == 0)
                            slot_busy.append(b)
                        for p_idx in range(1, n - 1):
                            hb = obj_builder.model.NewBoolVar(f"shb_{div_id}_{day}_{p_idx}")
                            ha = obj_builder.model.NewBoolVar(f"sha_{div_id}_{day}_{p_idx}")
                            gap = obj_builder.model.NewBoolVar(f"sgap_{div_id}_{day}_{p_idx}")
                            obj_builder.model.AddMaxEquality(hb, slot_busy[:p_idx])
                            obj_builder.model.AddMaxEquality(ha, slot_busy[p_idx + 1 :])
                            obj_builder.model.Add(hb + ha + (1 - slot_busy[p_idx]) - 2 <= gap)
                            obj_builder.model.Add(gap <= hb)
                            obj_builder.model.Add(gap <= ha)
                            obj_builder.model.Add(gap <= 1 - slot_busy[p_idx])
                            obj_builder.add_term(gap, -weight)
        elif code == "MAX_FACULTY_DAILY_HOURS":
            fid = constraint.target.get("facultyId")
            max_p = int(constraint.parameters.get("maximumPeriods", constraint.parameters.get("maximum", 6)))
            daily = {}
            for c, var in obj_builder.var_manager.variables.items():
                if fid and c.faculty.id != fid:
                    continue
                daily.setdefault((c.faculty.id, c.day), []).append((var, len(c.period_ids)))
            for (f_id, day), items in daily.items():
                excess = obj_builder.model.NewIntVar(0, len(periods), f"ex_day_{f_id}_{day}")
                obj_builder.model.Add(sum(v * p for v, p in items) - max_p <= excess)
                obj_builder.add_term(excess, -weight)
        elif code == "MAX_CONSECUTIVE_LECTURES":
            k = int(constraint.parameters.get("maximum", 3))
            fid = constraint.target.get("facultyId")
            period_idx = {p.id: idx for idx, p in enumerate(periods)}
            slot_vars = {}
            for c, var in obj_builder.var_manager.variables.items():
                if fid and c.faculty.id != fid:
                    continue
                for pid in c.period_ids:
                    idx = period_idx.get(pid)
                    if idx is not None:
                        slot_vars.setdefault((c.faculty.id, c.day, idx), []).append(var)
            fids = [fid] if fid else [f.id for f in obj_builder.data.faculty]
            for f_id in fids:
                for day in obj_builder.data.configuration.days:
                    for start in range(max(0, len(periods) - k)):
                        w_vars = [v for idx in range(start, start + k + 1) for v in slot_vars.get((f_id, day, idx), [])]
                        if len(w_vars) > k:
                            ex = obj_builder.model.NewIntVar(0, k + 1, f"ex_consec_{f_id}_{day}_{start}")
                            obj_builder.model.Add(sum(w_vars) - k <= ex)
                            obj_builder.add_term(ex, -weight)


def apply_implicit_preferences(obj_builder: ObjectiveBuilder):
    """Apply implicit soft preferences from Session.resourceRequirement.preferredResourceId and Faculty.preferredTeachingPeriods."""
    pref_teaching_map = {f.id: set(f.preferredTeachingPeriods or []) for f in obj_builder.data.faculty}
    for c, var in obj_builder.var_manager.variables.items():
        if c.session.resourceRequirement.preferredResourceId == c.resource.id:
            obj_builder.add_term(var, 0.5)
        pref_periods = pref_teaching_map.get(c.faculty.id)
        if pref_periods:
            matches = sum(1 for pid in c.period_ids if pid in pref_periods)
            if matches > 0:
                obj_builder.add_term(var * matches, 0.25)
