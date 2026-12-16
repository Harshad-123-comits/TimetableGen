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

class Configuration(BaseModel):
    days: List[str]
    periods: List[Period]
    breaks: List[BreakInfo]

class FacultyAvailability(BaseModel):
    day: str
    availablePeriods: List[str]

class FacultyLeave(BaseModel):
    date: str
    type: str
    fromPeriod: str
    toPeriod: str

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
    resourceRequirement: ResourceRequirement

class ResourceAvailability(BaseModel):
    day: str
    availablePeriods: List[str]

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

class SchedulerInput(BaseModel):
    configuration: Configuration
    faculty: List[Faculty]
    divisions: List[Division]
    batches: List[Batch]
    sessions: List[Session]
    resources: List[Resource]
    constraints: List[Constraint]

# --- Output Models ---

class Diagnostic(BaseModel):
    code: str
    message: str
    sessionId: Optional[str] = None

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
