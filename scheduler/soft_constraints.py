from typing import List
from candidate_generator import Candidate
from models import SchedulerInput, Constraint
from objective import ObjectiveBuilder

def apply_soft_constraint(constraint: Constraint, obj_builder: ObjectiveBuilder):
    code = constraint.code
    weight = constraint.weight
    
    if code == "FACULTY_PREFERRED_DAY":
        # target might be { facultyId: str, preferredDays: [str] }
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
                # Give points for each preferred period matched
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
                
    # AVOID_LATE_PERIODS
    elif code == "AVOID_LATE_PERIODS":
        # Give a penalty (negative weight) if scheduled in late periods.
        # Suppose late periods are the last 2 of the day.
        # Actually, let's just penalize the index of the start period.
        # For simplicity, if we have N periods, penalty = index.
        # But we want integer math, so we multiply by weight.
        # Better: user specifies latePeriods in parameters
        late_periods = set(constraint.parameters.get("latePeriods", []))
        for c, var in obj_builder.var_manager.variables.items():
            overlap = sum(1 for p in c.period_ids if p in late_periods)
            if overlap > 0:
                obj_builder.add_term(var * overlap, -weight)

    # Note: Complex ones like BALANCE_FACULTY_WORKLOAD or MINIMIZE_STUDENT_GAPS
    # require adding auxiliary variables to measure gaps and minimize them.
    # We will implement simple ones first to establish the architecture.
