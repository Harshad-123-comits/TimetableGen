import os
from ortools.sat.python import cp_model

from models import SchedulerInput, SchedulerOutput, TimetableEntry, SolverStatistics
from candidate_generator import generate_candidates
from diagnostics import DiagnosticLogger, analyze_infeasibility
from variables import VariableManager
from hard_constraints import apply_structural_hard_constraints
from objective import ObjectiveBuilder, apply_minimal_change_objective
from constraint_registry import apply_registry_constraints
from validator import validate_timetable


def solve_timetable(data: SchedulerInput) -> SchedulerOutput:
    logger = DiagnosticLogger()

    # 1. Candidate Generation
    candidates = generate_candidates(data, logger)
    if logger.has_errors():
        return SchedulerOutput(status="INFEASIBLE", diagnostics=logger.get_all())

    # 2. Model & Variables
    model = cp_model.CpModel()
    var_manager = VariableManager(model)
    var_manager.create_variables(candidates)

    # 3. Hard Constraints
    apply_structural_hard_constraints(model, var_manager, data, candidates)

    # 4. Objective & Soft Constraints
    obj_builder = ObjectiveBuilder(model, var_manager, data, candidates)
    apply_registry_constraints(data.constraints, obj_builder, logger)
    apply_minimal_change_objective(obj_builder, data)
    if logger.has_errors():
        return SchedulerOutput(status="ERROR", diagnostics=logger.get_all())

    obj_builder.build()

    # 5. Solve
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(data.timeLimitSeconds or 60.0)
    solver.parameters.num_workers = int(data.numWorkers or min(8, os.cpu_count() or 4))
    if data.randomSeed is not None:
        solver.parameters.random_seed = int(data.randomSeed)

    status = solver.Solve(model)

    if status == cp_model.OPTIMAL or status == cp_model.FEASIBLE:
        timetable = []
        for c, var in var_manager.variables.items():
            if solver.Value(var) == 1:
                timetable.append(
                    TimetableEntry(
                        sessionId=c.session.id,
                        facultyId=c.faculty.id,
                        resourceId=c.resource.id,
                        day=c.day,
                        startPeriodId=c.start_period.id,
                        periodIds=c.period_ids,
                    )
                )

        # 6. Validation
        validation_errors = validate_timetable(data, timetable)
        if validation_errors:
            return SchedulerOutput(status="ERROR", diagnostics=validation_errors)

        stats = SolverStatistics(
            objectiveValue=solver.ObjectiveValue(),
            bestBound=solver.BestObjectiveBound(),
            wallTime=solver.WallTime(),
            numBranches=solver.NumBranches(),
            numConflicts=solver.NumConflicts(),
        )

        status_str = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
        return SchedulerOutput(status=status_str, timetable=timetable, statistics=stats)

    elif status == cp_model.INFEASIBLE:
        infeas_diags = analyze_infeasibility(data)
        return SchedulerOutput(status="INFEASIBLE", diagnostics=infeas_diags)
    else:
        return SchedulerOutput(
            status="UNKNOWN",
            diagnostics=analyze_infeasibility(data),
        )
