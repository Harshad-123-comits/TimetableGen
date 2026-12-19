import copy
import sys
import os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from models import (
    SchedulerInput,
    Configuration,
    Period,
    BreakInfo,
    DaySchedule,
    Faculty,
    FacultyAvailability,
    Resource,
    ResourceRequirement,
    Division,
    Batch,
    Session,
    Constraint,
    FixedOccupancyEntry,
    TimetableEntry,
)
from scheduler import solve_timetable
from validator import validate_timetable


def _base_input():
    config = Configuration(
        days=["Monday", "Tuesday", "Saturday"],
        periods=[
            Period(id="P1", name="P1", startTime="09:00", endTime="10:00", durationMinutes=60),
            Period(id="P2", name="P2", startTime="10:00", endTime="11:00", durationMinutes=60),
            Period(id="P3", name="P3", startTime="12:00", endTime="13:00", durationMinutes=60),
        ],
        breaks=[BreakInfo(id="B1", name="Lunch", startTime="11:00", endTime="12:00")],
        daySchedules=[DaySchedule(day="Saturday", enabledPeriodIds=["P1"])],
    )
    faculty = [
        Faculty(
            id="f1",
            name="Dr. Alpha",
            departmentId="d1",
            maxHoursPerDay=2,
            maxHoursPerWeek=4,
            maxConsecutivePeriods=2,
            availability=[
                FacultyAvailability(day="Monday", availablePeriods=["P1", "P2", "P3"]),
                FacultyAvailability(day="Tuesday", availablePeriods=["P1", "P2", "P3"]),
                FacultyAvailability(day="Saturday", availablePeriods=["P1", "P2", "P3"]),
            ],
        ),
        Faculty(
            id="f2",
            name="Prof. Beta",
            departmentId="d1",
            maxHoursPerDay=3,
            maxHoursPerWeek=6,
            availability=[
                FacultyAvailability(day="Monday", availablePeriods=["P1", "P2", "P3"]),
                FacultyAvailability(day="Tuesday", availablePeriods=["P1", "P2", "P3"]),
                FacultyAvailability(day="Saturday", availablePeriods=["P1", "P2"]),
            ],
        ),
    ]
    resources = [
        Resource(id="r1", name="Room 101", resourceTypeId="rt1", capacity=60, resourceCategory="CLASSROOM", maxSimultaneousBatches=1),
        Resource(id="lab1", name="Lab A", resourceTypeId="rt2", capacity=60, workstations=40, resourceCategory="LAB", maxSimultaneousBatches=2),
    ]
    divisions = [Division(id="div1", name="Div A")]
    batches = [Batch(id="b1", name="B1", divisionId="div1"), Batch(id="b2", name="B2", divisionId="div1")]
    sessions = [
        Session(
            id="s1",
            subjectId="sub1",
            divisionId="div1",
            sessionIndex=0,
            type="THEORY",
            durationPeriods=1,
            eligibleFacultyIds=["f1"],
            resourceRequirement=ResourceRequirement(minimumCapacity=30),
        ),
        Session(
            id="s2",
            subjectId="sub2",
            divisionId="div1",
            sessionIndex=1,
            type="THEORY",
            durationPeriods=1,
            eligibleFacultyIds=["f2"],
            resourceRequirement=ResourceRequirement(minimumCapacity=30),
        ),
        Session(
            id="s3",
            subjectId="sub3",
            divisionId="div1",
            batchId="b1",
            sessionIndex=0,
            type="PRACTICAL",
            durationPeriods=1,
            eligibleFacultyIds=["f1"],
            resourceRequirement=ResourceRequirement(laboratoryMandatory=True, minimumWorkstations=20),
        ),
        Session(
            id="s4",
            subjectId="sub3",
            divisionId="div1",
            batchId="b2",
            sessionIndex=1,
            type="PRACTICAL",
            durationPeriods=1,
            eligibleFacultyIds=["f2"],
            resourceRequirement=ResourceRequirement(laboratoryMandatory=True, minimumWorkstations=20),
        ),
    ]
    return SchedulerInput(
        configuration=config,
        faculty=faculty,
        resources=resources,
        divisions=divisions,
        batches=batches,
        sessions=sessions,
        constraints=[],
    )


