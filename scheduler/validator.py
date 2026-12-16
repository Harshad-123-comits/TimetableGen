from typing import List, Dict, Set
from models import SchedulerInput, TimetableEntry, Diagnostic

def validate_timetable(data: SchedulerInput, timetable: List[TimetableEntry]) -> List[Diagnostic]:
    diagnostics = []
    
    # 1. Exactly Once
    session_counts = {}
    for entry in timetable:
        session_counts[entry.sessionId] = session_counts.get(entry.sessionId, 0) + 1
        
    for s in data.sessions:
        if session_counts.get(s.id, 0) != 1:
            diagnostics.append(Diagnostic(
                code="VALIDATION_EXACTLY_ONCE",
                message=f"Session {s.id} scheduled {session_counts.get(s.id, 0)} times.",
                sessionId=s.id
            ))
            
    # 2. Collisions
    faculty_used = set()
    resource_used = set()
    division_used = set()
    batch_used = set()
    
    # Mapping for division/batch
    session_map = {s.id: s for s in data.sessions}
    
    for entry in timetable:
        s = session_map.get(entry.sessionId)
        if not s:
            continue
            
        for pid in entry.periodIds:
            # Faculty
            f_key = (entry.facultyId, entry.day, pid)
            if f_key in faculty_used:
                diagnostics.append(Diagnostic(
                    code="VALIDATION_FACULTY_COLLISION",
                    message=f"Faculty {entry.facultyId} has collision on {entry.day} period {pid}.",
                    sessionId=entry.sessionId
                ))
            faculty_used.add(f_key)
            
            # Resource
            r_key = (entry.resourceId, entry.day, pid)
            if r_key in resource_used:
                diagnostics.append(Diagnostic(
                    code="VALIDATION_RESOURCE_COLLISION",
                    message=f"Resource {entry.resourceId} has collision on {entry.day} period {pid}.",
                    sessionId=entry.sessionId
                ))
            resource_used.add(r_key)
            
            # Division
            d_key = (s.divisionId, entry.day, pid)
            if d_key in division_used:
                diagnostics.append(Diagnostic(
                    code="VALIDATION_DIVISION_COLLISION",
                    message=f"Division {s.divisionId} has collision on {entry.day} period {pid}.",
                    sessionId=entry.sessionId
                ))
            division_used.add(d_key)
            
            # Batch
            if s.batchId:
                b_key = (s.batchId, entry.day, pid)
                if b_key in batch_used:
                    diagnostics.append(Diagnostic(
                        code="VALIDATION_BATCH_COLLISION",
                        message=f"Batch {s.batchId} has collision on {entry.day} period {pid}.",
                        sessionId=entry.sessionId
                    ))
                batch_used.add(b_key)
                
    # Further validation (leaves, capacity, consecutive) could be added here
    # but collision and exactly-once are the most critical.
    
    return diagnostics
