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
    FixedOccupancyEntry,
)
from scheduler import solve_timetable


def test_fixed_occupancy_blocks_division_faculty_and_resource():
    inp = SchedulerInput(
        configuration=Configuration(
            days=["Monday"],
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
                availability=[FacultyAvailability(day="Monday", availablePeriods=["P1", "P2"])],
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
            )
        ],
        fixedOccupancy=[
            FixedOccupancyEntry(
                facultyId="f_other",
                resourceId="r_other",
                divisionId="div1",
                day="Monday",
                periodIds=["P1"],
            )
        ],
    )

    out = solve_timetable(inp)
    assert out.status in ("OPTIMAL", "FEASIBLE")
    assert len(out.timetable) == 1
    assert out.timetable[0].startPeriodId == "P2"
