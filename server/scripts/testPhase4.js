const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const { Department } = require('../models/AcademicHierarchy');

const testPhase4 = async () => {
  const mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();

  try {
    await mongoose.connect(uri);
    console.log('MongoDB Memory Server Connected for Phase 4 Test');

    const dept = await Department.create({ name: 'Computer Science', code: 'CSE' });

    // 1. Create Faculty
    const profPatil = await Faculty.create({
      name: 'Prof. Patil',
      employeeId: 'EMP001',
      departmentId: dept._id,
      designation: 'Associate Professor',
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      maxConsecutivePeriods: 2,
      requiresBreak: true,
      minBreakDurationMinutes: 30,
      preferredTeachingPeriods: ['P1', 'P2', 'P3'],
      mandatoryBreakPeriods: ['Lunch']
    });
    console.log(`Created Faculty: ${profPatil.name} (${profPatil.employeeId})`);

    // 2. Create Availability Grid
    const avail = await FacultyAvailability.create({
      facultyId: profPatil._id,
      schedule: [
        { day: 'Monday', availablePeriods: ['P1', 'P2', 'P3', 'P5', 'P6'] },
        { day: 'Tuesday', availablePeriods: ['P1', 'P2', 'P5', 'P6'] },
        { day: 'Wednesday', availablePeriods: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'] }
      ]
    });
    console.log(`Created Availability Grid for ${profPatil.name}`);
    console.log(`Monday available periods: ${avail.schedule.find(s => s.day === 'Monday').availablePeriods.join(', ')}`);

    // 3. Create Leave
    const fullDayLeave = await FacultyLeave.create({
      facultyId: profPatil._id,
      date: new Date('2026-08-18'),
      type: 'FULL_DAY',
      reason: 'Sick Leave'
    });
    
    const partialLeave = await FacultyLeave.create({
      facultyId: profPatil._id,
      date: new Date('2026-08-19'),
      type: 'PARTIAL',
      fromPeriod: 'P3',
      toPeriod: 'P5',
      reason: 'Meeting'
    });

    console.log(`Created Leaves: Full Day on 18th, Partial (P3-P5) on 19th.`);
    console.log(`Phase 4 backend validation completed successfully!`);
    
    await mongoose.disconnect();
    await mongoServer.stop();
    process.exit(0);
  } catch (err) {
    console.error('Error during testing:', err);
    process.exit(1);
  }
};

testPhase4();
