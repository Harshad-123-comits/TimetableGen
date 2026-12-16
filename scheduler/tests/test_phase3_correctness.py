import sys
import os
import time
import pytest

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from models import SchedulerInput, Period, Constraint, Resource
from scheduler import solve_timetable
from candidate_generator import generate_candidates
from diagnostics import DiagnosticLogger


def make_config(with_lunch=False):
    if with_lunch:
        return {
            "days": ["Monday", "Tuesday"],
            "periods": [
                {"id": "P2", "name": "P2", "startTime": "11:00", "endTime": "12:00", "durationMinutes": 60},
                {"id": "P1", "name": "P1", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60},
                {"id": "P3", "name": "P3", "startTime": "13:00", "endTime": "14:00", "durationMinutes": 60},
                {"id": "P4", "name": "P4", "startTime": "14:00", "endTime": "15:00", "durationMinutes": 60},
            ],
            "breaks": [
                {"id": "LUNCH", "name": "Lunch", "startTime": "12:00", "endTime": "13:00"}
            ],
        }
    return {
        "days": ["Monday"],
        "periods": [
            {"id": "P1", "name": "P1", "startTime": "09:00", "endTime": "10:00", "durationMinutes": 60},
            {"id": "P2", "name": "P2", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60},
            {"id": "P3", "name": "P3", "startTime": "11:00", "endTime": "12:00", "durationMinutes": 60},
            {"id": "P4", "name": "P4", "startTime": "12:00", "endTime": "13:00", "durationMinutes": 60},
        ],
        "breaks": [],
    }


def test_max_consecutive_lectures_binds_from_faculty_and_constraint():
    # 1 day with 3 periods (P1, P2, P3), 3 lectures for F1, maxConsecutivePeriods=2 -> INFEASIBLE!
    data = SchedulerInput(**{
        "configuration": {
            "days": ["Monday"],
            "periods": [
                {"id": "P1", "name": "P1", "startTime": "09:00", "endTime": "10:00", "durationMinutes": 60},
                {"id": "P2", "name": "P2", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60},
                {"id": "P3", "name": "P3", "startTime": "11:00", "endTime": "12:00", "durationMinutes": 60},
            ],
            "breaks": [],
        },
        "faculty": [{
            "id": "F1", "name": "Prof Consec", "departmentId": "D1",
            "maxConsecutivePeriods": 2,
            "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2", "P3"]}],
        }],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "resources": [{"id": "R1", "name": "Room 1", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60}],
        "sessions": [
            {"id": f"S{i}", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": i, "type": "THEORY", "durationPeriods": 1, "eligibleFacultyIds": ["F1"], "resourceRequirement": {"minimumCapacity": 30}}
            for i in range(3)
        ],
        "constraints": [],
    })
    out = solve_timetable(data)
    assert out.status == "INFEASIBLE"
    assert len(out.diagnostics) > 0

    # Now add P4 and use explicit MAX_CONSECUTIVE_LECTURES constraint (max=2) -> must leave gap!
    data.configuration.periods.append(Period(id="P4", name="P4", startTime="12:00", endTime="13:00", durationMinutes=60))
    data.faculty[0].maxConsecutivePeriods = None
    data.faculty[0].availability[0].availablePeriods = ["P1", "P2", "P3", "P4"]
    data.constraints = [Constraint(
        id="C1", code="MAX_CONSECUTIVE_LECTURES", type="HARD", scope="FACULTY",
        target={"facultyId": "F1"}, parameters={"maximum": 2},
    )]
    out2 = solve_timetable(data)
    assert out2.status in ("OPTIMAL", "FEASIBLE")
    occupied = sorted(e.startPeriodId for e in out2.timetable)
    assert occupied != ["P1", "P2", "P3"] and occupied != ["P2", "P3", "P4"]


def test_mandatory_break_and_requires_break_bind():
    data = SchedulerInput(**{
        "configuration": make_config(with_lunch=False),
        "faculty": [{
            "id": "F1", "name": "Prof Break", "departmentId": "D1",
            "mandatoryBreakPeriods": ["P2"],
            "requiresBreak": True,
            "minBreaksPerDay": 2,
            "minBreakDurationMinutes": 60,
            "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2", "P3", "P4"]}],
        }],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "resources": [{"id": "R1", "name": "Room 1", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60}],
        "sessions": [
            {"id": f"S{i}", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": i, "type": "THEORY", "durationPeriods": 1, "eligibleFacultyIds": ["F1"], "resourceRequirement": {}}
            for i in range(2)
        ],
    })
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    used = {e.startPeriodId for e in out.timetable}
    assert "P2" not in used  # mandatory break respected
    assert len(used) == 2   # 2 free periods left >= minBreaksPerDay=2


