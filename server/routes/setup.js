const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/authMiddleware');
const CollegeConfig = require('../models/CollegeConfig');
const { AcademicYear, Semester, Department, Division, Batch } = require('../models/AcademicHierarchy');
const ResourceType = require('../models/ResourceType');
const Equipment = require('../models/Equipment');
const Resource = require('../models/Resource');
const { Subject, TeachingSession } = require('../models/Subject');
const { Faculty, FacultyAvailability, FacultyLeave } = require('../models/Faculty');
const SemesterCalendar = require('../models/SemesterCalendar');

router.get('/status', protect, authorize('ADMIN'), async (_req, res, next) => {
  try {
    const [
      config,
      academicYears,
      semesters,
      departments,
      divisions,
      batches,
      resourceTypes,
      equipment,
      resources,
      subjects,
      sessions,
      faculty,
      availabilities,
      leaves,
      calendars,
    ] = await Promise.all([
      CollegeConfig.findOne({ isActive: true }).lean(),
      AcademicYear.find({ isActive: true }).lean(),
      Semester.find({ isActive: true }).lean(),
      Department.find({ isActive: true }).lean(),
      Division.find({ isActive: true }).lean(),
      Batch.find({ isActive: true }).lean(),
      ResourceType.find({}).lean(),
      Equipment.find({}).lean(),
      Resource.find({ isActive: true }).lean(),
      Subject.find({ isActive: true }).lean(),
      TeachingSession.find({}).lean(),
      Faculty.find({ isActive: true }).lean(),
      FacultyAvailability.find({}).lean(),
      FacultyLeave.find({ status: 'APPROVED' }).lean(),
      SemesterCalendar.find({ isActive: true }).lean(),
    ]);

    const teachingPeriods = (config?.periods || []).filter(
      (p) => p.enabled !== false && (p.type || 'TEACHING') === 'TEACHING'
    );
    const workingDays = config?.workingDays || [];
    const breaks = config?.breaks || [];

    const problems = [];

    // 1. College timings & breaks
    const configProblems = [];
    if (!config) {
      configProblems.push('No active college timing configuration found.');
    } else {
      if (workingDays.length === 0) configProblems.push('No working days configured.');
      if (teachingPeriods.length === 0) configProblems.push('No teaching periods configured.');
    }
    const configStatus = config && workingDays.length > 0 && teachingPeriods.length > 0 ? 'complete' : 'incomplete';
    configProblems.forEach((msg) =>
      problems.push({ itemKey: 'collegeConfig', severity: 'ERROR', message: msg, link: '/college-config' })
    );

    // 2. Academic structure
    const acadProblems = [];
    if (academicYears.length === 0) acadProblems.push('No academic years configured.');
    if (semesters.length === 0) acadProblems.push('No semesters configured.');
    if (departments.length === 0) acadProblems.push('No departments configured.');
    if (divisions.length === 0) acadProblems.push('No divisions configured.');

    const batchDivSet = new Set(batches.map((b) => String(b.divisionId)));
    const practicalDivIds = new Set(
      subjects.filter((s) => s.type === 'PRACTICAL').map((s) => String(s.divisionId))
    );
    const divNameById = new Map(divisions.map((d) => [String(d._id), d.name]));
    for (const divId of practicalDivIds) {
      if (!batchDivSet.has(divId)) {
        const msg = `Division ${divNameById.get(divId) || divId} has no batches but has practicals.`;
        acadProblems.push(msg);
      }
    }

    const acadHasError =
      academicYears.length === 0 || semesters.length === 0 || departments.length === 0 || divisions.length === 0;
    const acadStatus = acadHasError ? 'incomplete' : acadProblems.length > 0 ? 'warnings' : 'complete';
    acadProblems.forEach((msg) =>
      problems.push({
        itemKey: 'academicStructure',
        severity: acadHasError ? 'ERROR' : 'WARNING',
        message: msg,
        link: '/academic-hierarchy',
      })
    );

    // 3. Rooms & labs
    const labs = resources.filter((r) => r.resourceCategory === 'LAB');
    const rooms = resources.filter((r) => r.resourceCategory === 'ROOM');
    const roomProblems = [];
    if (resources.length === 0) {
      roomProblems.push('No rooms or labs configured.');
    } else if (practicalDivIds.size > 0 && labs.length === 0) {
      roomProblems.push('Practical subjects exist, but no LAB resources are configured.');
    }
    const roomStatus =
      resources.length === 0 ? 'incomplete' : roomProblems.length > 0 ? 'warnings' : 'complete';
    roomProblems.forEach((msg) =>
      problems.push({
        itemKey: 'roomsAndLabs',
        severity: resources.length === 0 ? 'ERROR' : 'WARNING',
        message: msg,
        link: '/resources',
      })
    );

    // 4. Subjects & sessions
    const subjectProblems = [];
    const sessionsBySubject = new Map();
    for (const sess of sessions) {
      const sid = String(sess.subjectId);
      sessionsBySubject.set(sid, (sessionsBySubject.get(sid) || 0) + 1);
    }

    let subjectMissingFaculty = false;
    for (const sub of subjects) {
      if (!sub.eligibleFacultyIds || sub.eligibleFacultyIds.length === 0) {
        subjectMissingFaculty = true;
        subjectProblems.push(`Subject ${sub.name} (${sub.code}) has no eligible faculty.`);
      }
      if ((sessionsBySubject.get(String(sub._id)) || 0) === 0) {
        subjectProblems.push(`Subject ${sub.name} (${sub.code}) has 0 generated teaching sessions.`);
      }
      if (sub.periodsPerSession > 0 && sub.requiredPeriodsPerWeek % sub.periodsPerSession !== 0) {
        subjectProblems.push(
          `Subject ${sub.name} (${sub.code}) weekly periods (${sub.requiredPeriodsPerWeek}) is not divisible by duration (${sub.periodsPerSession}).`
        );
      }
    }
    if (subjects.length === 0) {
      subjectProblems.push('No subjects configured.');
    }

    const subjectStatus =
      subjects.length === 0 || subjectMissingFaculty
        ? 'incomplete'
        : subjectProblems.length > 0
          ? 'warnings'
          : 'complete';
    subjectProblems.forEach((msg) =>
      problems.push({
        itemKey: 'subjects',
        severity: subjects.length === 0 || subjectMissingFaculty ? 'ERROR' : 'WARNING',
        message: msg,
        link: '/subjects',
      })
    );

    // 5. Faculty
    const facultyProblems = [];
    const assignedFacultyIds = new Set();
    for (const sub of subjects) {
      for (const fid of sub.eligibleFacultyIds || []) {
        assignedFacultyIds.add(String(fid));
      }
    }
    if (faculty.length === 0) {
      facultyProblems.push('No faculty members configured.');
    } else {
      for (const f of faculty) {
        if (!assignedFacultyIds.has(String(f._id))) {
          facultyProblems.push(`Faculty ${f.name} is not assigned to any subject.`);
        }
      }
    }
    const facultyStatus =
      faculty.length === 0 ? 'incomplete' : facultyProblems.length > 0 ? 'warnings' : 'complete';
    facultyProblems.forEach((msg) =>
      problems.push({
        itemKey: 'faculty',
        severity: faculty.length === 0 ? 'ERROR' : 'WARNING',
        message: msg,
        link: '/faculty',
      })
    );

    // 6. Faculty availability & leave
    const availProblems = [];
    const availByFaculty = new Map(availabilities.map((a) => [String(a.facultyId), a]));
    let facultyWithAvailability = 0;
    for (const f of faculty) {
      const av = availByFaculty.get(String(f._id));
      const totalSlots = (av?.schedule || []).reduce(
        (sum, dayItem) => sum + (dayItem.availablePeriods?.length || 0),
        0
      );
      if (totalSlots > 0) {
        facultyWithAvailability += 1;
      } else {
        availProblems.push(`Faculty ${f.name} has no weekly availability slots configured.`);
      }
    }
    const availStatus =
      faculty.length === 0
        ? 'incomplete'
        : availProblems.length > 0
          ? 'warnings'
          : 'complete';
    availProblems.forEach((msg) =>
      problems.push({
        itemKey: 'facultyAvailability',
        severity: faculty.length === 0 ? 'ERROR' : 'WARNING',
        message: msg,
        link: '/faculty/availability',
      })
    );

    // 7. Academic Calendar (required for Hours Planner)
    const calendarProblems = [];
    if (calendars.length === 0) {
      calendarProblems.push('No active semester calendar configured — add one to enable the Semester Hours Planner.');
    }
    const calendarStatus = calendars.length > 0 ? 'complete' : 'warnings';
    calendarProblems.forEach((msg) =>
      problems.push({
        itemKey: 'semesterCalendar',
        severity: 'WARNING',
        message: msg,
        link: '/academic-calendar',
      })
    );

    const items = [
      {
        key: 'collegeConfig',
        title: 'College Timings & Breaks',
        status: configStatus,
        counts: {
          workingDays: workingDays.length,
          teachingPeriods: teachingPeriods.length,
          breaks: breaks.length,
        },
        problems: configProblems,
        link: '/college-config',
      },
      {
        key: 'academicStructure',
        title: 'Departments, Years, Divisions & Batches',
        status: acadStatus,
        counts: {
          academicYears: academicYears.length,
          semesters: semesters.length,
          departments: departments.length,
          divisions: divisions.length,
          batches: batches.length,
        },
        problems: acadProblems,
        link: '/academic-hierarchy',
      },
      {
        key: 'roomsAndLabs',
        title: 'Rooms & Labs',
        status: roomStatus,
        counts: {
          total: resources.length,
          rooms: rooms.length,
          labs: labs.length,
          resourceTypes: resourceTypes.length,
          equipment: equipment.length,
        },
        problems: roomProblems,
        link: '/resources',
      },
      {
        key: 'subjects',
        title: 'Subjects & Teaching Sessions',
        status: subjectStatus,
        counts: {
          subjects: subjects.length,
          sessions: sessions.length,
        },
        problems: subjectProblems,
        link: '/subjects',
      },
      {
        key: 'faculty',
        title: 'Faculty Profiles & Workload',
        status: facultyStatus,
        counts: {
          faculty: faculty.length,
          assignedFaculty: assignedFacultyIds.size,
        },
        problems: facultyProblems,
        link: '/faculty',
      },
      {
        key: 'facultyAvailability',
        title: 'Faculty Availability & Leave',
        status: availStatus,
        counts: {
          facultyWithAvailability,
          totalFaculty: faculty.length,
          approvedLeaves: leaves.length,
        },
        problems: availProblems,
        link: '/faculty/availability',
      },
      {
        key: 'semesterCalendar',
        title: 'Academic Calendar',
        status: calendarStatus,
        counts: {
          calendars: calendars.length,
        },
        problems: calendarProblems,
        link: '/academic-calendar',
      },
    ];

    const scoreSum = items.reduce(
      (sum, item) => sum + (item.status === 'complete' ? 1 : item.status === 'warnings' ? 0.5 : 0),
      0
    );
    const overallProgress = Math.round((scoreSum / items.length) * 100);
    const isReady = items.every((item) => item.status !== 'incomplete');

    return res.json({
      overallProgress,
      isReady,
      counts: {
        workingDays: workingDays.length,
        teachingPeriods: teachingPeriods.length,
        breaks: breaks.length,
        academicYears: academicYears.length,
        semesters: semesters.length,
        departments: departments.length,
        divisions: divisions.length,
        batches: batches.length,
        resourceTypes: resourceTypes.length,
        equipment: equipment.length,
        resources: resources.length,
        rooms: rooms.length,
        labs: labs.length,
        subjects: subjects.length,
        sessions: sessions.length,
        faculty: faculty.length,
        facultyWithAvailability,
        facultyLeaves: leaves.length,
        calendars: calendars.length,
      },
      items,
      problems,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
