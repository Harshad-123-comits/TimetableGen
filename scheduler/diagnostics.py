from typing import List, Dict, Set
from models import Diagnostic, SchedulerInput
from time_utils import time_to_minutes, get_weekday


class DiagnosticLogger:
    def __init__(self):
        self.diagnostics: List[Diagnostic] = []

    def error(self, code: str, message: str, session_id: str = None, details: Dict = None):
        self.diagnostics.append(Diagnostic(code=code, message=message, sessionId=session_id, details=details))

    def has_errors(self) -> bool:
        return len(self.diagnostics) > 0

    def get_all(self) -> List[Diagnostic]:
        return self.diagnostics


def analyze_infeasibility(data: SchedulerInput) -> List[Diagnostic]:
    """
    Produces actionable diagnostics explaining why the CP-SAT solver returned INFEASIBLE.
    Checks division slot capacity, single-faculty workload/availability bottlenecks,
    resource capacity saturation, and conflicting constraints.
    """
    diags: List[Diagnostic] = []
    periods = sorted(data.configuration.periods, key=lambda p: time_to_minutes(p.startTime))
    num_days = len(data.configuration.days)
    total_slots = num_days * len(periods)

    # 1. Division capacity bottleneck (accounting for parallel batch sessions)
    sessions_by_div: Dict[str, List] = {}
    for s in data.sessions:
        sessions_by_div.setdefault(s.divisionId, []).append(s)

    for div_id, div_sessions in sessions_by_div.items():
        div_wide_periods = sum(s.durationPeriods for s in div_sessions if s.batchId is None)
        batch_max: Dict[str, int] = {}
        for s in div_sessions:
            if s.batchId:
                batch_max[s.batchId] = batch_max.get(s.batchId, 0) + s.durationPeriods
        max_batch_periods = max(batch_max.values()) if batch_max else 0
        effective_needed = div_wide_periods + max_batch_periods
        if effective_needed > total_slots:
            diags.append(
                Diagnostic(
                    code="DIVISION_CAPACITY_EXCEEDED",
                    message=(
                        f"Division {div_id} requires {effective_needed} effective periods "
                        f"but only {total_slots} slots exist in the week."
                    ),
                    details={
                        "divisionId": div_id,
                        "requiredPeriods": effective_needed,
                        "availableSlots": total_slots,
                        "suggestedRelaxations": [
                            "Allow Saturday or add more teaching periods per day",
                            "Reduce weekly periods or split parallel practical batches",
                        ],
                    },
                )
            )

    # 2. Dedicated faculty availability / workload bottlenecks
    faculty_map = {f.id: f for f in data.faculty}
    fac_required_periods: Dict[str, int] = {}
    fac_required_sessions: Dict[str, List[str]] = {}
    period_mins_avg = (
        sum(p.durationMinutes for p in periods) / len(periods) if periods else 60
    )

    for s in data.sessions:
        if len(s.eligibleFacultyIds) == 1:
            fid = s.eligibleFacultyIds[0]
            fac_required_periods[fid] = fac_required_periods.get(fid, 0) + s.durationPeriods
            fac_required_sessions.setdefault(fid, []).append(s.id)

    for fid, req_periods in fac_required_periods.items():
        f = faculty_map.get(fid)
        if not f:
            continue
        mandatory = set(f.mandatoryBreakPeriods or [])
        leave_days_full = {get_weekday(l.date) for l in f.leaves if not l.fromPeriod and not l.toPeriod}
        avail_count = 0
        for a in f.availability:
            if a.day in leave_days_full:
                continue
            avail_count += len([p for p in a.availablePeriods if p not in mandatory])

        if req_periods > avail_count:
            diags.append(
                Diagnostic(
                    code="FACULTY_AVAILABILITY_BOTTLENECK",
                    message=(
                        f"Faculty '{f.name}' needs {req_periods} periods across {len(fac_required_sessions[fid])} "
                        f"session(s) but only has {avail_count} available periods after leaves and mandatory breaks."
                    ),
                    sessionId=fac_required_sessions[fid][0],
                    details={
                        "facultyId": fid,
                        "requiredPeriods": req_periods,
                        "availablePeriods": avail_count,
                        "suggestedRelaxations": [
                            f"Expand weekly availability for {f.name}",
                            "Assign an additional eligible faculty member to these subjects",
                        ],
                    },
                )
            )

        if f.maxHoursPerWeek is not None and req_periods * period_mins_avg > f.maxHoursPerWeek * 60 + 1e-6:
            diags.append(
                Diagnostic(
                    code="FACULTY_WEEKLY_HOURS_EXCEEDED",
                    message=(
                        f"Faculty '{f.name}' is assigned {req_periods} periods (~{req_periods * period_mins_avg / 60:.1f}h), "
                        f"exceeding maxHoursPerWeek ({f.maxHoursPerWeek}h)."
                    ),
                    sessionId=fac_required_sessions[fid][0],
                    details={
                        "facultyId": fid,
                        "suggestedRelaxations": [
                            f"Increase maxHoursPerWeek for {f.name}",
                            "Share subjects with another eligible faculty member",
                        ],
                    },
                )
            )

    # 3. Resource bottleneck
    for r in data.resources:
        req_only_this = [
            s for s in data.sessions
            if s.resourceRequirement.preferredResourceId == r.id
            or (
                s.resourceRequirement.resourceTypeId == r.resourceTypeId
                and sum(1 for r2 in data.resources if r2.resourceTypeId == r.resourceTypeId and r2.capacity >= s.resourceRequirement.minimumCapacity) == 1
            )
        ]
        if req_only_this:
            needed = sum(s.durationPeriods for s in req_only_this)
            cap_slots = total_slots * max(1, r.maxSimultaneousBatches)
            if needed > cap_slots:
                diags.append(
                    Diagnostic(
                        code="RESOURCE_BOTTLENECK",
                        message=f"Resource '{r.name}' requires {needed} periods but only has {cap_slots} batch-slots.",
                        sessionId=req_only_this[0].id,
                        details={
                            "resourceId": r.id,
                            "neededPeriods": needed,
                            "capacitySlots": cap_slots,
                            "suggestedRelaxations": [
                                "Add a second compatible room or lab",
                                "Increase maxSimultaneousBatches or allow cross-department resources",
                            ],
                        },
                    )
                )

    # 4. Constraint diagnostics fallback
    if not diags:
        active_hard = [c.code for c in data.constraints if c.type == "HARD"]
        diags.append(
            Diagnostic(
                code="SOLVER_INFEASIBLE",
                message=(
                    "No valid timetable satisfies all simultaneous faculty, room, division, and hard constraints"
                    + (f" (active hard constraints: {', '.join(sorted(set(active_hard)))})" if active_hard else "")
                    + "."
                ),
                details={
                    "activeHardConstraints": active_hard,
                    "sessionCount": len(data.sessions),
                    "suggestedRelaxations": [
                        "Allow Saturday or extra teaching periods",
                        "Convert one or more HARD constraints to SOFT rules",
                        "Add a second lab or expand faculty availability",
                    ],
                },
            )
        )

    return diags
