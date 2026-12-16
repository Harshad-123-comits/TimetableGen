from ortools.sat.python import cp_model
from typing import List, Dict, Set
from models import SchedulerInput, Session
from candidate_generator import Candidate
from variables import VariableManager

def apply_exactly_once(model: cp_model.CpModel, var_manager: VariableManager, sessions: List[Session]):
    for session in sessions:
        vars_for_session = var_manager.get_session_vars(session.id)
        if vars_for_session:
            model.AddExactlyOne(vars_for_session)
        # If empty, diagnostics would have caught it in candidate generation

def apply_collisions(model: cp_model.CpModel, var_manager: VariableManager, candidates: List[Candidate]):
    # Group candidates by (faculty, day, period)
    faculty_collisions = {}
    resource_collisions = {}
    division_collisions = {}
    batch_collisions = {}
    
    for c, var in var_manager.variables.items():
        for pid in c.period_ids:
            # Faculty
            f_key = (c.faculty.id, c.day, pid)
            if f_key not in faculty_collisions:
                faculty_collisions[f_key] = []
            faculty_collisions[f_key].append(var)
            
            # Resource
            r_key = (c.resource.id, c.day, pid)
            if r_key not in resource_collisions:
                resource_collisions[r_key] = []
            resource_collisions[r_key].append(var)
            
            # Division
            d_key = (c.session.divisionId, c.day, pid)
            if d_key not in division_collisions:
                division_collisions[d_key] = []
            division_collisions[d_key].append(var)
            
            # Batches
            if c.session.batchId:
                b_key = (c.session.batchId, c.day, pid)
                if b_key not in batch_collisions:
                    batch_collisions[b_key] = []
                batch_collisions[b_key].append(var)
                
    # Add AtMostOne constraints
    for vars_list in faculty_collisions.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)
            
    for vars_list in resource_collisions.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)
            
    for vars_list in division_collisions.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)
            
    for vars_list in batch_collisions.values():
        if len(vars_list) > 1:
            model.AddAtMostOne(vars_list)

def apply_faculty_workload(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput, candidates: List[Candidate]):
    # Map periods to duration
    period_durations = {p.id: p.durationMinutes for p in data.configuration.periods}
    
    # Calculate daily and weekly workloads
    daily_vars = {} # (faculty_id, day) -> [(var, duration), ...]
    weekly_vars = {} # faculty_id -> [(var, duration), ...]
    
    for c, var in var_manager.variables.items():
        fid = c.faculty.id
        day = c.day
        duration = sum(period_durations.get(pid, 0) for pid in c.period_ids)
        
        d_key = (fid, day)
        if d_key not in daily_vars: daily_vars[d_key] = []
        daily_vars[d_key].append((var, duration))
        
        if fid not in weekly_vars: weekly_vars[fid] = []
        weekly_vars[fid].append((var, duration))
        
    for f in data.faculty:
        # Max hours per day
        if f.maxHoursPerDay is not None:
            max_mins_day = int(f.maxHoursPerDay * 60)
            for day in data.configuration.days:
                d_key = (f.id, day)
                if d_key in daily_vars:
                    # sum(var * duration) <= max_mins_day
                    model.Add(sum(var * dur for var, dur in daily_vars[d_key]) <= max_mins_day)
                    
        # Max hours per week
        if f.maxHoursPerWeek is not None:
            max_mins_week = int(f.maxHoursPerWeek * 60)
            if f.id in weekly_vars:
                model.Add(sum(var * dur for var, dur in weekly_vars[f.id]) <= max_mins_week)

def apply_structural_hard_constraints(model: cp_model.CpModel, var_manager: VariableManager, data: SchedulerInput, candidates: List[Candidate]):
    apply_exactly_once(model, var_manager, data.sessions)
    apply_collisions(model, var_manager, candidates)
    apply_faculty_workload(model, var_manager, data, candidates)
