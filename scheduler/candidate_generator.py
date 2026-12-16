import datetime
from typing import List, Dict, Tuple, Any
from models import SchedulerInput, Session, Faculty, Resource, Period
from diagnostics import DiagnosticLogger

class Candidate:
    def __init__(self, session: Session, faculty: Faculty, resource: Resource, day: str, start_period: Period, period_ids: List[str]):
        self.session = session
        self.faculty = faculty
        self.resource = resource
        self.day = day
        self.start_period = start_period
        self.period_ids = period_ids

def get_weekday(date_str: str) -> str:
    try:
        # Assuming YYYY-MM-DD
        dt = datetime.datetime.strptime(date_str, "%Y-%m-%d")
        return dt.strftime("%A")
    except ValueError:
        return ""

def is_consecutive_block(start_idx: int, duration: int, periods: List[Period], breaks: List[Any]) -> Tuple[bool, List[str]]:
    if start_idx + duration > len(periods):
        return False, []
    
    selected_periods = periods[start_idx : start_idx + duration]
    # Check if there is a break between them (by checking time overlaps)
    # Actually, the simplest check is whether the periods are truly consecutive in time.
    for i in range(len(selected_periods) - 1):
        if selected_periods[i].endTime != selected_periods[i+1].startTime:
            return False, [] # Gap between periods, possibly a break
            
    return True, [p.id for p in selected_periods]

def generate_candidates(data: SchedulerInput, logger: DiagnosticLogger) -> List[Candidate]:
    candidates = []
    
    # Map periods for quick access
    periods = data.configuration.periods
    # Assuming periods are ordered by startTime
    periods.sort(key=lambda p: p.startTime)
    
    faculty_map = {f.id: f for f in data.faculty}
    resource_map = {r.id: r for r in data.resources}
    
    for session in data.sessions:
        session_candidates = []
        duration = session.durationPeriods
        
        # Determine valid faculty
        valid_faculty = [faculty_map[fid] for fid in session.eligibleFacultyIds if fid in faculty_map]
        if not valid_faculty:
            logger.error("NO_AVAILABLE_FACULTY", f"Session {session.id} has no eligible faculty.", session.id)
            continue
            
        # Determine valid resources
        valid_resources = []
        req = session.resourceRequirement
        for r in data.resources:
            if req.resourceTypeId and r.resourceTypeId != req.resourceTypeId:
                continue
            if r.capacity < req.minimumCapacity:
                continue
            if req.minimumWorkstations > 0 and r.workstations < req.minimumWorkstations:
                continue
            # Check equipment (resource must have ALL required equipment)
            if req.requiredEquipmentIds:
                if not all(eq in r.equipmentIds for eq in req.requiredEquipmentIds):
                    continue
            if req.preferredResourceId and r.id != req.preferredResourceId:
                # If there's a preferred resource, we might still allow others unless forced, 
                # but preference is usually soft. We don't filter it out here unless required.
                pass
            valid_resources.append(r)
            
        if not valid_resources:
            logger.error("NO_COMPATIBLE_RESOURCE", f"Session {session.id} has no compatible resources.", session.id)
            continue
            
        for day in data.configuration.days:
            for i in range(len(periods)):
                is_valid_block, period_ids = is_consecutive_block(i, duration, periods, data.configuration.breaks)
                if not is_valid_block:
                    continue
                
                for f in valid_faculty:
                    # Check faculty availability
                    avail_days = {a.day: set(a.availablePeriods) for a in f.availability}
                    if day not in avail_days:
                        continue
                    if not all(pid in avail_days[day] for pid in period_ids):
                        continue
                        
                    # Check faculty leaves
                    on_leave = False
                    for leave in f.leaves:
                        leave_day = get_weekday(leave.date)
                        if leave_day == day:
                            # If fromPeriod and toPeriod are missing or empty, assume full day
                            if not leave.fromPeriod and not leave.toPeriod:
                                on_leave = True
                                break
                            else:
                                # Partial leave check
                                leave_start_idx = next((idx for idx, p in enumerate(periods) if p.id == leave.fromPeriod), 0)
                                leave_end_idx = next((idx for idx, p in enumerate(periods) if p.id == leave.toPeriod), len(periods)-1)
                                
                                session_start_idx = i
                                session_end_idx = i + duration - 1
                                
                                # Check overlap
                                if max(leave_start_idx, session_start_idx) <= min(leave_end_idx, session_end_idx):
                                    on_leave = True
                                    break
                    if on_leave:
                        continue
                        
                    for r in valid_resources:
                        # Check resource availability
                        r_avail_days = {a.day: set(a.availablePeriods) for a in r.availability}
                        # If resource doesn't specify availability, assume fully available?
                        # The prompt: "satisfy resource availability". Usually if empty, fully available,
                        # but if specified, must match. Let's assume if it has entries, it must match.
                        if r.availability:
                            if day not in r_avail_days:
                                continue
                            if not all(pid in r_avail_days[day] for pid in period_ids):
                                continue
                                
                        session_candidates.append(Candidate(session, f, r, day, periods[i], period_ids))
                        
        if not session_candidates:
            logger.error("NO_CANDIDATES", f"Session {session.id} cannot be scheduled (no valid time/faculty/resource combination).", session.id)
        else:
            candidates.extend(session_candidates)
            
    return candidates
