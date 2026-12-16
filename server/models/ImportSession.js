const mongoose = require('mongoose');

const ResolvedEntitySchema = new mongoose.Schema({
  type: { type: String, enum: ['SUBJECT', 'FACULTY', 'RESOURCE', 'DAY', 'PERIOD', 'SESSION'], required: true },
  rawText: { type: String, required: true },
  status: { type: String, enum: ['RESOLVED', 'AMBIGUOUS', 'UNRESOLVED'], required: true },
  resolvedId: { type: mongoose.Schema.Types.ObjectId, refPath: 'typeModel' },
  typeModel: { type: String, enum: ['Subject', 'Faculty', 'Resource', 'TeachingSession', null] },
  matches: [{
    id: { type: mongoose.Schema.Types.ObjectId },
    name: { type: String },
    department: { type: String }
  }],
  // For periods and days, we don't always use ObjectIds. Days are Strings, Periods are Strings (Period ID)
  resolvedValue: { type: mongoose.Schema.Types.Mixed } 
}, { _id: false });

const ParsedEntrySchema = new mongoose.Schema({
  day: { type: String },
  startPeriodReference: { text: String },
  subjectReference: { text: String },
  facultyReference: { text: String },
  roomReference: { text: String },
  divisionReference: { text: String }
}, { _id: false });

const ImportSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  academicContext: {
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear' },
    semesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Semester' },
    departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    divisionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Division' }]
  },
  sourceFileName: { type: String },
  sourceType: { type: String }, // 'IMAGE' or 'PDF'
  status: { 
    type: String, 
    enum: ['OCR_PROCESSING', 'PARSING', 'REVIEW_REQUIRED', 'READY_TO_IMPORT', 'IMPORTED', 'FAILED'],
    default: 'OCR_PROCESSING'
  },
  ocrResult: { type: mongoose.Schema.Types.Mixed },
  geminiProposal: {
    days: [String],
    periods: [mongoose.Schema.Types.Mixed],
    entries: [ParsedEntrySchema]
  },
  entities: [ResolvedEntitySchema],
  warnings: [{ type: String }],
  createdTimetableId: { type: mongoose.Schema.Types.ObjectId, ref: 'Timetable' }
}, { timestamps: true });

module.exports = mongoose.model('ImportSession', ImportSessionSchema);
