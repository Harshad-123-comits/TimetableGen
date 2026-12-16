import sys
import os
import json
import pytest

# Add parent dir to path so we can import modules
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from models import SchedulerInput
from scheduler import solve_timetable

def create_base_input() -> dict:
    return {
        "configuration": {
            "days": ["Monday", "Tuesday"],
            "periods": [
                {"id": "P1", "name": "Period 1", "startTime": "08:00", "endTime": "09:00", "durationMinutes": 60},
                {"id": "P2", "name": "Period 2", "startTime": "09:00", "endTime": "10:00", "durationMinutes": 60},
                {"id": "P3", "name": "Period 3", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60}
            ],
            "breaks": []
        },
        "faculty": [
            {
                "id": "F1", "name": "Prof A", "departmentId": "D1",
                "availability": [
                    {"day": "Monday", "availablePeriods": ["P1", "P2", "P3"]},
                    {"day": "Tuesday", "availablePeriods": ["P1", "P2", "P3"]}
                ]
            },
            {
                "id": "F2", "name": "Prof B", "departmentId": "D1",
                "availability": [
                    {"day": "Monday", "availablePeriods": ["P1", "P2", "P3"]},
                    {"day": "Tuesday", "availablePeriods": ["P1", "P2", "P3"]}
                ]
            }
        ],
        "divisions": [{"id": "DIV1", "name": "Division 1"}],
        "batches": [],
        "resources": [
            {
                "id": "R1", "name": "Room 1", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60,
                "availability": []
            },
            {
                "id": "R2", "name": "Lab 1", "resourceTypeId": "LAB", "resourceCategory": "ROOM", "capacity": 30,
                "equipmentIds": ["EQ1"],
                "availability": []
            }
        ],
        "sessions": [
            {
                "id": "S1", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": 1,
                "type": "LECTURE", "durationPeriods": 1, "eligibleFacultyIds": ["F1"],
                "resourceRequirement": {"minimumCapacity": 60}
            },
            {
                "id": "S2", "subjectId": "SUB2", "divisionId": "DIV1", "sessionIndex": 1,
                "type": "PRACTICAL", "durationPeriods": 2, "eligibleFacultyIds": ["F2"],
                "resourceRequirement": {"resourceTypeId": "LAB", "requiredEquipmentIds": ["EQ1"]}
            }
        ],
        "constraints": []
    }

def test_deterministic_scenario():
    base_data = create_base_input()
    data = SchedulerInput(**base_data)
    
    output = solve_timetable(data)
    assert output.status in ["OPTIMAL", "FEASIBLE"]
    assert len(output.timetable) == 2
    
    # Verify S2 (lab) spans 2 periods consecutively
    s2_entry = next(e for e in output.timetable if e.sessionId == "S2")
    assert len(s2_entry.periodIds) == 2
    assert s2_entry.resourceId == "R2"
    assert s2_entry.facultyId == "F2"

def test_infeasible_no_resource():
    base_data = create_base_input()
    # Require equipment that doesn't exist
    base_data["sessions"][0]["resourceRequirement"]["requiredEquipmentIds"] = ["NON_EXISTENT"]
    data = SchedulerInput(**base_data)
    
    output = solve_timetable(data)
    assert output.status == "INFEASIBLE"
    assert len(output.diagnostics) > 0
    assert output.diagnostics[0].code == "NO_COMPATIBLE_RESOURCE"

def test_infeasible_faculty_unavailable():
    base_data = create_base_input()
    base_data["faculty"][0]["availability"] = []
    data = SchedulerInput(**base_data)
    
    output = solve_timetable(data)
    assert output.status == "INFEASIBLE"
    assert output.diagnostics[0].code == "NO_CANDIDATES"

def test_faculty_leave():
    base_data = create_base_input()
    # Faculty F1 has full day leave on Monday
    # So F1 can only be scheduled on Tuesday
    base_data["faculty"][0]["leaves"] = [{"date": "2026-08-17", "type": "SICK", "fromPeriod": "", "toPeriod": ""}] # 2026-08-17 is Monday
    data = SchedulerInput(**base_data)
    
    output = solve_timetable(data)
    assert output.status in ["OPTIMAL", "FEASIBLE"]
    s1_entry = next(e for e in output.timetable if e.sessionId == "S1")
    assert s1_entry.day == "Tuesday" # Must be scheduled on Tuesday

def test_capacity_failure():
    base_data = create_base_input()
    base_data["sessions"][0]["resourceRequirement"]["minimumCapacity"] = 100
    data = SchedulerInput(**base_data)
    output = solve_timetable(data)
    assert output.status == "INFEASIBLE"

def test_division_overload():
    base_data = create_base_input()
    # Only 6 total periods available for the division (3 periods * 2 days)
    # Add 6 more 1-period sessions requiring F1 and R1. Total 1 + 2 + 6 = 9 periods needed!
    for i in range(6):
        base_data["sessions"].append({
            "id": f"S_extra_{i}", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": i,
            "type": "LECTURE", "durationPeriods": 1, "eligibleFacultyIds": ["F1", "F2"],
            "resourceRequirement": {"minimumCapacity": 10}
        })
    data = SchedulerInput(**base_data)
    output = solve_timetable(data)
    assert output.status == "INFEASIBLE"
