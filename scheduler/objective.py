from ortools.sat.python import cp_model
from typing import List, Dict, Any, Tuple
from models import SchedulerInput, Constraint
from candidate_generator import Candidate
from variables import VariableManager

class ObjectiveBuilder:
    def __init__(self, model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput, candidates: List[Candidate]):
        self.model = model
        self.var_manager = var_manager
        self.data = data
        self.candidates = candidates
        self.terms: List[Tuple[cp_model.LinearExpr, float]] = []

    def add_term(self, expr: cp_model.LinearExpr, weight: float):
        if weight != 0:
            self.terms.append((expr, weight))

    def build(self):
        if not self.terms:
            return
            
        # Or-tools maximize takes a single linear expression
        # sum of expr * weight. We need to create an intermediate variable for each term if it's complex,
        # but if expr is just a boolean var or integer var, we can multiply directly.
        # Since weight can be float, we need to convert to int or scale up.
        # Let's scale weights by 1000 to keep integer math.
        
        scaled_terms = []
        for expr, weight in self.terms:
            scaled_weight = int(weight * 1000)
            scaled_terms.append(expr * scaled_weight)
            
        self.model.Maximize(sum(scaled_terms))


def apply_minimal_change_objective(obj_builder: ObjectiveBuilder, data: SchedulerInput):
    if not getattr(data, "minimizeChanges", False) or not getattr(data, "previousAssignments", None):
        return
    prev_map = {p.sessionId: p for p in data.previousAssignments}
    for c, var in obj_builder.var_manager.variables.items():
        prev = prev_map.get(c.session.id)
        if not prev:
            continue
        if (
            c.day == prev.day
            and c.start_period.id == prev.startPeriodId
            and c.faculty.id == prev.facultyId
            and c.resource.id == prev.resourceId
        ):
            obj_builder.add_term(var, 100.0)
        elif c.day == prev.day and c.start_period.id == prev.startPeriodId:
            obj_builder.add_term(var, 20.0)
