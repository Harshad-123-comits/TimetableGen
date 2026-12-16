const mongoose = require('mongoose');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, './.env') });

const { Faculty } = require('./models/Faculty');
const { Subject } = require('./models/Subject');
const Resource = require('./models/Resource');
const Timetable = require('./models/Timetable');
const Constraint = require('./models/Constraint');
const { Department } = require('./models/AcademicHierarchy');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongoServer;
async function connect() {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  process.env.MONGODB_URI = uri;
  await mongoose.connect(uri);
  console.log('Connected to Memory MongoDB');
}

async function seedData(size, facultyCount, sessionCount, resourceCount) {
  console.log(`\n--- Seeding ${size} Dataset ---`);
  
  const CollegeConfig = require('./models/CollegeConfig');

  await Promise.all([
    Faculty.deleteMany({}),
    Subject.deleteMany({}),
    Resource.deleteMany({}),
    Timetable.deleteMany({}),
    Constraint.deleteMany({}),
    Department.deleteMany({}),
    CollegeConfig.deleteMany({})
  ]);

  await CollegeConfig.create({
    name: 'Main Campus',
    isActive: true,
    collegeStartTime: '09:00',
    collegeEndTime: '16:00',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    periods: [
      { id: "P1", name: "09:00 - 10:00", type: "TEACHING", startTime: "09:00", endTime: "10:00", durationMinutes: 60 },
      { id: "P2", name: "10:00 - 11:00", type: "TEACHING", startTime: "10:00", endTime: "11:00", durationMinutes: 60 },
      { id: "P3", name: "11:00 - 11:15", type: "BREAK", startTime: "11:00", endTime: "11:15", durationMinutes: 15 },
      { id: "P4", name: "11:15 - 12:15", type: "TEACHING", startTime: "11:15", endTime: "12:15", durationMinutes: 60 },
      { id: "P5", name: "12:15 - 13:15", type: "TEACHING", startTime: "12:15", endTime: "13:15", durationMinutes: 60 },
      { id: "P6", name: "13:15 - 14:00", type: "BREAK", startTime: "13:15", endTime: "14:00", durationMinutes: 45 },
      { id: "P7", name: "14:00 - 15:00", type: "TEACHING", startTime: "14:00", endTime: "15:00", durationMinutes: 60 },
      { id: "P8", name: "15:00 - 16:00", type: "TEACHING", startTime: "15:00", endTime: "16:00", durationMinutes: 60 },
    ]
  });

  const dept = await Department.create({ name: `${size} Engineering`, code: `DEPT_${size}` });
  const context = { departmentId: dept._id, academicYear: '2026-2027', semester: 'Odd' };

  const faculty = [];
  for (let i = 0; i < facultyCount; i++) {
    faculty.push(await Faculty.create({
      departmentId: dept._id,
      name: `Prof. ${size} ${i}`,
      code: `F${size}${i}`,
      employeeId: `EMP_${size}_${i}`,
      email: `f${i}@test.com`,
      maxPeriodsPerWeek: 15,
      maxConsecutivePeriods: 2,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    }));
  }

  const ResourceType = require('./models/ResourceType');
  await ResourceType.deleteMany({});
  const rtClass = await ResourceType.create({ departmentId: dept._id, name: 'Classroom', code: 'CLASS', category: 'CLASSROOM' });
  const rtLab = await ResourceType.create({ departmentId: dept._id, name: 'Laboratory', code: 'LAB', category: 'LABORATORY' });

  const resources = [];
  for (let i = 0; i < resourceCount; i++) {
    const isLab = i % 3 === 0;
    resources.push(await Resource.create({
      departmentId: dept._id,
      name: `Room ${size} ${i}`,
      code: `R${size}${i}`,
      resourceCategory: isLab ? 'LAB' : 'ROOM',
      resourceTypeId: isLab ? rtLab._id : rtClass._id,
      capacity: isLab ? 30 : 60
    }));
  }

  const { Semester, Division, Batch, AcademicYear } = require('./models/AcademicHierarchy');
  await AcademicYear.deleteMany({});
  await Semester.deleteMany({});
  await Division.deleteMany({});
  await Batch.deleteMany({});
  
  const ay = await AcademicYear.create({
    departmentId: dept._id,
    name: '2026-2027',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2027-05-31')
  });

  const sem = await Semester.create({
    departmentId: dept._id,
    academicYearId: ay._id,
    name: `Sem 1`,
    term: `Odd`
  });
  
  const div = await Division.create({
    departmentId: dept._id,
    semesterId: sem._id,
    name: `Div A`
  });

  const { TeachingSession } = require('./models/Subject');
  await TeachingSession.deleteMany({});
  
  const subjects = [];
  let currentSessions = 0;
  let i = 0;
  while(currentSessions < sessionCount) {
    const isLab = i % 4 === 0;
    const sub = await Subject.create({
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      name: `Subject ${size} ${i}`,
      code: `SUB${size}${i}`,
      type: isLab ? 'PRACTICAL' : 'THEORY',
      requiredPeriodsPerWeek: isLab ? 2 : 3,
      periodsPerSession: isLab ? 2 : 1,
      laboratoryMandatory: isLab,
      minimumCapacity: isLab ? 30 : 60
    });
    subjects.push(sub);
    
    const sessionsToCreate = isLab ? 1 : 3;
    for (let s=0; s < sessionsToCreate; s++) {
      const assignedFaculty = faculty[i % faculty.length];
      await TeachingSession.create({
        subjectId: sub._id,
        facultyId: assignedFaculty._id,
        divisionId: div._id,
        type: isLab ? 'PRACTICAL' : 'THEORY',
        durationPeriods: isLab ? 2 : 1,
        sessionIndex: s + 1,
        consecutive: isLab
      });
      currentSessions++;
    }
    i++;
  }

  const draftTimetable = await Timetable.create({
    academicContext: context._id,
    name: `${size} Benchmark Timetable`,
    status: 'DRAFT',
    createdBy: new mongoose.Types.ObjectId()
  });

  console.log(`Seeded: ${faculty.length} Faculty, ${subjects.length} Subjects (~${currentSessions} sessions), ${resources.length} Resources.`);
  return { context: { ...context, semesterId: sem._id, divisionId: div._id }, timetableId: draftTimetable._id };
}

