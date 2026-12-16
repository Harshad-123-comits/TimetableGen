import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from models import (
    SchedulerInput,
    Configuration,
    DaySchedule,
    Period,
    Faculty,
    FacultyAvailability,
    Division,
    Session,
    Resource,
    ResourceRequirement,
)
from scheduler import solve_timetable


def test_day_schedules_restricts_short_saturday_periods():
    inp = SchedulerInput(
        configuration=Configuration(
            days=["Saturday"],
            periods=[
                Period(id="P1", name="P1", startTime="09:00", endTime="10:00", durationMinutes=60),
                Period(id="P2", name="P2", startTime="10:00", endTime="11:00", durationMinutes=60),
            ],
            breaks=[],
            daySchedules=[DaySchedule(day="Saturday", enabledPeriodIds=["P1"])],
        ),
        faculty=[
            Faculty(
                id="f1",
                name="Prof A",
                departmentId="d1",
                availability=[FacultyAvailability(day="Saturday", availablePeriods=["P1", "P2"])],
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
                subjectId="sub1",
                divisionId="div1",
                sessionIndex=2,
                type="THEORY",
                durationPeriods=1,
                eligibleFacultyIds=["f1"],
                resourceRequirement=ResourceRequirement(minimumCapacity=30),
            ),
        ],
    )

    out = solve_timetable(inp)
    # Only P1 is enabled on Saturday, so 2 sessions for 1 division cannot both fit
    assert out.status == "INFEASIBLE"
