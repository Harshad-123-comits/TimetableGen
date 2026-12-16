import sys
import json
import traceback
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field
from ortools.sat.python import cp_model


class ExamDateItem(BaseModel):
    date: str
    dayIndex: int


class ExamSlotItem(BaseModel):
    id: str
    name: str
    startTime: str
    endTime: str
    slotIndex: int = 0


class ExamRoomItem(BaseModel):
    id: str
    name: str
    seatingCapacity: int = Field(ge=1)


class ExamInvigilatorItem(BaseModel):
    id: str
    name: str
    departmentId: Optional[str] = None
    maxDuties: int = Field(default=4, ge=0)


class ExamRuleItem(BaseModel):
    code: str
    type: str = "SOFT"
    weight: int = 5
    params: Dict[str, Any] = Field(default_factory=dict)


class LockedExamSpec(BaseModel):
    date: str
    slotId: str
    roomIds: List[str] = Field(default_factory=list)
    invigilatorIds: List[str] = Field(default_factory=list)


class ExamItem(BaseModel):
    id: str
    subjectId: str
    subjectName: str = ""
    subjectCode: str = ""
    year: str = "General"
    groupKey: str = "ALL"
    studentCount: int = Field(default=60, ge=1)
    invigilatorsPerRoom: int = Field(default=1, ge=1)
    teachingFacultyIds: List[str] = Field(default_factory=list)
    locked: Optional[LockedExamSpec] = None


class ExamSolverConfig(BaseModel):
    minGapDays: int = Field(default=0, ge=0)
    allowRoomSplitting: bool = True
    maxDutiesPerFaculty: int = Field(default=4, ge=1)
    timeLimitSeconds: int = Field(default=20, ge=1)


class ExamSolverInput(BaseModel):
    examDates: List[ExamDateItem] = Field(default_factory=list)
    slots: List[ExamSlotItem] = Field(default_factory=list)
    rooms: List[ExamRoomItem] = Field(default_factory=list)
    invigilators: List[ExamInvigilatorItem] = Field(default_factory=list)
    exams: List[ExamItem] = Field(default_factory=list)
    config: ExamSolverConfig = Field(default_factory=ExamSolverConfig)
    rules: List[ExamRuleItem] = Field(default_factory=list)


class ExamDiagnostic(BaseModel):
    code: str
    message: str
    suggestedRelaxation: Optional[str] = None


def exams_share_student_group(e1: ExamItem, e2: ExamItem) -> bool:
    if e1.year != e2.year:
        return False
    g1 = (e1.groupKey or "ALL").strip().upper()
    g2 = (e2.groupKey or "ALL").strip().upper()
    if g1 == "ALL" or g2 == "ALL":
        return True
    return g1 == g2


