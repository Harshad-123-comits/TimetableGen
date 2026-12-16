import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from models import (
    SchedulerInput,
    Configuration,
    Period,
    Faculty,
    FacultyAvailability,
    Division,
    Session,
    Resource,
    ResourceRequirement,
    LockedAssignment,
    PreviousAssignment,
)
from scheduler import solve_timetable


def test_locked_assignments_and_minimal_change_objective():
    inp = SchedulerInput(
        configuration=Configuration(
            days=["Monday", "Tuesday"],
            periods=[
                Period(id="P1", name="P1", startTime="09:00", endTime="10:00", durationMinutes=60),
                Period(id="P2", name="P2", startTime="10:00", endTime="11:00", durationMinutes=60),
            ],
            breaks=[],
        ),
        faculty=[
            Faculty(
                id="f1",
                name="Prof A",
                departmentId="d1",
                availability=[
                    FacultyAvailability(day="Monday", availablePeriods=["P1", "P2"]),
                    FacultyAvailability(day="Tuesday", availablePeriods=["P1", "P2"]),
                ],
            )
        ],
        divisions=[Division(id="div1", name="Div A")],
        resources=[
            Resource(id="r1", name="Room 1", resourceTypeId="rt1", resourceCategory="ROOM", capacity=60)
        ],
        sessions=[
            Session(
                id="s1",
                subjectId="sub1",
                divisionId="div1",
                sessionIndex=1,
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
                eligibleFacultyIds=["f1"],
                resourceRequirement=ResourceRequirement(minimumCapacity=30),
            ),
        ],
        lockedAssignments=[
            LockedAssignment(
                sessionId="s1",
                facultyId="f1",
                resourceId="r1",
                day="Tuesday",
                periodIds=["P2"],
            )
        ],
        previousAssignments=[
            PreviousAssignment(
                sessionId="s2",
                facultyId="f1",
                resourceId="r1",
                day="Monday",
                startPeriodId="P2",
            )
        ],
        minimizeChanges=True,
    )

    out = solve_timetable(inp)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    by_sid = {e.sessionId: e for e in out.timetable}
    assert by_sid["s1"].day == "Tuesday"
    assert by_sid["s1"].startPeriodId == "P2"
    assert by_sid["s2"].day == "Monday"
    assert by_sid["s2"].startPeriodId == "P2"
