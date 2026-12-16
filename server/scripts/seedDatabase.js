const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { Faculty } = require('../models/Faculty');
const { Subject } = require('../models/Subject');
const Resource = require('../models/Resource');
const Timetable = require('../models/Timetable');
const Constraint = require('../models/Constraint');
const { Department } = require('../models/AcademicHierarchy');
const CollegeConfig = require('../models/CollegeConfig');
const ResourceType = require('../models/ResourceType');
const { Semester, Division, Batch, AcademicYear } = require('../models/AcademicHierarchy');
const { TeachingSession } = require('../models/Subject');

async function seedRealDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("No MONGODB_URI found in .env");
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB Atlas');

  console.log('Clearing old data...');
  await Promise.all([
    Faculty.deleteMany({}),
    Subject.deleteMany({}),
    Resource.deleteMany({}),
    Timetable.deleteMany({}),
    Constraint.deleteMany({}),
    Department.deleteMany({}),
    CollegeConfig.deleteMany({}),
    ResourceType.deleteMany({}),
    AcademicYear.deleteMany({}),
    Semester.deleteMany({}),
    Division.deleteMany({}),
    Batch.deleteMany({}),
    TeachingSession.deleteMany({})
  ]);

  console.log('Seeding CollegeConfig...');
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

  const dept = await Department.create({ name: `Computer Science`, code: `CS` });
  
  const ay = await AcademicYear.create({
    departmentId: dept._id,
    name: '2026-2027',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2027-05-31')
  });

  const sem = await Semester.create({
    departmentId: dept._id,
    academicYearId: ay._id,
    name: `Semester 1`,
    term: `Odd`
  });
  
  const div = await Division.create({
    departmentId: dept._id,
    semesterId: sem._id,
    name: `Division A`
  });

  console.log('Seeding Faculty...');
  const faculty = [];
  for (let i = 1; i <= 5; i++) {
    faculty.push(await Faculty.create({
      departmentId: dept._id,
      name: `Prof. Test ${i}`,
      code: `F${i}`,
      employeeId: `EMP_${i}`,
      email: `f${i}@test.com`,
      maxPeriodsPerWeek: 15,
      maxConsecutivePeriods: 2,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    }));
  }

  const rtClass = await ResourceType.create({ departmentId: dept._id, name: 'Classroom', code: 'CLASS', category: 'CLASSROOM' });
  const rtLab = await ResourceType.create({ departmentId: dept._id, name: 'Laboratory', code: 'LAB', category: 'LABORATORY' });

  for (let i = 1; i <= 3; i++) {
    await Resource.create({
      departmentId: dept._id,
      name: `Room ${i}`,
      code: `R${i}`,
      resourceCategory: i === 3 ? 'LAB' : 'ROOM',
      resourceTypeId: i === 3 ? rtLab._id : rtClass._id,
      capacity: 60
    });
  }

  console.log('Seeding Subjects & Sessions...');
  for (let i = 1; i <= 4; i++) {
    const isLab = i === 4;
    const sub = await Subject.create({
      departmentId: dept._id,
      semesterId: sem._id,
      divisionId: div._id,
      name: isLab ? `Lab Course ${i}` : `Theory Course ${i}`,
      code: `SUB${i}`,
      type: isLab ? 'PRACTICAL' : 'THEORY',
      requiredPeriodsPerWeek: isLab ? 2 : 3,
      periodsPerSession: isLab ? 2 : 1,
      laboratoryMandatory: isLab,
      minimumCapacity: isLab ? 30 : 60
    });
    
    const sessionsToCreate = isLab ? 1 : 3;
    for (let s=0; s < sessionsToCreate; s++) {
      await TeachingSession.create({
        subjectId: sub._id,
        facultyId: faculty[i-1]._id,
        divisionId: div._id,
        type: isLab ? 'PRACTICAL' : 'THEORY',
        durationPeriods: isLab ? 2 : 1,
        sessionIndex: s + 1,
        consecutive: isLab
      });
    }
  }

  console.log('Seed complete! You can now use the app with test data.');
  process.exit(0);
}

seedRealDatabase().catch(e => {
  console.error(e);
  process.exit(1);
});
