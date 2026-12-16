const mongoose = require('mongoose');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const Equipment = require('../models/Equipment');
const ResourceType = require('../models/ResourceType');
const Resource = require('../models/Resource');
const { Subject, TeachingSession } = require('../models/Subject');
const Constraint = require('../models/Constraint');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const Notification = require('../models/Notification');
const WizardSession = require('../models/WizardSession');
const ImpactReport = require('../models/ImpactReport');
const ExamConfig = require('../models/ExamConfig');
const ExamSession = require('../models/ExamSession');
const ExamTimetable = require('../models/ExamTimetable');
const SessionGenerationService = require('../services/sessionService');

/**
 * Seeds a complete, ready-to-schedule demo college end-to-end.
 * Users:
 *   - ADMIN:       admin@timetablegen.local   / Admin@12345
 *   - CSE HOD:     hod@timetablegen.local     / Hod@12345
 *   - ECE HOD:     ecehod@timetablegen.local  / Hod@12345
 *   - FACULTY:     faculty@timetablegen.local / Faculty@12345
 */
async function seedDemoData() {
  await Promise.all([
    User.deleteMany({}),
    RefreshToken.deleteMany({}),
    CollegeConfig.deleteMany({}),
    AcademicYear.deleteMany({}),
    Semester.deleteMany({}),
    Department.deleteMany({}),
    Division.deleteMany({}),
    Batch.deleteMany({}),
    Faculty.deleteMany({}),
    FacultyAvailability.deleteMany({}),
    FacultyLeave.deleteMany({}),
    Equipment.deleteMany({}),
    ResourceType.deleteMany({}),
    Resource.deleteMany({}),
    Subject.deleteMany({}),
    TeachingSession.deleteMany({}),
    Constraint.deleteMany({}),
    Timetable.deleteMany({}),
    TimetableAuditLog.deleteMany({}),
    Notification.deleteMany({}),
    WizardSession.deleteMany({}),
    ImpactReport.deleteMany({}),
    ExamConfig.deleteMany({}),
    ExamSession.deleteMany({}),
    ExamTimetable.deleteMany({}),
  ]);

  const workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const periods = [
    { id: 'P1', name: 'P1', startTime: '09:00', endTime: '10:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    { id: 'P2', name: 'P2', startTime: '10:00', endTime: '11:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    { id: 'P3', name: 'P3', startTime: '11:00', endTime: '12:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    { id: 'P4', name: 'P4', startTime: '13:00', endTime: '14:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    { id: 'P5', name: 'P5', startTime: '14:00', endTime: '15:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
    { id: 'P6', name: 'P6', startTime: '15:00', endTime: '16:00', durationMinutes: 60, type: 'TEACHING', enabled: true },
  ];
  const allPeriodIds = periods.map((p) => p.id);

  const config = await CollegeConfig.create({
    name: 'TimetableGen Demo Institute of Technology',
    workingDays,
    collegeStartTime: '09:00',
    collegeEndTime: '16:00',
    periods,
    breaks: [{ id: 'LUNCH', name: 'Lunch Break', startTime: '12:00', endTime: '13:00', type: 'LUNCH' }],
    isActive: true,
  });

  const year = await AcademicYear.create({
    name: '2026-27',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2027-05-31'),
  });
  const semester = await Semester.create({ name: 'Semester 5', academicYearId: year._id });
  const dept = await Department.create({ name: 'Computer Science & Engineering', code: 'CSE' });
  const eceDept = await Department.create({ name: 'Electronics & Communication Engineering', code: 'ECE' });

  const divA = await Division.create({ name: 'Division A', year: '3rd Year', departmentId: dept._id, semesterId: semester._id });
  const divB = await Division.create({ name: 'Division B', year: '3rd Year', departmentId: dept._id, semesterId: semester._id });
  const divC2nd = await Division.create({ name: 'Division C (2nd Year)', year: '2nd Year', departmentId: dept._id, semesterId: semester._id });
  const eceDiv = await Division.create({ name: 'ECE Div A', year: '3rd Year', departmentId: eceDept._id, semesterId: semester._id });

  const [batchA1, batchA2, batchB1, batchB2] = await Batch.create([
    { name: 'Batch A1', divisionId: divA._id },
    { name: 'Batch A2', divisionId: divA._id },
    { name: 'Batch B1', divisionId: divB._id },
    { name: 'Batch B2', divisionId: divB._id },
  ]);

  const [eqProj, eqPc] = await Equipment.create([
    { name: 'HD Projector', code: 'PROJ', description: 'Classroom overhead projector' },
    { name: 'Linux Workstation', code: 'PC_LINUX', description: 'Lab workstation with IDE & compilers' },
  ]);

  const [rtClass, rtLab] = await ResourceType.create([
    { name: 'Lecture Classroom', description: 'Standard 70-seat lecture hall' },
    { name: 'Computer Lab', description: '35-workstation practical laboratory' },
  ]);

  const resources = await Resource.create([
    { name: 'Room C-101', code: 'C101', resourceTypeId: rtClass._id, resourceCategory: 'ROOM', capacity: 75, examSeatingCapacity: 45, departmentId: dept._id, equipmentIds: [eqProj._id] },
    { name: 'Room C-102', code: 'C102', resourceTypeId: rtClass._id, resourceCategory: 'ROOM', capacity: 75, examSeatingCapacity: 45, departmentId: dept._id, equipmentIds: [eqProj._id] },
    { name: 'Room C-103', code: 'C103', resourceTypeId: rtClass._id, resourceCategory: 'ROOM', capacity: 75, examSeatingCapacity: 45, departmentId: dept._id, equipmentIds: [eqProj._id] },
    { name: 'Room E-201', code: 'E201', resourceTypeId: rtClass._id, resourceCategory: 'ROOM', capacity: 70, examSeatingCapacity: 40, departmentId: eceDept._id, equipmentIds: [eqProj._id] },
    { name: 'CS Lab 1', code: 'LAB1', resourceTypeId: rtLab._id, resourceCategory: 'LAB', capacity: 35, examSeatingCapacity: 30, workstations: 30, maxSimultaneousBatches: 1, departmentId: dept._id, equipmentIds: [eqPc._id] },
    { name: 'CS Lab 2', code: 'LAB2', resourceTypeId: rtLab._id, resourceCategory: 'LAB', capacity: 35, examSeatingCapacity: 30, workstations: 30, maxSimultaneousBatches: 1, departmentId: dept._id, equipmentIds: [eqPc._id] },
  ]);

  const facultySpecs = [
    { name: 'Dr. Ananya Sharma', employeeId: 'CSE01', designation: 'Professor' },
    { name: 'Prof. Rajesh Patil', employeeId: 'CSE02', designation: 'Associate Professor' },
    { name: 'Prof. Meera Iyer', employeeId: 'CSE03', designation: 'Assistant Professor' },
    { name: 'Prof. Vikram Desai', employeeId: 'CSE04', designation: 'Assistant Professor' },
    { name: 'Prof. Sneha Kulkarni', employeeId: 'CSE05', designation: 'Assistant Professor' },
    { name: 'Prof. Arjun Nair', employeeId: 'CSE06', designation: 'Assistant Professor' },
  ];

  const faculty = [];
  for (const spec of facultySpecs) {
    const fac = await Faculty.create({
      ...spec,
      departmentId: dept._id,
      maxHoursPerDay: 5,
      maxHoursPerWeek: 22,
      maxConsecutivePeriods: 3,
      requiresBreak: true,
      minBreaksPerDay: 1,
      minBreakDurationMinutes: 30,
    });
    await FacultyAvailability.create({
      facultyId: fac._id,
      schedule: workingDays.map((day) => ({ day, availablePeriods: allPeriodIds })),
    });
    faculty.push(fac);
  }

  // Seed Users
  const adminUser = await User.create({
    name: 'Demo Admin',
    email: process.env.SEED_ADMIN_EMAIL || 'admin@timetablegen.local',
    password: process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
    role: 'ADMIN',
  });
  const cseHodUser = await User.create({
    name: 'CSE HOD',
    email: 'hod@timetablegen.local',
    password: 'Hod@12345',
    role: 'HOD',
    department: dept.code,
  });
  const eceHodUser = await User.create({
    name: 'ECE HOD',
    email: 'ecehod@timetablegen.local',
    password: 'Hod@12345',
    role: 'HOD',
    department: eceDept.code,
  });
  const facultyUser = await User.create({
    name: faculty[0].name,
    email: 'faculty@timetablegen.local',
    password: 'Faculty@12345',
    role: 'FACULTY',
    department: dept.code,
    facultyId: faculty[0]._id,
  });

  // Create Subjects & Sessions for Division A and Division B
  const seedDivisionSubjects = async (division, batches, facOffset) => {
    const f = (idx) => faculty[(idx + facOffset) % faculty.length]._id;

    await SessionGenerationService.generateSessionsForSubject({
      name: 'Operating Systems',
      code: 'CS501',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 3,
      periodsPerSession: 1,
      requiredResourceTypeId: rtClass._id,
      minimumCapacity: 60,
      requiredEquipmentIds: [eqProj._id],
      eligibleFacultyIds: [f(0), f(1)],
    });

    await SessionGenerationService.generateSessionsForSubject({
      name: 'Database Management Systems',
      code: 'CS502',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 3,
      periodsPerSession: 1,
      requiredResourceTypeId: rtClass._id,
      minimumCapacity: 60,
      requiredEquipmentIds: [eqProj._id],
      eligibleFacultyIds: [f(1), f(2)],
    });

    await SessionGenerationService.generateSessionsForSubject({
      name: 'Computer Networks',
      code: 'CS503',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 3,
      periodsPerSession: 1,
      requiredResourceTypeId: rtClass._id,
      minimumCapacity: 60,
      eligibleFacultyIds: [f(2), f(3)],
    });

    await SessionGenerationService.generateSessionsForSubject({
      name: 'Machine Learning',
      code: 'CS504',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      type: 'THEORY',
      requiredPeriodsPerWeek: 3,
      periodsPerSession: 1,
      requiredResourceTypeId: rtClass._id,
      minimumCapacity: 60,
      eligibleFacultyIds: [f(3), f(4)],
    });

    // Parallel Batch Labs (2 batches per division)
    await SessionGenerationService.generateSessionsForSubject({
      name: 'DBMS Practical Lab',
      code: 'CS502L',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      batchId: batches[0]._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2,
      requiredResourceTypeId: rtLab._id,
      laboratoryMandatory: true,
      minimumCapacity: 25,
      minimumWorkstations: 20,
      requiredEquipmentIds: [eqPc._id],
      eligibleFacultyIds: [f(4), f(5)],
    });

    await SessionGenerationService.generateSessionsForSubject({
      name: 'OS Practical Lab',
      code: 'CS501L',
      departmentId: dept._id,
      semesterId: semester._id,
      divisionId: division._id,
      year: division.year || '3rd Year',
      batchId: batches[1]._id,
      type: 'PRACTICAL',
      requiredPeriodsPerWeek: 2,
      periodsPerSession: 2,
      requiredResourceTypeId: rtLab._id,
      laboratoryMandatory: true,
      minimumCapacity: 25,
      minimumWorkstations: 20,
      requiredEquipmentIds: [eqPc._id],
      eligibleFacultyIds: [f(5), f(0)],
    });
  };

  await seedDivisionSubjects(divA, [batchA1, batchA2], 0);
  await seedDivisionSubjects(divB, [batchB1, batchB2], 2);

  // Seed one 2nd-Year CSE subject & PUBLISHED timetable so Update Existing / Rollback workflows work immediately
  const cse2ndSub = await SessionGenerationService.generateSessionsForSubject({
    name: 'Discrete Mathematics',
    code: 'CS301',
    departmentId: dept._id,
    semesterId: semester._id,
    divisionId: divC2nd._id,
    year: '2nd Year',
    type: 'THEORY',
    requiredPeriodsPerWeek: 1,
    periodsPerSession: 1,
    requiredResourceTypeId: rtClass._id,
    minimumCapacity: 60,
    eligibleFacultyIds: [faculty[4]._id],
  });

  const publishedTimetable = await Timetable.create({
    status: 'PUBLISHED',
    version: 1,
    publishedAt: new Date(),
    publishedBy: adminUser._id,
    approvedAt: new Date(),
    approvedBy: cseHodUser._id,
    academicContext: {
      academicYearId: year._id,
      semesterId: semester._id,
      departmentId: dept._id,
      divisionIds: [divC2nd._id],
    },
    entries: [
      {
        sessionId: cse2ndSub.sessions[0]._id,
        subjectId: cse2ndSub.subject._id,
        facultyId: faculty[4]._id,
        resourceId: resources[2]._id,
        divisionId: divC2nd._id,
        day: 'Friday',
        startPeriodId: 'P6',
        periodIds: ['P6'],
        locked: false,
      },
    ],
    configurationSnapshot: { days: workingDays, periods, breaks: config.breaks },
    createdBy: adminUser._id,
  });

  // Seed one imported EXTERNAL_FIXED timetable for ECE so cross-department occupancy & impact flows work
  const eceSub = await SessionGenerationService.generateSessionsForSubject({
    name: 'Digital Signal Processing',
    code: 'EC501',
    departmentId: eceDept._id,
    semesterId: semester._id,
    divisionId: eceDiv._id,
    year: '3rd Year',
    type: 'THEORY',
    requiredPeriodsPerWeek: 1,
    periodsPerSession: 1,
    requiredResourceTypeId: rtClass._id,
    minimumCapacity: 60,
    eligibleFacultyIds: [faculty[5]._id],
  });

  const fixedTimetable = await Timetable.create({
    status: 'EXTERNAL_FIXED',
    isFixed: true,
    sourceLabel: 'Imported ECE Legacy Timetable',
    version: 1,
    academicContext: {
      academicYearId: year._id,
      semesterId: semester._id,
      departmentId: eceDept._id,
      divisionIds: [eceDiv._id],
    },
    entries: [
      {
        sessionId: eceSub.sessions[0]._id,
        subjectId: eceSub.subject._id,
        facultyId: faculty[5]._id,
        resourceId: resources[3]._id,
        divisionId: eceDiv._id,
        day: 'Monday',
        startPeriodId: 'P6',
        periodIds: ['P6'],
        locked: true,
      },
    ],
    configurationSnapshot: { days: workingDays, periods, breaks: config.breaks },
    createdBy: adminUser._id,
  });

  await Constraint.create([
    {
      code: 'MAX_CONSECUTIVE_LECTURES',
      name: 'College Max 3 Consecutive Lectures',
      type: 'HARD',
      scope: 'COLLEGE',
      parameters: { maximum: 3 },
      status: 'ACTIVE',
      enabled: true,
      createdBy: adminUser._id,
    },
    {
      code: 'FACULTY_PREFERRED_DAY',
      name: 'Dr. Sharma prefers Monday/Wednesday',
      type: 'SOFT',
      scope: 'FACULTY',
      target: { facultyId: faculty[0]._id, preferredDays: ['Monday', 'Wednesday'] },
      weight: 5,
      status: 'ACTIVE',
      enabled: true,
      createdBy: adminUser._id,
    },
  ]);

  return {
    config,
    year,
    semester,
    department: dept,
    eceDepartment: eceDept,
    divisions: [divA, divB],
    secondYearDivision: divC2nd,
    eceDivision: eceDiv,
    batches: [batchA1, batchA2, batchB1, batchB2],
    resources,
    faculty,
    adminUser,
    cseHodUser,
    eceHodUser,
    facultyUser,
    publishedTimetable,
    fixedTimetable,
  };
}

if (require.main === module) {
  (async () => {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable';
    await mongoose.connect(uri);
    const seeded = await seedDemoData();
    console.log('Demo seed complete!');
    console.log(`- Admin login: ${seeded.adminUser.email}`);
    console.log(`- Department: ${seeded.department.name} (${seeded.department.code})`);
    console.log(`- Semester: ${seeded.semester.name}`);
    console.log(`- Divisions: ${seeded.divisions.map((d) => d.name).join(', ')}`);
    await mongoose.disconnect();
    process.exit(0);
  })().catch(async (err) => {
    console.error('Demo seed failed:', err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = { seedDemoData };