async function runSchedulerBenchmark(size, context, timetableId) {
  console.log(`\n--- Running Scheduler for ${size} ---`);
  return new Promise(async (resolve) => {
    const startTime = Date.now();
    try {
      const { buildSchedulerInput } = require('./services/schedulerService');
      const inputObject = await buildSchedulerInput(context, timetableId.toString(), process.env.MONGODB_URI);
      const inputPayload = JSON.stringify(inputObject);
      
      const venvPython = path.join(__dirname, '../scheduler/venv/Scripts/python.exe');
      const scriptPath = path.join(__dirname, '../scheduler/main.py');
      const child = spawn(venvPython, [scriptPath]);
      
      child.stdin.write(inputPayload);
      child.stdin.end();

      let stdoutData = '';
      child.stdout.on('data', d => stdoutData += d.toString());

      child.on('close', (code) => {
        const runtimeMs = Date.now() - startTime;
        let parsed = null;
        try { parsed = JSON.parse(stdoutData); } catch (e) {}
        resolve({
          runtimeMs,
          status: parsed ? parsed.status : 'ERROR',
          diagnostics: parsed ? parsed.diagnostics : null,
          objectiveValue: parsed ? parsed.qualityScore : null,
          qualityScore: parsed ? parsed.qualityScore : null,
          candidates: parsed ? parsed.statistics?.branches : null
        });
      });
    } catch (err) {
      const runtimeMs = Date.now() - startTime;
      resolve({
        runtimeMs,
        status: 'ERROR',
        diagnostics: [{ code: 'SCHEDULER_RUNTIME_ERROR', message: err.message }]
      });
    }
  });
}

async function runFailureInjection() {
  console.log(`\n--- Running Failure Injection Test ---`);
  return new Promise((resolve) => {
    const startTime = Date.now();
    const venvPython = path.join(__dirname, '../scheduler/venv/Scripts/python.exe');
    const scriptPath = path.join(__dirname, '../scheduler/main.py');
    const child = spawn(venvPython, [scriptPath]);
    
    // Intentionally malformed payload (missing required fields)
    const malformedPayload = JSON.stringify({
      config: { days: ["Monday"] }
    });
    
    child.stdin.write(malformedPayload);
    child.stdin.end();

    let stdoutData = '';
    child.stdout.on('data', d => stdoutData += d.toString());

    child.on('close', () => {
      const runtimeMs = Date.now() - startTime;
      let parsed = null;
      try { parsed = JSON.parse(stdoutData); } catch (e) {}
      resolve({
        runtimeMs,
        status: parsed ? parsed.status : 'ERROR',
        diagnostics: parsed ? parsed.diagnostics : null
      });
    });
  });
}

async function main() {
  await connect();
  try {
    const small = await seedData('Small', 10, 20, 5);
    const resSmall = await runSchedulerBenchmark('Small', small.context, small.timetableId);

    const medium = await seedData('Medium', 25, 60, 15);
    const resMedium = await runSchedulerBenchmark('Medium', medium.context, medium.timetableId);

    const large = await seedData('Large', 50, 150, 30);
    const resLarge = await runSchedulerBenchmark('Large', large.context, large.timetableId);

    const failureTest = await runFailureInjection();

    console.log('\n--- BENCHMARK RESULTS ---');
    console.log(JSON.stringify({
      performance: {
        small: resSmall,
        medium: resMedium,
        large: resLarge
      },
      reliability: {
        malformedPayload: failureTest
      }
    }, null, 2));

  } catch (error) {
    console.error('Benchmark failed:', error);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongoServer) {
      await mongoServer.stop();
    }
  }
}

main().catch(console.error);
