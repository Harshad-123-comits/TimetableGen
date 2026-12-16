from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field

# --- Input Models ---

class Period(BaseModel):
    id: str
    name: str
    startTime: str
    endTime: str
    durationMinutes: int

class BreakInfo(BaseModel):
    id: str
    name: str
    startTime: str
    endTime: str

class DaySchedule(BaseModel):
    day: str
    endTime: Optional[str] = None
    enabledPeriodIds: List[str] = Field(default_factory=list)

class Configuration(BaseModel):
    days: List[str]
    periods: List[Period]
    breaks: List[BreakInfo] = Field(default_factory=list)
    daySchedules: List[DaySchedule] = Field(default_factory=list)

class FacultyAvailability(BaseModel):
    day: str
    availablePeriods: List[str]

class FacultyLeave(BaseModel):
    date: str
    type: str
    fromPeriod: Optional[str] = ""
    toPeriod: Optional[str] = ""

class Faculty(BaseModel):
    id: str
    name: str
    departmentId: str
    maxHoursPerDay: Optional[float] = None
    maxHoursPerWeek: Optional[float] = None
    maxConsecutivePeriods: Optional[int] = None
    requiresBreak: Optional[bool] = None
    minBreaksPerDay: Optional[int] = None
    minBreakDurationMinutes: Optional[int] = None
    preferredBreakPeriods: List[str] = Field(default_factory=list)
    mandatoryBreakPeriods: List[str] = Field(default_factory=list)
    preferredTeachingPeriods: List[str] = Field(default_factory=list)
    availability: List[FacultyAvailability] = Field(default_factory=list)
    leaves: List[FacultyLeave] = Field(default_factory=list)

class Division(BaseModel):
    id: str
    name: str

class Batch(BaseModel):
    id: str
    name: str
    divisionId: str

class ResourceRequirement(BaseModel):
    resourceTypeId: Optional[str] = None
    minimumCapacity: int = 0
    requiredEquipmentIds: List[str] = Field(default_factory=list)
    laboratoryMandatory: bool = False
    preferredResourceId: Optional[str] = None
    minimumWorkstations: int = 0
    requiredSimultaneousBatches: int = 1

class Session(BaseModel):
    id: str
    subjectId: str
    divisionId: str
    batchId: Optional[str] = None
    sessionIndex: int
    type: str
    durationPeriods: int
    eligibleFacultyIds: List[str] = Field(default_factory=list)
    resourceRequirement: ResourceRequirement = Field(default_factory=ResourceRequirement)

class ResourceAvailability(BaseModel):
    day: str
    availablePeriods: List[str] = Field(default_factory=list)

    # Support legacy/alternate field name periodIds if passed
    periodIds: Optional[List[str]] = None

class Resource(BaseModel):
    id: str
    name: str
    resourceTypeId: str
    resourceCategory: str
    capacity: int = 0
    availability: List[ResourceAvailability] = Field(default_factory=list)
    equipmentIds: List[str] = Field(default_factory=list)
    workstations: int = 0
    maxSimultaneousBatches: int = 1

class Constraint(BaseModel):
    id: str
    code: str
    type: str  # 'HARD' or 'SOFT'
    scope: str
    target: Dict[str, Any] = Field(default_factory=dict)
    parameters: Dict[str, Any] = Field(default_factory=dict)
    priority: int = 1
    weight: float = 1.0

class FixedOccupancyEntry(BaseModel):
    facultyId: Optional[str] = None
    resourceId: Optional[str] = None
    divisionId: Optional[str] = None
    batchIds: List[str] = Field(default_factory=list)
    day: str
    periodIds: List[str] = Field(default_factory=list)

class LockedAssignment(BaseModel):
    sessionId: str
    facultyId: str
    resourceId: str
    day: str
    periodIds: List[str]

class PreviousAssignment(BaseModel):
    sessionId: str
    facultyId: str
    resourceId: str
    day: str
    startPeriodId: str

class SchedulerInput(BaseModel):
    configuration: Configuration
    faculty: List[Faculty]
    divisions: List[Division]
    batches: List[Batch] = Field(default_factory=list)
    sessions: List[Session]
    resources: List[Resource]
    constraints: List[Constraint] = Field(default_factory=list)
    fixedOccupancy: List[FixedOccupancyEntry] = Field(default_factory=list)
    lockedAssignments: List[LockedAssignment] = Field(default_factory=list)
    previousAssignments: List[PreviousAssignment] = Field(default_factory=list)
    minimizeChanges: bool = False
    timeLimitSeconds: float = 60.0
    numWorkers: int = 4
    randomSeed: Optional[int] = 42

# --- Output Models ---

class Diagnostic(BaseModel):
    code: str
    message: str
    sessionId: Optional[str] = None
    details: Optional[Dict[str, Any]] = None

class TimetableEntry(BaseModel):
    sessionId: str
    facultyId: str
    resourceId: str
    day: str
    startPeriodId: str
    periodIds: List[str]

class SolverStatistics(BaseModel):
    objectiveValue: float
    bestBound: float
    wallTime: float
    numBranches: int
    numConflicts: int

class SchedulerOutput(BaseModel):
    status: str
    timetable: List[TimetableEntry] = Field(default_factory=list)
    statistics: Optional[SolverStatistics] = None
    diagnostics: List[Diagnostic] = Field(default_factory=list)
    violations: List[Any] = Field(default_factory=list)
