from typing import List, Any
from models import Constraint
from soft_constraints import apply_soft_constraint
from hard_constraints import apply_structural_hard_constraints

SUPPORTED_HARD_CONSTRAINTS = {
    "MAX_FACULTY_DAILY_HOURS",
    "MAX_FACULTY_WEEKLY_HOURS",
    "MAX_CONSECUTIVE_LECTURES",
    "CONSECUTIVE_SESSION_REQUIRED",
    # Mapped natively in Candidate Generator or Hard Constraints structural logic
    "NO_FACULTY_CONFLICT",
    "NO_RESOURCE_CONFLICT",
    "NO_DIVISION_CONFLICT",
    "NO_BATCH_CONFLICT",
    "FACULTY_AVAILABILITY",
    "FACULTY_LEAVE",
    "COLLEGE_BREAK",
    "RESOURCE_AVAILABILITY",
    "RESOURCE_COMPATIBILITY",
    "SESSION_EXACTLY_ONCE"
}

SUPPORTED_SOFT_CONSTRAINTS = {
    "FACULTY_PREFERRED_DAY",
    "FACULTY_PREFERRED_PERIOD",
    "PREFERRED_RESOURCE",
    "AVOID_LATE_PERIODS"
}

def apply_registry_constraints(active_constraints: List[Constraint], obj_builder: Any, logger: Any):
    for c in active_constraints:
        if c.type == "HARD":
            if c.code not in SUPPORTED_HARD_CONSTRAINTS:
                logger.error("UNSUPPORTED_CONSTRAINT", f"Constraint {c.code} is active but has no scheduler implementation.")
            # Some hard constraints are structural, handled in hard_constraints.py
            # If there are specific ones to inject dynamically, do it here
        elif c.type == "SOFT":
            if c.code not in SUPPORTED_SOFT_CONSTRAINTS:
                logger.error("UNSUPPORTED_CONSTRAINT", f"Constraint {c.code} is active but has no scheduler implementation.")
            else:
                apply_soft_constraint(c, obj_builder)
