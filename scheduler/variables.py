from ortools.sat.python import cp_model
from typing import List, Dict, Tuple
from candidate_generator import Candidate

class VariableManager:
    def __init__(self, model: cp_model.CpModel):
        self.model = model
        self.variables: Dict[Candidate, cp_model.IntVar] = {}
        self.session_to_vars: Dict[str, List[cp_model.IntVar]] = {}
        
    def create_variables(self, candidates: List[Candidate]):
        for c in candidates:
            # Name for debugging (optional)
            name = f"X_s{c.session.id}_f{c.faculty.id}_r{c.resource.id}_d{c.day}_p{c.start_period.id}"
            var = self.model.NewBoolVar(name)
            self.variables[c] = var
            
            if c.session.id not in self.session_to_vars:
                self.session_to_vars[c.session.id] = []
            self.session_to_vars[c.session.id].append(var)
            
    def get_var(self, candidate: Candidate) -> cp_model.IntVar:
        return self.variables[candidate]

    def get_session_vars(self, session_id: str) -> List[cp_model.IntVar]:
        return self.session_to_vars.get(session_id, [])