def solve_exam_timetable(data: ExamSolverInput) -> Dict[str, Any]:
    dates = sorted(data.examDates, key=lambda d: d.dayIndex)
    slots = sorted(data.slots, key=lambda s: s.slotIndex)
    rooms = data.rooms
    invigilators = data.invigilators
    exams = data.exams
    cfg = data.config

    if not exams:
        return {
            "status": "OPTIMAL",
            "assignments": [],
            "diagnostics": [],
            "statistics": {"solveTimeSeconds": 0.0, "objectiveValue": 0},
        }

    # Preflight feasibility diagnostics
    if not dates or not slots:
        return {
            "status": "INFEASIBLE",
            "assignments": [],
            "diagnostics": [
                ExamDiagnostic(
                    code="NO_EXAM_SLOTS",
                    message="No exam dates or slots available after exclusions.",
                    suggestedRelaxation="Extend exam date range or add daily slots.",
                ).model_dump()
            ],
            "statistics": {},
        }

    if not rooms:
        return {
            "status": "INFEASIBLE",
            "assignments": [],
            "diagnostics": [
                ExamDiagnostic(
                    code="NO_EXAM_ROOMS",
                    message="No exam rooms selected in configuration.",
                    suggestedRelaxation="Select at least one examination room.",
                ).model_dump()
            ],
            "statistics": {},
        }

    total_room_capacity = sum(r.seatingCapacity for r in rooms)
    max_single_room = max(r.seatingCapacity for r in rooms)
    for e in exams:
        if not cfg.allowRoomSplitting and e.studentCount > max_single_room:
            return {
                "status": "INFEASIBLE",
                "assignments": [],
                "diagnostics": [
                    ExamDiagnostic(
                        code="INSUFFICIENT_SINGLE_ROOM_CAPACITY",
                        message=f"Exam {e.subjectCode or e.subjectName} ({e.studentCount} students) exceeds largest room ({max_single_room}).",
                        suggestedRelaxation="Enable room splitting or add larger rooms.",
                    ).model_dump()
                ],
                "statistics": {},
            }
        if e.studentCount > total_room_capacity:
            return {
                "status": "INFEASIBLE",
                "assignments": [],
                "diagnostics": [
                    ExamDiagnostic(
                        code="INSUFFICIENT_ROOM_SEATING",
                        message=f"Exam {e.subjectCode or e.subjectName} needs {e.studentCount} seats, total available is {total_room_capacity}.",
                        suggestedRelaxation="Add more examination rooms.",
                    ).model_dump()
                ],
                "statistics": {},
            }

    total_invig_duties = sum(inv.maxDuties for inv in invigilators)
    min_invig_needed = sum(e.invigilatorsPerRoom for e in exams)
    if total_invig_duties < min_invig_needed:
        return {
            "status": "INFEASIBLE",
            "assignments": [],
            "diagnostics": [
                ExamDiagnostic(
                    code="INSUFFICIENT_INVIGILATORS",
                    message=f"Invigilator capacity ({total_invig_duties} duties) is below minimum required ({min_invig_needed}).",
                    suggestedRelaxation="Add more invigilators or increase maxDutiesPerFaculty.",
                ).model_dump()
            ],
            "statistics": {},
        }

    effective_min_gap = cfg.minGapDays
    for rule in data.rules:
        if rule.code == "MIN_GAP_DAYS" and rule.type == "HARD":
            effective_min_gap = max(effective_min_gap, int(rule.params.get("days", rule.params.get("minimum", 1))))

    # Check if student groups have enough span/slots
    num_time_slots = len(dates) * len(slots)
    group_counts: Dict[str, int] = {}
    for idx_i, ei in enumerate(exams):
        clashes = 1 + sum(1 for idx_j, ej in enumerate(exams) if idx_i != idx_j and exams_share_student_group(ei, ej))
        group_counts[ei.year] = max(group_counts.get(ei.year, 0), clashes)

    for year_label, cnt in group_counts.items():
        if cnt > num_time_slots:
            return {
                "status": "INFEASIBLE",
                "assignments": [],
                "diagnostics": [
                    ExamDiagnostic(
                        code="INSUFFICIENT_EXAM_SLOTS_FOR_YEAR",
                        message=f"{year_label} has {cnt} mutually clashing exams but only {num_time_slots} slots.",
                        suggestedRelaxation="Extend the exam date range or add daily slots.",
                    ).model_dump()
                ],
                "statistics": {},
            }
        min_days_required = (cnt - 1) * effective_min_gap + cnt if effective_min_gap > 0 else 0
        if effective_min_gap > 0 and min_days_required > (dates[-1].dayIndex - dates[0].dayIndex + 1):
            return {
                "status": "INFEASIBLE",
                "assignments": [],
                "diagnostics": [
                    ExamDiagnostic(
                        code="INSUFFICIENT_EXAM_DAYS",
                        message=f"{year_label} needs at least {min_days_required} days to fit {cnt} exams with {effective_min_gap} gap day(s).",
                        suggestedRelaxation="Reduce min gap days or extend the exam end date.",
                    ).model_dump()
                ],
                "statistics": {},
            }

    model = cp_model.CpModel()

    # Flatten (date_idx, slot_idx) -> k
    time_pairs = []
    pair_lookup: Dict[tuple, int] = {}
    for d_idx, d in enumerate(dates):
        for s_idx, s in enumerate(slots):
            k = len(time_pairs)
            time_pairs.append((d_idx, s_idx))
            pair_lookup[(d.date, s.id)] = k

    E = len(exams)
    K = len(time_pairs)
    R = len(rooms)
    F = len(invigilators)

    at_slot = [[model.NewBoolVar(f"at_{e}_{k}") for k in range(K)] for e in range(E)]
    room_in_slot = [
        [[model.NewBoolVar(f"rm_{e}_{k}_{r}") for r in range(R)] for k in range(K)]
        for e in range(E)
    ]
    invig_in_slot = [
        [[model.NewBoolVar(f"inv_{e}_{k}_{f}") for f in range(F)] for k in range(K)]
        for e in range(E)
    ]

    date_var = [model.NewIntVar(0, dates[-1].dayIndex, f"date_idx_{e}") for e in range(E)]

    # 1. Each exam placed in exactly one (date, slot)
    for e in range(E):
        model.AddExactlyOne(at_slot[e])
        model.Add(date_var[e] == sum(dates[time_pairs[k][0]].dayIndex * at_slot[e][k] for k in range(K)))

    # 2. Link rooms & invigilators to active slot, enforce seating & invigilator count
    for e in range(E):
        total_seats_expr = []
        room_count_expr = []
        for k in range(K):
            for r in range(R):
                model.Add(room_in_slot[e][k][r] <= at_slot[e][k])
                total_seats_expr.append(rooms[r].seatingCapacity * room_in_slot[e][k][r])
                room_count_expr.append(room_in_slot[e][k][r])

            rooms_used_at_k = sum(room_in_slot[e][k][r] for r in range(R))
            for f in range(F):
                model.Add(invig_in_slot[e][k][f] <= at_slot[e][k])
            model.Add(
                sum(invig_in_slot[e][k][f] for f in range(F))
                == exams[e].invigilatorsPerRoom * rooms_used_at_k
            )

        model.Add(sum(total_seats_expr) >= exams[e].studentCount)
        if not cfg.allowRoomSplitting:
            model.Add(sum(room_count_expr) == 1)
        else:
            model.Add(sum(room_count_expr) >= 1)

    # 3. Room & invigilator exclusivity at each slot k
    for k in range(K):
        for r in range(R):
            model.Add(sum(room_in_slot[e][k][r] for e in range(E)) <= 1)
        for f in range(F):
            model.Add(sum(invig_in_slot[e][k][f] for e in range(E)) <= 1)

    # 4. Invigilator duty caps
    duty_vars = []
    for f in range(F):
        dv = model.NewIntVar(0, cfg.maxDutiesPerFaculty if invigilators[f].maxDuties is None else invigilators[f].maxDuties, f"duties_{f}")
        model.Add(dv == sum(invig_in_slot[e][k][f] for e in range(E) for k in range(K)))
        duty_vars.append(dv)

    # 5. Student-group no-clash + minGapDays + same-day checks
    penalty_terms = []
    for e1 in range(E):
        for e2 in range(e1 + 1, E):
            if not exams_share_student_group(exams[e1], exams[e2]):
                continue
            # Hard: cannot be in same time slot k
            for k in range(K):
                model.Add(at_slot[e1][k] + at_slot[e2][k] <= 1)

            diff_abs = model.NewIntVar(0, dates[-1].dayIndex + 1, f"gap_{e1}_{e2}")
            diff_raw = model.NewIntVar(-dates[-1].dayIndex - 1, dates[-1].dayIndex + 1, f"rawgap_{e1}_{e2}")
            model.Add(diff_raw == date_var[e1] - date_var[e2])
            model.AddAbsEquality(diff_abs, diff_raw)

            if effective_min_gap > 0:
                model.Add(diff_abs >= effective_min_gap + 1)

            # Soft: avoid same-day exams (gap == 0) and consecutive-day exams (gap == 1)
            same_day = model.NewBoolVar(f"sameday_{e1}_{e2}")
            model.Add(diff_abs == 0).OnlyEnforceIf(same_day)
            model.Add(diff_abs >= 1).OnlyEnforceIf(same_day.Not())
            penalty_terms.append(40 * same_day)

            consec_day = model.NewBoolVar(f"consec_{e1}_{e2}")
            model.Add(diff_abs == 1).OnlyEnforceIf(consec_day)
            model.Add(diff_abs != 1).OnlyEnforceIf(consec_day.Not())
            penalty_terms.append(12 * consec_day)

    # 6. Locked exam entries
    room_idx_by_id = {r.id: idx for idx, r in enumerate(rooms)}
    invig_idx_by_id = {f.id: idx for idx, f in enumerate(invigilators)}
    for e, exam in enumerate(exams):
        if exam.locked:
            lk = pair_lookup.get((exam.locked.date, exam.locked.slotId))
            if lk is None:
                return {
                    "status": "INFEASIBLE",
                    "assignments": [],
                    "diagnostics": [
                        ExamDiagnostic(
                            code="LOCKED_SLOT_UNAVAILABLE",
                            message=f"Locked exam {exam.subjectCode or exam.subjectName} points to unavailable date/slot ({exam.locked.date} / {exam.locked.slotId}).",
                            suggestedRelaxation="Unlock the exam or restore the date/slot.",
                        ).model_dump()
                    ],
                    "statistics": {},
                }
            model.Add(at_slot[e][lk] == 1)
            for r_id in exam.locked.roomIds:
                if r_id in room_idx_by_id:
                    model.Add(room_in_slot[e][lk][room_idx_by_id[r_id]] == 1)
            for f_id in exam.locked.invigilatorIds:
                if f_id in invig_idx_by_id:
                    model.Add(invig_in_slot[e][lk][invig_idx_by_id[f_id]] == 1)

    # 7. Rules (HARD and SOFT)
    for rule in data.rules:
        code = (rule.code or "").upper()
        is_hard = (rule.type or "SOFT").upper() == "HARD"
        w = max(1, int(rule.weight or 5))
        if code == "AVOID_DATE":
            target_date = rule.params.get("date")
            if target_date:
                for k, (d_idx, _) in enumerate(time_pairs):
                    if dates[d_idx].date == target_date:
                        for e in range(E):
                            if is_hard:
                                model.Add(at_slot[e][k] == 0)
                            else:
                                penalty_terms.append(w * 8 * at_slot[e][k])
        elif code in ("PREFER_MORNING", "AVOID_AFTERNOON") and len(slots) > 1:
            for k, (_, s_idx) in enumerate(time_pairs):
                if s_idx > 0:
                    for e in range(E):
                        if is_hard:
                            model.Add(at_slot[e][k] == 0)
                        else:
                            penalty_terms.append(w * 5 * at_slot[e][k])
        elif code == "MAX_EXAMS_PER_DAY":
            cap = max(1, int(rule.params.get("maximum", 1)))
            if is_hard:
                for d_idx in range(len(dates)):
                    slot_ks = [k for k, (dk, _) in enumerate(time_pairs) if dk == d_idx]
                    for y in set(ex.year for ex in exams):
                        yr_exams = [e for e, ex in enumerate(exams) if ex.year == y]
                        model.Add(sum(at_slot[e][k] for e in yr_exams for k in slot_ks) <= cap)

    # 8. Soft objectives: invigilator load balance, prefer non-subject faculty, minimize room splitting
    if F > 0:
        max_load = model.NewIntVar(0, max(1, cfg.maxDutiesPerFaculty + E), "max_invig_load")
        for dv in duty_vars:
            model.Add(dv <= max_load)
        penalty_terms.append(10 * max_load)

    for e, exam in enumerate(exams):
        teaching_set = set(exam.teachingFacultyIds)
        for f, inv in enumerate(invigilators):
            if inv.id in teaching_set:
                for k in range(K):
                    penalty_terms.append(12 * invig_in_slot[e][k][f])

    for e in range(E):
        for k in range(K):
            for r in range(R):
                penalty_terms.append(3 * room_in_slot[e][k][r])

    if penalty_terms:
        model.Minimize(sum(penalty_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(cfg.timeLimitSeconds)
    status = solver.Solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "status": "INFEASIBLE",
            "assignments": [],
            "diagnostics": [
                ExamDiagnostic(
                    code="EXAM_SOLVER_INFEASIBLE",
                    message="Could not find a clash-free exam schedule with current dates, rooms, invigilators, and gap rules.",
                    suggestedRelaxation="Relax min gap days, add more exam dates/slots, or add rooms/invigilators.",
                ).model_dump()
            ],
            "statistics": {"solveTimeSeconds": solver.WallTime()},
        }

    assignments = []
    for e, exam in enumerate(exams):
        chosen_k = next(k for k in range(K) if solver.BooleanValue(at_slot[e][k]))
        d_idx, s_idx = time_pairs[chosen_k]
        selected_rooms = [rooms[r] for r in range(R) if solver.BooleanValue(room_in_slot[e][chosen_k][r])]
        selected_invigs = [invigilators[f].id for f in range(F) if solver.BooleanValue(invig_in_slot[e][chosen_k][f])]

        remaining_students = exam.studentCount
        room_allocs = []
        inv_cursor = 0
        for r_item in selected_rooms:
            alloc = min(remaining_students, r_item.seatingCapacity)
            remaining_students = max(0, remaining_students - alloc)
            assigned_invigs = selected_invigs[inv_cursor : inv_cursor + exam.invigilatorsPerRoom]
            inv_cursor += exam.invigilatorsPerRoom
            room_allocs.append({
                "resourceId": r_item.id,
                "roomName": r_item.name,
                "allocatedStudents": alloc,
                "invigilatorIds": assigned_invigs,
            })

        assignments.append({
            "examSessionId": exam.id,
            "subjectId": exam.subjectId,
            "subjectName": exam.subjectName,
            "subjectCode": exam.subjectCode,
            "year": exam.year,
            "groupKey": exam.groupKey,
            "studentCount": exam.studentCount,
            "date": dates[d_idx].date,
            "slotId": slots[s_idx].id,
            "slotName": slots[s_idx].name,
            "startTime": slots[s_idx].startTime,
            "endTime": slots[s_idx].endTime,
            "roomAllocations": room_allocs,
            "locked": bool(exam.locked is not None),
        })

    return {
        "status": "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE",
        "assignments": assignments,
        "diagnostics": [],
        "statistics": {
            "solveTimeSeconds": solver.WallTime(),
            "objectiveValue": solver.ObjectiveValue(),
        },
    }


def main():
    try:
        raw = sys.stdin.read()
        if not raw.strip():
            print(json.dumps({"status": "ERROR", "diagnostics": [{"code": "EMPTY_INPUT", "message": "No JSON input"}]}))
            sys.exit(1)
        data = ExamSolverInput(**json.loads(raw))
        res = solve_exam_timetable(data)
        print(json.dumps(res))
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({
            "status": "ERROR",
            "diagnostics": [{"code": "EXAM_SOLVER_ERROR", "message": str(exc)}],
        }))


if __name__ == "__main__":
    main()
