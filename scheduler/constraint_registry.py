from typing import List, Any
from models import Constraint
from soft_constraints import apply_soft_constraint, apply_implicit_preferences

SUPPORTED_HARD_CONSTRAINTS = {
    "MAX_FACULTY_DAILY_HOURS",
    "MAX_FACULTY_WEEKLY_HOURS",
    "MAX_CONSECUTIVE_LECTURES",
    "CONSECUTIVE_SESSION_REQUIRED",
    "MINIMUM_FACULTY_BREAK",
    "AVOID_GAPS",
    # Structural hard constraints implemented in candidate_generator & hard_constraints
    "NO_FACULTY_CONFLICT",
    "NO_RESOURCE_CONFLICT",
    "NO_DIVISION_CONFLICT",
    "NO_BATCH_CONFLICT",
    "FACULTY_AVAILABILITY",
    "FACULTY_LEAVE",
    "COLLEGE_BREAK",
    "RESOURCE_AVAILABILITY",
    "RESOURCE_COMPATIBILITY",
    "SESSION_EXACTLY_ONCE",
}

SUPPORTED_SOFT_CONSTRAINTS = {
    "FACULTY_PREFERRED_DAY",
    "FACULTY_PREFERRED_PERIOD",
    "PREFERRED_RESOURCE",
    "AVOID_LATE_PERIODS",
    "PREFERRED_END_TIME",
    "MAX_CONSECUTIVE_LECTURES",
    "MAX_FACULTY_DAILY_HOURS",
    "MINIMUM_FACULTY_BREAK",
    "AVOID_GAPS",
}


def apply_registry_constraints(active_constraints: List[Constraint], obj_builder: Any, logger: Any):
    apply_implicit_preferences(obj_builder)
    for c in active_constraints:
        if c.type == "HARD":
            if c.code not in SUPPORTED_HARD_CONSTRAINTS:
                logger.error(
                    "UNSUPPORTED_CONSTRAINT",
                    f"Hard constraint '{c.code}' (id={c.id}) is active but has no scheduler implementation.",
                )
        elif c.type == "SOFT":
            if c.code not in SUPPORTED_SOFT_CONSTRAINTS:
                logger.error(
                    "UNSUPPORTED_CONSTRAINT",
                    f"Soft constraint '{c.code}' (id={c.id}) is active but has no scheduler implementation.",
                )
            else:
                apply_soft_constraint(c, obj_builder)
        else:
            logger.error(
                "UNSUPPORTED_CONSTRAINT",
                f"Constraint '{c.code}' has unknown type '{c.type}'.",
            )
