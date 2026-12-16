const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');

const seedPhase3 = async () => {
  const mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();

  try {
    await mongoose.connect(uri);
    console.log('MongoDB Memory Server Connected');

    // 1. College Config
    const config = await CollegeConfig.create({
      name: "Example Engineering College",
      workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      collegeStartTime: "08:30",
      collegeEndTime: "17:00",
      periods: [
        { name: "P1", startTime: "08:30", endTime: "09:20", durationMinutes: 50, type: "TEACHING" },
        { name: "P2", startTime: "09:20", endTime: "10:10", durationMinutes: 50, type: "TEACHING" },
        { name: "P3", startTime: "10:25", endTime: "11:15", durationMinutes: 50, type: "TEACHING" },
        { name: "P4", startTime: "11:15", endTime: "12:05", durationMinutes: 50, type: "TEACHING" },
        { name: "P5", startTime: "13:00", endTime: "13:50", durationMinutes: 50, type: "TEACHING" },
        { name: "P6", startTime: "13:50", endTime: "14:40", durationMinutes: 50, type: "TEACHING" }
      ],
      breaks: [
        { name: "Morning Break", startTime: "10:10", endTime: "10:25", type: "BREAK" },
        { name: "Lunch", startTime: "12:05", endTime: "13:00", type: "LUNCH" }
      ]
    });
    console.log(`Created CollegeConfig: ${config.name}`);
    console.log(`Working Days: ${config.workingDays.join(', ')}`);
    console.log(`Periods: ${config.periods.length}`);
    console.log(`Breaks: ${config.breaks.length}`);

    // 2. Academic Hierarchy
    const year = await AcademicYear.create({ name: '2026-27' });
    const sem = await Semester.create({ name: 'Semester 5', academicYearId: year._id });
    
    const deptCSE = await Department.create({ name: 'Computer Science and Engineering', code: 'CSE' });
    const deptAIML = await Department.create({ name: 'Artificial Intelligence and Machine Learning', code: 'AIML' });
    
    const divA = await Division.create({ name: 'Division A', departmentId: deptAIML._id, semesterId: sem._id });
    
    const batchA1 = await Batch.create({ name: 'Batch A1', divisionId: divA._id });
    const batchA2 = await Batch.create({ name: 'Batch A2', divisionId: divA._id });

    console.log(`Created Academic Hierarchy for ${deptAIML.code}, ${sem.name}, ${divA.name} with Batches ${batchA1.name} and ${batchA2.name}`);
    console.log(`Phase 3 backend validation completed successfully!`);
    
    await mongoose.disconnect();
    await mongoServer.stop();
    process.exit(0);
  } catch (err) {
    console.error('Error during seeding:', err);
    process.exit(1);
  }
};

seedPhase3();
