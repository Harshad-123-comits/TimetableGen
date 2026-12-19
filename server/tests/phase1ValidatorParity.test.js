const path = require('path');
const { spawn } = require('child_process');
const { validateTimetableHardened } = require('../services/timetableValidator');
const { getPythonExecutable } = require('../config/python');

function runPythonMain(payload) {
  return new Promise((resolve, reject) => {
    const pyExe = getPythonExecutable();
    const scriptPath = path.resolve(__dirname, '../../scheduler/main.py');
    const child = spawn(pyExe, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', () => {
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error(`Invalid solver output: ${e.message} | stderr=${stderr} | stdout=${stdout}`));
      }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

function runPythonValidate(payload, timetableEntries) {
  return new Promise((resolve, reject) => {
    const pyExe = getPythonExecutable();
    const schedulerDir = path.resolve(__dirname, '../../scheduler');
    const code = [
      'import sys, json',
      `sys.path.insert(0, ${JSON.stringify(schedulerDir)})`,
      'from models import SchedulerInput, TimetableEntry',
      'from validator import validate_timetable',
      'raw = json.loads(sys.stdin.read())',
      'data = SchedulerInput(**raw["input"])',
      'entries = [TimetableEntry(**e) for e in raw["timetable"]]',
      'diags = validate_timetable(data, entries)',
      'print(json.dumps([d.model_dump() for d in diags]))',
    ].join('\n');
    const child = spawn(pyExe, ['-c', code], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (exitCode) => {
      if (exitCode !== 0) return reject(new Error(`validate failed (${exitCode}): ${stderr}`));
      resolve(JSON.parse(stdout));
    });
    child.stdin.write(JSON.stringify({ input: payload, timetable: timetableEntries }));
    child.stdin.end();
  });
}

function buildDifferentialScenario(seed = 1) {
  const shortSatOnly = ['P1'];
  return {
    configuration: {
      days: ['Monday', 'Tuesday', 'Saturday'],
      periods: [
        { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
        { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
        { id: 'P3', name: 'P3', startTime: '12:00', endTime: '13:00', durationMinutes: 60 },
      ],
      breaks: [{ id: 'B1', name: 'Lunch', startTime: '11:00', endTime: '12:00', type: 'LUNCH' }],
      daySchedules: [{ day: 'Saturday', enabledPeriodIds: shortSatOnly }],
    },
    faculty: [
      {
        id: 'f1',
        name: 'Prof. One',
        departmentId: 'd1',
        maxHoursPerDay: 3,
        maxHoursPerWeek: 6,
        maxConsecutivePeriods: 2,
        availability: [
          { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
          { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
          { day: 'Saturday', availablePeriods: ['P1', 'P2', 'P3'] },
        ],
        leaves: [],
      },
      {
        id: 'f2',
        name: 'Prof. Two',
        departmentId: 'd1',
        maxHoursPerDay: 3,
        maxHoursPerWeek: 6,
        availability: [
          { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3'] },
          { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P3'] },
          { day: 'Saturday', availablePeriods: ['P1', 'P2'] },
        ],
        leaves: [],
      },
    ],
    resources: [
      { id: 'r1', name: 'Room 1', resourceTypeId: 'rt1', resourceCategory: 'CLASSROOM', capacity: 60, maxSimultaneousBatches: 1 },
      { id: 'lab1', name: 'Lab 1', resourceTypeId: 'rt2', resourceCategory: 'LAB', capacity: 60, workstations: 40, maxSimultaneousBatches: 2 },
    ],
    divisions: [{ id: 'div1', name: 'Div A' }],
    batches: [
      { id: 'b1', name: 'B1', divisionId: 'div1' },
      { id: 'b2', name: 'B2', divisionId: 'div1' },
    ],
    sessions: [
      { id: `s1_${seed}`, subjectId: 'sub1', divisionId: 'div1', sessionIndex: 0, type: 'THEORY', durationPeriods: 1, eligibleFacultyIds: ['f1'], resourceRequirement: { minimumCapacity: 30 } },
      { id: `s2_${seed}`, subjectId: 'sub2', divisionId: 'div1', sessionIndex: 1, type: 'THEORY', durationPeriods: 1, eligibleFacultyIds: ['f2'], resourceRequirement: { minimumCapacity: 30 } },
      { id: `s3_${seed}`, subjectId: 'sub3', divisionId: 'div1', batchId: 'b1', sessionIndex: 0, type: 'PRACTICAL', durationPeriods: 1, eligibleFacultyIds: ['f1'], resourceRequirement: { laboratoryMandatory: true, minimumWorkstations: 20 } },
      { id: `s4_${seed}`, subjectId: 'sub3', divisionId: 'div1', batchId: 'b2', sessionIndex: 1, type: 'PRACTICAL', durationPeriods: 1, eligibleFacultyIds: ['f2'], resourceRequirement: { laboratoryMandatory: true, minimumWorkstations: 20 } },
    ],
    constraints: seed % 2 === 0
      ? [{ id: `c_${seed}`, code: 'AVOID_GAPS', type: 'HARD', scope: 'DIVISION', target: { divisionId: 'div1' }, parameters: { maxGapsPerDay: 0 } }]
      : [{ id: `c_${seed}`, code: 'MAX_CONSECUTIVE_LECTURES', type: 'HARD', scope: 'DIVISION', target: { divisionId: 'div1' }, parameters: { maximum: 2 } }],
    fixedOccupancy: [],
  };
}

describe('Phase 1 Audit: Node Validator vs Python Solver Parity', () => {
  it('differential check: Node validator and Python validator both accept solved outputs across multiple scenarios', async () => {
    for (let seed = 1; seed <= 3; seed++) {
      const input = buildDifferentialScenario(seed);
      const solved = await runPythonMain(input);
      expect(['OPTIMAL', 'FEASIBLE']).toContain(solved.status);

      const pyDiags = await runPythonValidate(input, solved.timetable);
      expect(pyDiags).toEqual([]);
      expect(validateTimetableHardened(solved, input)).toBe(true);
    }
  }, 30000);

  it('rejects a period disabled on Saturday by configuration.daySchedules in BOTH Node and Python validators', async () => {
    const input = buildDifferentialScenario(1);
    const solved = await runPythonMain(input);
    const mutated = JSON.parse(JSON.stringify(solved));
    mutated.timetable[0] = {
      ...mutated.timetable[0],
      day: 'Saturday',
      startPeriodId: 'P2',
      periodIds: ['P2'],
    };

    const pyDiags = await runPythonValidate(input, mutated.timetable);
    expect(pyDiags.length).toBeGreaterThan(0);
    expect(() => validateTimetableHardened(mutated, input)).toThrow();
  }, 30000);

  it('rejects DIVISION-scoped HARD MAX_CONSECUTIVE_LECTURES violations in BOTH Node and Python validators', async () => {
    const input = buildDifferentialScenario(1);
    input.configuration.breaks = [];
    input.configuration.periods = [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      { id: 'P3', name: 'P3', startTime: '11:00', endTime: '12:00', durationMinutes: 60 },
    ];
    input.constraints = [
      { id: 'c_div_consec', code: 'MAX_CONSECUTIVE_LECTURES', type: 'HARD', scope: 'DIVISION', target: { divisionId: 'div1' }, parameters: { maximum: 2 } },
    ];
    const invalidTimetable = [
      { sessionId: 's1_1', facultyId: 'f1', resourceId: 'r1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
      { sessionId: 's2_1', facultyId: 'f2', resourceId: 'r1', day: 'Monday', startPeriodId: 'P2', periodIds: ['P2'] },
      { sessionId: 's3_1', facultyId: 'f1', resourceId: 'lab1', day: 'Monday', startPeriodId: 'P3', periodIds: ['P3'] },
      { sessionId: 's4_1', facultyId: 'f2', resourceId: 'lab1', day: 'Tuesday', startPeriodId: 'P1', periodIds: ['P1'] },
    ];

    const pyDiags = await runPythonValidate(input, invalidTimetable);
    expect(pyDiags.length).toBeGreaterThan(0);
    expect(() => validateTimetableHardened({ status: 'OPTIMAL', timetable: invalidTimetable }, input)).toThrow(/MAX_CONSECUTIVE_LECTURES/);
  }, 30000);

  it('mutation parity: injecting 1 violation of each constraint class is rejected by BOTH Python and Node validators', async () => {
    const base = buildDifferentialScenario(1);
    base.configuration.breaks = [];
    base.configuration.periods = [
      { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60 },
      { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60 },
      { id: 'P3', name: 'P3', startTime: '11:00', endTime: '12:00', durationMinutes: 60 },
    ];
    const baseValid = [
      { sessionId: 's1_1', facultyId: 'f1', resourceId: 'r1', day: 'Monday', startPeriodId: 'P1', periodIds: ['P1'] },
      { sessionId: 's2_1', facultyId: 'f2', resourceId: 'r1', day: 'Monday', startPeriodId: 'P2', periodIds: ['P2'] },
      { sessionId: 's3_1', facultyId: 'f1', resourceId: 'lab1', day: 'Tuesday', startPeriodId: 'P1', periodIds: ['P1'] },
      { sessionId: 's4_1', facultyId: 'f2', resourceId: 'lab1', day: 'Tuesday', startPeriodId: 'P1', periodIds: ['P1'] },
    ];
    expect(await runPythonValidate(base, baseValid)).toEqual([]);
    expect(validateTimetableHardened({ status: 'OPTIMAL', timetable: baseValid }, base)).toBe(true);

    const mutations = [
      {
        name: 'missing session (exactly once)',
        mutate: (_inp, tt) => tt.slice(0, 3),
      },
      {
        name: 'faculty collision',
        mutate: (_inp, tt) => {
          tt[1].facultyId = 'f1';
          tt[1].day = 'Monday';
          tt[1].startPeriodId = 'P1';
          tt[1].periodIds = ['P1'];
          return tt;
        },
      },
      {
        name: 'resource collision (exceeds maxSimultaneousBatches)',
        mutate: (inp, tt) => {
          inp.resources[1].maxSimultaneousBatches = 1;
          return tt;
        },
      },
      {
        name: 'division collision (same slot for s1 & s2)',
        mutate: (_inp, tt) => {
          tt[1].day = 'Monday';
          tt[1].startPeriodId = 'P1';
          tt[1].periodIds = ['P1'];
          tt[1].resourceId = 'lab1';
          return tt;
        },
      },
      {
        name: 'mandatory break violated',
        mutate: (inp, tt) => {
          inp.faculty[0].mandatoryBreakPeriods = ['P1'];
          return tt;
        },
      },
      {
        name: 'faculty full-day leave violated',
        mutate: (inp, tt) => {
          // 2026-08-17 is Monday
          inp.faculty[0].leaves = [{ date: '2026-08-17', type: 'FULL_DAY', fromPeriod: '', toPeriod: '' }];
          return tt;
        },
      },
      {
        name: 'workstations exceeded for parallel batches',
        mutate: (inp, tt) => {
          inp.resources[1].workstations = 30; // s3 + s4 need 20 + 20 = 40
          return tt;
        },
      },
      {
        name: 'faculty maxHoursPerDay exceeded',
        mutate: (inp, tt) => {
          inp.faculty[0].maxHoursPerDay = 0.5;
          return tt;
        },
      },
    ];

    for (const m of mutations) {
      const inpCopy = JSON.parse(JSON.stringify(base));
      const ttCopy = m.mutate(inpCopy, JSON.parse(JSON.stringify(baseValid)));
      const pyRes = await runPythonValidate(inpCopy, ttCopy);
      let nodeRejected = false;
      try {
        validateTimetableHardened({ status: 'OPTIMAL', timetable: ttCopy }, inpCopy);
      } catch {
        nodeRejected = true;
      }
      expect({ case: m.name, pyRejected: pyRes.length > 0, nodeRejected }).toEqual({
        case: m.name,
        pyRejected: true,
        nodeRejected: true,
      });
    }
  }, 45000);
});
