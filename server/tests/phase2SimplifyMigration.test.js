const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { seedDemoData } = require('../scripts/seedDemo');
const { migrateSimplify } = require('../scripts/migrateSimplify');
const User = require('../models/User');
const Timetable = require('../models/Timetable');
const TimetableAuditLog = require('../models/TimetableAuditLog');
const ImpactReport = require('../models/ImpactReport');
const WizardSession = require('../models/WizardSession');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('Phase 2 Simplify Migration (idempotency on seeded legacy DB copy)', () => {
  it('converts legacy HOD users, pending/rejected timetables, impact reports, and EXAM wizard sessions idempotently', async () => {
    const seeded = await seedDemoData();

    const db = mongoose.connection.db;

    // Insert legacy HOD users via raw collection to bypass current ['ADMIN', 'FACULTY'] schema enum
    const hodId1 = new mongoose.Types.ObjectId();
    const hodId2 = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      {
        _id: hodId1,
        name: 'Legacy CSE HOD',
        email: 'legacy.csehod@test.edu',
        password: 'hashedpassword123',
        role: 'HOD',
        department: 'CSE',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: hodId2,
        name: 'Legacy ECE HOD',
        email: 'legacy.ecehod@test.edu',
        password: 'hashedpassword123',
        role: 'HOD',
        department: 'ECE',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    // Insert legacy APPROVAL_REQUESTED, APPROVED, and REJECTED timetables via raw collection
    const ttAppReqId = new mongoose.Types.ObjectId();
    const ttApprovedId = new mongoose.Types.ObjectId();
    const ttRejectedId = new mongoose.Types.ObjectId();
    const baseContext = {
      academicYearId: seeded.year._id,
      semesterId: seeded.semester._id,
      departmentId: seeded.department._id,
      divisionIds: [seeded.divisions[0]._id],
    };

    await db.collection('timetables').insertMany([
      {
        _id: ttAppReqId,
        status: 'APPROVAL_REQUESTED',
        version: 1,
        academicContext: baseContext,
        entries: [],
      },
      {
        _id: ttApprovedId,
        status: 'APPROVED',
        version: 2,
        academicContext: baseContext,
        entries: [],
      },
      {
        _id: ttRejectedId,
        status: 'REJECTED',
        version: 1,
        rejectionReason: 'Lab conflict on Wednesday afternoon',
        rejectedBy: hodId1,
        academicContext: baseContext,
        entries: [],
      },
    ]);

    // Insert legacy PENDING_HOD_APPROVALS ImpactReport & EXAM WizardSession
    const impId = new mongoose.Types.ObjectId();
    await db.collection('impactreports').insertOne({
      _id: impId,
      sourceTimetableId: ttAppReqId,
      status: 'PENDING_HOD_APPROVALS',
      reason: 'Legacy cross-dept conflict',
      affectedTimetables: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await db.collection('wizardsessions').insertOne({
      _id: new mongoose.Types.ObjectId(),
      userId: seeded.adminUser._id,
      type: 'EXAM',
      currentStep: 2,
      context: {},
      stepData: {},
      status: 'IN_PROGRESS',
    });

    // Dry-run reports all planned changes & HOD list without writing to DB
    const dryReport = await migrateSimplify({ dryRun: true });
    expect(dryReport.dryRun).toBe(true);
    expect(dryReport.hodUsersToPromote).toEqual([
      { email: 'legacy.csehod@test.edu', name: 'Legacy CSE HOD', department: 'CSE' },
      { email: 'legacy.ecehod@test.edu', name: 'Legacy ECE HOD', department: 'ECE' },
    ]);
    expect(dryReport.timetableChanges).toHaveLength(3);
    expect(dryReport.impactReportsToUpdate).toBe(1);
    expect(dryReport.examWizardSessionsToDelete).toBe(1);
    // DB must remain unmodified after dry-run
    expect((await User.findById(hodId1).lean()).role).toBe('HOD');
    expect((await Timetable.findById(ttAppReqId).lean()).status).toBe('APPROVAL_REQUESTED');

    // Run 1st migration pass
    const first = await migrateSimplify();
    expect(first).toEqual({
      hodUsersConverted: 2,
      timetablesConverted: 3,
      rejectionAuditLogsPreserved: 1,
      impactReportsUpdated: 1,
      examWizardSessionsDeleted: 1,
    });

    // Verify converted states & untouched baseline seeded records
    const convertedHod1 = await User.findById(hodId1).lean();
    expect(convertedHod1.role).toBe('ADMIN');
    expect((await User.findById(hodId2).lean()).role).toBe('ADMIN');

    expect((await Timetable.findById(ttAppReqId).lean()).status).toBe('DRAFT');
    expect((await Timetable.findById(ttApprovedId).lean()).status).toBe('DRAFT');
    expect((await Timetable.findById(ttRejectedId).lean()).status).toBe('DRAFT');
    expect((await Timetable.findById(seeded.publishedTimetable._id).lean()).status).toBe('PUBLISHED');
    expect((await Timetable.findById(seeded.fixedTimetable._id).lean()).status).toBe('EXTERNAL_FIXED');

    const preservedLogs = await TimetableAuditLog.find({ timetableId: ttRejectedId, action: 'REJECTED' }).lean();
    expect(preservedLogs).toHaveLength(1);
    expect(preservedLogs[0].details.reason).toBe('Lab conflict on Wednesday afternoon');

    expect((await ImpactReport.findById(impId).lean()).status).toBe('READY_TO_APPLY');
    expect(await WizardSession.countDocuments({ type: 'EXAM' })).toBe(0);

    // Run 2nd migration pass -> must be completely idempotent (all zero counts)
    const second = await migrateSimplify();
    expect(second).toEqual({
      hodUsersConverted: 0,
      timetablesConverted: 0,
      rejectionAuditLogsPreserved: 0,
      impactReportsUpdated: 0,
      examWizardSessionsDeleted: 0,
    });
    expect(await TimetableAuditLog.find({ timetableId: ttRejectedId, action: 'REJECTED' })).toHaveLength(1);
  });
});
