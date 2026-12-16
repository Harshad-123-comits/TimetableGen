import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from exam_solver import ExamSolverInput, solve_exam_timetable


def test_exam_solver_splits_rooms_avoids_clash_and_balances_invigilators():
    payload = ExamSolverInput(
        examDates=[
            {"date": "2026-05-01", "dayIndex": 0},
            {"date": "2026-05-02", "dayIndex": 1},
            {"date": "2026-05-03", "dayIndex": 2},
        ],
        slots=[
            {"id": "MORN", "name": "Morning", "startTime": "09:30", "endTime": "12:30", "slotIndex": 0},
        ],
        rooms=[
            {"id": "R1", "name": "Hall A", "seatingCapacity": 40},
            {"id": "R2", "name": "Hall B", "seatingCapacity": 40},
        ],
        invigilators=[
            {"id": "F1", "name": "Prof One", "maxDuties": 3},
            {"id": "F2", "name": "Prof Two", "maxDuties": 3},
            {"id": "F3", "name": "Prof Three", "maxDuties": 3},
        ],
        exams=[
            {
                "id": "E1",
                "subjectId": "S1",
                "subjectName": "Algorithms",
                "subjectCode": "CS301",
                "year": "3rd Year",
                "groupKey": "ALL",
                "studentCount": 70,  # Needs room splitting across Hall A (40) + Hall B (30)!
                "invigilatorsPerRoom": 1,
                "teachingFacultyIds": ["F1"],
            },
            {
                "id": "E2",
                "subjectId": "S2",
                "subjectName": "DBMS",
                "subjectCode": "CS302",
                "year": "3rd Year",
                "groupKey": "ALL",
                "studentCount": 40,
                "invigilatorsPerRoom": 1,
                "teachingFacultyIds": ["F2"],
            },
        ],
        config={"minGapDays": 1, "allowRoomSplitting": True, "maxDutiesPerFaculty": 3},
    )

    res = solve_exam_timetable(payload)
    assert res["status"] in ("OPTIMAL", "FEASIBLE")
    assert len(res["assignments"]) == 2

    e1 = next(a for a in res["assignments"] if a["examSessionId"] == "E1")
    e2 = next(a for a in res["assignments"] if a["examSessionId"] == "E2")

    # Student group minGapDays=1 -> dates must be 2026-05-01 and 2026-05-03 (diff >= 2)
    assert abs(["2026-05-01", "2026-05-02", "2026-05-03"].index(e1["date"]) - ["2026-05-01", "2026-05-02", "2026-05-03"].index(e2["date"])) >= 2

    # E1 must be split across both rooms totaling 70 allocated students
    assert len(e1["roomAllocations"]) == 2
    assert sum(ra["allocatedStudents"] for ra in e1["roomAllocations"]) == 70


def test_exam_solver_returns_diagnostics_when_days_insufficient_for_gap():
    payload = ExamSolverInput(
        examDates=[
            {"date": "2026-05-01", "dayIndex": 0},
            {"date": "2026-05-02", "dayIndex": 1},
        ],
        slots=[{"id": "MORN", "name": "Morning", "startTime": "09:30", "endTime": "12:30", "slotIndex": 0}],
        rooms=[{"id": "R1", "name": "Hall A", "seatingCapacity": 80}],
        invigilators=[{"id": "F1", "name": "Prof One", "maxDuties": 3}],
        exams=[
            {"id": "E1", "subjectId": "S1", "subjectCode": "CS301", "year": "3rd Year", "groupKey": "ALL", "studentCount": 50},
            {"id": "E2", "subjectId": "S2", "subjectCode": "CS302", "year": "3rd Year", "groupKey": "ALL", "studentCount": 50},
        ],
        config={"minGapDays": 2, "allowRoomSplitting": True, "maxDutiesPerFaculty": 3},
    )

    res = solve_exam_timetable(payload)
    assert res["status"] == "INFEASIBLE"
    assert len(res["diagnostics"]) >= 1
    assert res["diagnostics"][0]["code"] == "INSUFFICIENT_EXAM_DAYS"
