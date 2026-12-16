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