def test_validator_catches_day_schedule_disabled_period():
    data = _base_input()
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert validate_timetable(data, out.timetable) == []

    # Mutate s1 onto Saturday P2 (disabled by daySchedules!)
    bad = copy.deepcopy(out.timetable)
    bad[0] = TimetableEntry(sessionId="s1", facultyId="f1", resourceId="r1", day="Saturday", startPeriodId="P2", periodIds=["P2"])
    diags = validate_timetable(data, bad)
    assert len(diags) > 0, "validator.py failed to reject period disabled on Saturday by daySchedules"


def test_validator_catches_ineligible_faculty_and_unavailable_faculty_and_bad_resource():
    data = _base_input()
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE")

    # 1. Ineligible faculty (s1 only allows f1, mutate to f2)
    bad_fac = copy.deepcopy(out.timetable)
    s1_entry = next(e for e in bad_fac if e.sessionId == "s1")
    s1_entry.facultyId = "f2"
    assert len(validate_timetable(data, bad_fac)) > 0

    # 2. Unavailable faculty slot (f2 is not available Saturday P3)
    data2 = _base_input()
    data2.configuration.daySchedules = []
    bad_avail = [
        TimetableEntry(sessionId="s1", facultyId="f1", resourceId="r1", day="Monday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s2", facultyId="f2", resourceId="r1", day="Saturday", startPeriodId="P3", periodIds=["P3"]),
        TimetableEntry(sessionId="s3", facultyId="f1", resourceId="lab1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s4", facultyId="f2", resourceId="lab1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
    ]
    assert len(validate_timetable(data2, bad_avail)) > 0

    # 3. Wrong resource category (s3 requires LAB, given CLASSROOM r1)
    bad_res = copy.deepcopy(out.timetable)
    s3_entry = next(e for e in bad_res if e.sessionId == "s3")
    s3_entry.resourceId = "r1"
    s3_entry.day = "Tuesday"
    s3_entry.startPeriodId = "P3"
    s3_entry.periodIds = ["P3"]
    assert len(validate_timetable(data, bad_res)) > 0


def test_validator_catches_fixed_occupancy_division_and_workload_and_hard_constraints():
    data = _base_input()
    data.constraints = [
        Constraint(id="c1", code="AVOID_GAPS", type="HARD", scope="DIVISION", target={"divisionId": "div1"}, parameters={"maxGapsPerDay": 0})
    ]
    # Create a gap on Monday (P1 and P3 used, P2 idle)
    gapped = [
        TimetableEntry(sessionId="s1", facultyId="f1", resourceId="r1", day="Monday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s2", facultyId="f2", resourceId="r1", day="Monday", startPeriodId="P3", periodIds=["P3"]),
        TimetableEntry(sessionId="s3", facultyId="f1", resourceId="lab1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s4", facultyId="f2", resourceId="lab1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
    ]
    assert len(validate_timetable(data, gapped)) > 0, "validator.py missed HARD AVOID_GAPS"

    # Violate f1 maxHoursPerDay=2 on Monday (3 hours = P1, P2, P3) + consecutive=2
    data_workload = _base_input()
    data_workload.sessions.append(
        Session(id="s5", subjectId="sub5", divisionId="div1", sessionIndex=2, type="THEORY", durationPeriods=1, eligibleFacultyIds=["f1"], resourceRequirement=ResourceRequirement())
    )
    overloaded = [
        TimetableEntry(sessionId="s1", facultyId="f1", resourceId="r1", day="Monday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s2", facultyId="f2", resourceId="r1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s3", facultyId="f1", resourceId="lab1", day="Monday", startPeriodId="P2", periodIds=["P2"]),
        TimetableEntry(sessionId="s4", facultyId="f2", resourceId="lab1", day="Tuesday", startPeriodId="P2", periodIds=["P2"]),
        TimetableEntry(sessionId="s5", facultyId="f1", resourceId="r1", day="Monday", startPeriodId="P3", periodIds=["P3"]),
    ]
    assert len(validate_timetable(data_workload, overloaded)) > 0, "validator.py missed maxHoursPerDay"

    # Violate fixedOccupancy divisionId collision
    data_occ = _base_input()
    data_occ.fixedOccupancy = [
        FixedOccupancyEntry(divisionId="div1", day="Monday", periodIds=["P1"])
    ]
    colliding = [
        TimetableEntry(sessionId="s1", facultyId="f1", resourceId="r1", day="Monday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s2", facultyId="f2", resourceId="r1", day="Tuesday", startPeriodId="P1", periodIds=["P1"]),
        TimetableEntry(sessionId="s3", facultyId="f1", resourceId="lab1", day="Tuesday", startPeriodId="P2", periodIds=["P2"]),
        TimetableEntry(sessionId="s4", facultyId="f2", resourceId="lab1", day="Tuesday", startPeriodId="P2", periodIds=["P2"]),
    ]
    assert len(validate_timetable(data_occ, colliding)) > 0, "validator.py missed fixedOccupancy.divisionId"


def test_solver_division_max_consecutive_allows_parallel_batch_labs():
    # Regression parity: parallel batch sessions in P1 + one theory in P2 = 2 consecutive slots, NOT 3!
    config = Configuration(
        days=["Monday"],
        periods=[
            Period(id="P1", name="P1", startTime="09:00", endTime="10:00", durationMinutes=60),
            Period(id="P2", name="P2", startTime="10:00", endTime="11:00", durationMinutes=60),
        ],
        breaks=[],
    )
    faculty = [
        Faculty(id="f1", name="F1", departmentId="d1", availability=[FacultyAvailability(day="Monday", availablePeriods=["P1", "P2"])]),
        Faculty(id="f2", name="F2", departmentId="d1", availability=[FacultyAvailability(day="Monday", availablePeriods=["P1", "P2"])]),
    ]
    resources = [
        Resource(id="r1", name="R1", resourceTypeId="rt1", capacity=60, resourceCategory="CLASSROOM", maxSimultaneousBatches=1),
        Resource(id="lab1", name="L1", resourceTypeId="rt2", capacity=60, workstations=40, resourceCategory="LAB", maxSimultaneousBatches=2),
    ]
    divisions = [Division(id="div1", name="Div1")]
    batches = [Batch(id="b1", name="B1", divisionId="div1"), Batch(id="b2", name="B2", divisionId="div1")]
    sessions = [
        Session(id="s1", subjectId="sub1", divisionId="div1", sessionIndex=0, type="THEORY", durationPeriods=1, eligibleFacultyIds=["f1"], resourceRequirement=ResourceRequirement()),
        Session(id="s2", subjectId="sub2", divisionId="div1", batchId="b1", sessionIndex=0, type="PRACTICAL", durationPeriods=1, eligibleFacultyIds=["f1"], resourceRequirement=ResourceRequirement(laboratoryMandatory=True)),
        Session(id="s3", subjectId="sub2", divisionId="div1", batchId="b2", sessionIndex=1, type="PRACTICAL", durationPeriods=1, eligibleFacultyIds=["f2"], resourceRequirement=ResourceRequirement(laboratoryMandatory=True)),
    ]
    constraints = [
        Constraint(id="c2", code="MAX_CONSECUTIVE_LECTURES", type="HARD", scope="DIVISION", target={"divisionId": "div1"}, parameters={"maximum": 2})
    ]
    data = SchedulerInput(configuration=config, faculty=faculty, resources=resources, divisions=divisions, batches=batches, sessions=sessions, constraints=constraints)
    out = solve_timetable(data)
    assert out.status in ("OPTIMAL", "FEASIBLE"), f"Expected FEASIBLE when parallel labs share 1 slot + 1 lecture (2 slots <= 2), got {out.status}"
    assert validate_timetable(data, out.timetable) == []