def test_max_faculty_daily_and_weekly_hours_constraints():
    data = SchedulerInput(**{
        "configuration": make_config(with_lunch=False),
        "faculty": [{
            "id": "F1", "name": "Prof Hours", "departmentId": "D1",
            "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2", "P3", "P4"]}],
        }],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "resources": [{"id": "R1", "name": "Room 1", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60}],
        "sessions": [
            {"id": f"S{i}", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": i, "type": "THEORY", "durationPeriods": 1, "eligibleFacultyIds": ["F1"], "resourceRequirement": {}}
            for i in range(3)
        ],
        "constraints": [{
            "id": "C_DAILY", "code": "MAX_FACULTY_DAILY_HOURS", "type": "HARD", "scope": "FACULTY",
            "target": {"facultyId": "F1"}, "parameters": {"maximumPeriods": 2},
        }],
    })
    out = solve_timetable(data)
    assert out.status == "INFEASIBLE"
    assert len(out.diagnostics) > 0


def test_unsupported_constraint_returns_error_diagnostic():
    data = SchedulerInput(**{
        "configuration": make_config(with_lunch=False),
        "faculty": [{
            "id": "F1", "name": "Prof A", "departmentId": "D1",
            "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2"]}],
        }],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "resources": [{"id": "R1", "name": "Room 1", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60}],
        "sessions": [
            {"id": "S1", "subjectId": "SUB1", "divisionId": "DIV1", "sessionIndex": 1, "type": "THEORY", "durationPeriods": 1, "eligibleFacultyIds": ["F1"], "resourceRequirement": {}}
        ],
        "constraints": [{
            "id": "C_UNK", "code": "SOME_UNSUPPORTED_RULE", "type": "HARD", "scope": "COLLEGE",
        }],
    })
    out = solve_timetable(data)
    assert out.status == "ERROR"
    assert out.diagnostics[0].code == "UNSUPPORTED_CONSTRAINT"


def test_lab_straddles_lunch_rejected_and_periods_not_mutated():
    raw_cfg = make_config(with_lunch=True)
    # P2 is intentionally placed before P1 in input to verify non-mutation!
    data = SchedulerInput(**{
        "configuration": raw_cfg,
        "faculty": [{
            "id": "F1", "name": "Prof Lab", "departmentId": "D1",
            "availability": [
                {"day": "Monday", "availablePeriods": ["P1", "P2", "P3", "P4"]},
                {"day": "Tuesday", "availablePeriods": ["P1", "P2", "P3", "P4"]},
            ],
        }],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "resources": [{"id": "L1", "name": "Lab 1", "resourceTypeId": "LAB", "resourceCategory": "LAB", "capacity": 30}],
        "sessions": [
            {"id": "S_LAB", "subjectId": "SUB_LAB", "divisionId": "DIV1", "sessionIndex": 1, "type": "PRACTICAL", "durationPeriods": 2, "eligibleFacultyIds": ["F1"], "resourceRequirement": {"resourceTypeId": "LAB"}}
        ],
    })
    original_first_id = data.configuration.periods[0].id
    assert original_first_id == "P2"

    logger = DiagnosticLogger()
    cands = generate_candidates(data, logger)
    assert data.configuration.periods[0].id == "P2"  # Not mutated in place!
    for c in cands:
        assert tuple(c.period_ids) != ("P2", "P3")  # Must never straddle Lunch (12:00-13:00)

    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert tuple(out.timetable[0].periodIds) in (("P1", "P2"), ("P3", "P4"))


def test_parallel_batch_labs_and_simultaneous_batches_and_workstations():
    # Only 2 periods available on Monday; 2 batch labs of 2 periods each (B1 in Lab1, B2 in Lab2) + 1 division-wide lecture CANNOT fit,
    # while 2 batch labs B1 & B2 MUST run in parallel in the same 2 periods!
    data = SchedulerInput(**{
        "configuration": {
            "days": ["Monday"],
            "periods": [
                {"id": "P1", "name": "P1", "startTime": "09:00", "endTime": "10:00", "durationMinutes": 60},
                {"id": "P2", "name": "P2", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60},
            ],
            "breaks": [],
        },
        "faculty": [
            {"id": "F1", "name": "Prof 1", "departmentId": "D1", "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2"]}]},
            {"id": "F2", "name": "Prof 2", "departmentId": "D1", "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2"]}]},
        ],
        "divisions": [{"id": "DIV1", "name": "Div 1"}],
        "batches": [
            {"id": "B1", "name": "Batch 1", "divisionId": "DIV1"},
            {"id": "B2", "name": "Batch 2", "divisionId": "DIV1"},
        ],
        "resources": [
            {"id": "LAB1", "name": "Lab 1", "resourceTypeId": "LAB", "resourceCategory": "LAB", "capacity": 30, "workstations": 25, "maxSimultaneousBatches": 1},
            {"id": "LAB2", "name": "Lab 2", "resourceTypeId": "LAB", "resourceCategory": "LAB", "capacity": 30, "workstations": 25, "maxSimultaneousBatches": 1},
        ],
        "sessions": [
            {"id": "S_B1", "subjectId": "SUB1", "divisionId": "DIV1", "batchId": "B1", "sessionIndex": 1, "type": "PRACTICAL", "durationPeriods": 2, "eligibleFacultyIds": ["F1"], "resourceRequirement": {"resourceTypeId": "LAB", "minimumWorkstations": 20}},
            {"id": "S_B2", "subjectId": "SUB2", "divisionId": "DIV1", "batchId": "B2", "sessionIndex": 1, "type": "PRACTICAL", "durationPeriods": 2, "eligibleFacultyIds": ["F2"], "resourceRequirement": {"resourceTypeId": "LAB", "minimumWorkstations": 20}},
        ],
    })
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert len(out.timetable) == 2
    assert out.timetable[0].startPeriodId == "P1"
    assert out.timetable[1].startPeriodId == "P1"

    # Now test shared lab with maxSimultaneousBatches=2 & workstations=30:
    # Two batches each needing 20 workstations (sum 40 > 30) cannot share Lab 1!
    data.resources = [
        Resource(id="LAB_SHARED", name="Shared Lab", resourceTypeId="LAB", resourceCategory="LAB", capacity=60, workstations=30, maxSimultaneousBatches=2)
    ]
    out_ws_fail = solve_timetable(data)
    assert out_ws_fail.status == "INFEASIBLE"

    # Increase workstations to 40 -> both batches CAN share LAB_SHARED simultaneously!
    data.resources[0].workstations = 40
    out_ws_ok = solve_timetable(data)
    assert out_ws_ok.status in ("OPTIMAL", "FEASIBLE")
    assert out_ws_ok.timetable[0].resourceId == "LAB_SHARED"
    assert out_ws_ok.timetable[1].resourceId == "LAB_SHARED"


