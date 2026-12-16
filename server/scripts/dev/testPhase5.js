const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');
const { Faculty } = require('../models/Faculty');
const SessionGenerationService = require('../services/sessionService');

const testPhase5 = async () => {
  const mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();

  try {
    await mongoose.connect(uri);
    console.log('MongoDB Memory Server Connected for Phase 5 Test');

    // 1. Setup College Config
    await CollegeConfig.create({
      name: "Example College",
      workingDays: ["Monday", "Tuesday", "Wednesday"],
      collegeStartTime: "09:00",
      collegeEndTime: "12:00",
      periods: [
        { name: "P1", startTime: "09:00", endTime: "10:00", durationMinutes: 60, type: "TEACHING" },
        { name: "P2", startTime: "10:00", endTime: "11:00", durationMinutes: 60, type: "TEACHING" },
        { name: "P3", startTime: "11:00", endTime: "12:00", durationMinutes: 60, type: "TEACHING" }
      ]
    });
    console.log('College Config created (max 3 consecutive periods)');

    // 2. Setup Hierarchy & Faculty
    const dept = await Department.create({ name: 'CSE', code: 'CSE' });
    const sem = await Semester.create({ name: 'Sem 5', academicYearId: new mongoose.Types.ObjectId() });
    const div = await Division.create({ name: 'Div A', departmentId: dept._id, semesterId: sem._id });
    const batch = await Batch.create({ name: 'B1', divisionId: div._id });
    const faculty = await Faculty.create({ name: 'Prof X', employeeId: 'E1', departmentId: dept._id });

    // --- TEST 1: 4 theory hours, 1 period/session -> 4 sessions
    console.log('\\n--- Test 1: 4 Theory Hours (1 period/session) ---');
    const { sessions: s1 } = await SessionGenerationService.generateSessionsForSubject({
      name: 'DBMS Theory',
      code: 'CS101',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      type: 'THEORY',
      requiredPeriodsPerWeek: 4,
      periodsPerSession: 1,
      eligibleFacultyIds: [faculty._id]
    });
    console.log(`Generated ${s1.length} sessions (Expected: 4)`);
    if (s1.length !== 4) throw new Error("Test 1 Failed");

    // --- TEST 2: 4 hours, 2 periods/session -> 2 sessions
    console.log('\\n--- Test 2: 4 Lab Hours (2 periods/session) ---');
    const { sessions: s2 } = await SessionGenerationService.generateSessionsForSubject({
      name: 'DBMS Lab',
      code: 'CS101L',
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      batchId: batch._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 4,
      periodsPerSession: 2,
      eligibleFacultyIds: [faculty._id]
    });
    console.log(`Generated ${s2.length} sessions (Expected: 2)`);
    if (s2.length !== 2) throw new Error("Test 2 Failed");

    // --- TEST 3: Invalid duration (requires 4 consecutive, college only has 3)
    console.log('\\n--- Test 3: Invalid Duration (4 consecutive) ---');
    try {
      await SessionGenerationService.generateSessionsForSubject({
        name: 'Mega Workshop',
        code: 'W1',
        departmentId: dept._id,
        semesterId: sem._id,
        divisionId: div._id,
        type: 'SEMINAR',
        requiredPeriodsPerWeek: 4,
        periodsPerSession: 4,
        eligibleFacultyIds: [faculty._id]
      });
      throw new Error("Test 3 Failed: Should have thrown an error for impossible duration");
    } catch (e) {
      if (e.message.includes('Lab session duration is impossible')) {
        console.log(`Successfully caught impossible duration error: ${e.message}`);
      } else {
        throw e;
      }
    }

    // --- TEST 4: Missing faculty
    console.log('\\n--- Test 4: Missing Faculty ---');
    try {
      await SessionGenerationService.generateSessionsForSubject({
        name: 'Ghost Subject',
        code: 'G1',
        departmentId: dept._id,
        semesterId: sem._id,
        divisionId: div._id,
        type: 'THEORY',
        requiredPeriodsPerWeek: 2,
        periodsPerSession: 1,
        eligibleFacultyIds: [] // Empty!
      });
      throw new Error("Test 4 Failed: Should have thrown missing faculty error");
    } catch (e) {
      if (e.message.includes('no eligible faculty')) {
        console.log(`Successfully caught missing faculty error: ${e.message}`);
      } else {
        throw e;
      }
    }

    console.log('\\nPhase 5 automated tests completed successfully!');

    await mongoose.disconnect();
    await mongoServer.stop();
    process.exit(0);
  } catch (err) {
    console.error('Test Failed:', err);
    process.exit(1);
  }
};

testPhase5();
