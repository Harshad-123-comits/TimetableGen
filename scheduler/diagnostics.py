from typing import List, Optional
from models import Diagnostic

class DiagnosticLogger:
    def __init__(self):
        self.diagnostics: List[Diagnostic] = []

    def error(self, code: str, message: str, session_id: Optional[str] = None):
        self.diagnostics.append(Diagnostic(code=code, message=message, sessionId=session_id))
        
    def has_errors(self) -> bool:
        return len(self.diagnostics) > 0
    
    def get_all(self) -> List[Diagnostic]:
        return self.diagnostics