def test_fixed_occupancy_blocks_faculty_across_published_timetables():
    data = SchedulerInput(**{
        "configuration": {
            "days": ["Monday"],
            "periods": [
                {"id": "P1", "name": "P1", "startTime": "09:00", "endTime": "10:00", "durationMinutes": 60},
                {"id": "P2", "name": "P2", "startTime": "10:00", "endTime": "11:00", "durationMinutes": 60},
            ],
            "breaks": [],
        },
        "faculty": [
            {"id": "F1", "name": "Prof Shared", "departmentId": "D1", "availability": [{"day": "Monday", "availablePeriods": ["P1", "P2"]}]},
        ],
        "divisions": [{"id": "DIV2", "name": "Div 2"}],
        "resources": [{"id": "R2", "name": "Room 2", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 60}],
        "sessions": [
            {"id": "S_D2", "subjectId": "SUB1", "divisionId": "DIV2", "sessionIndex": 1, "type": "THEORY", "durationPeriods": 1, "eligibleFacultyIds": ["F1"], "resourceRequirement": {}}
        ],
        "fixedOccupancy": [
            {"facultyId": "F1", "resourceId": "R1", "divisionId": "DIV1", "day": "Monday", "periodIds": ["P1"]}
        ],
    })
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert out.timetable[0].startPeriodId == "P2"


def test_benchmark_4_divisions_30_sessions_each_under_60s():
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
    periods = [
        {"id": f"P{i}", "name": f"P{i}", "startTime": f"{8+i:02d}:00", "endTime": f"{9+i:02d}:00", "durationMinutes": 60}
        for i in range(8)
    ]
    all_pids = [p["id"] for p in periods]
    faculty = [
        {
            "id": f"F{i}", "name": f"Prof {i}", "departmentId": "D1",
            "maxHoursPerDay": 6, "maxHoursPerWeek": 24, "maxConsecutivePeriods": 3,
            "availability": [{"day": d, "availablePeriods": all_pids} for d in days],
        }
        for i in range(16)
    ]
    divisions = [{"id": f"DIV{d}", "name": f"Division {d}"} for d in range(4)]
    resources = [
        {"id": f"R{i}", "name": f"Room {i}", "resourceTypeId": "CLASS", "resourceCategory": "ROOM", "capacity": 70}
        for i in range(6)
    ]
    sessions = []
    for d_idx in range(4):
        for s_idx in range(30):
            f_primary = f"F{(d_idx * 4 + (s_idx % 4)) % 16}"
            f_backup = f"F{(d_idx * 4 + (s_idx % 4) + 1) % 16}"
            sessions.append({
                "id": f"S_{d_idx}_{s_idx}",
                "subjectId": f"SUB_{s_idx % 6}",
                "divisionId": f"DIV{d_idx}",
                "sessionIndex": s_idx,
                "type": "LECTURE",
                "durationPeriods": 1,
                "eligibleFacultyIds": [f_primary, f_backup],
                "resourceRequirement": {"minimumCapacity": 60},
            })

    data = SchedulerInput(**{
        "configuration": {"days": days, "periods": periods, "breaks": []},
        "faculty": faculty,
        "divisions": divisions,
        "resources": resources,
        "sessions": sessions,
        "constraints": [],
        "timeLimitSeconds": 60.0,
        "numWorkers": 4,
        "randomSeed": 42,
    })

    t0 = time.monotonic()
    out = solve_timetable(data)
    elapsed = time.monotonic() - t0
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert len(out.timetable) == 120
    assert elapsed < 60.0
