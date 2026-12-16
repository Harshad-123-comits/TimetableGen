import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Calendar,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Play,
  Square,
  Lock,
  Unlock,
  Download,
  Send,
  ThumbsUp,
  ThumbsDown,
  Rocket,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import WizardShell from '../components/wizard/WizardShell';
import ContextSelector from '../components/wizard/ContextSelector';
import { examApi } from '../services/examApi';
import { schedulerApi } from '../services/schedulerApi';
import { useAuth } from '../context/AuthContext';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const STEPS = [
  {
    key: 'context',
    title: 'Context',
    validate: (ctx) => {
      if (!ctx?.academicYearId) return 'Please select an Academic Year.';
      if (!ctx?.semesterId) return 'Please select a Semester.';
      if (!ctx?.departmentId) return 'Please select a Department.';
      if (!Array.isArray(ctx?.years) || ctx.years.length === 0) {
        return 'Please select at least one Year.';
      }
      return true;
    },
  },
  {
    key: 'setup',
    title: 'Exam Setup',
    validate: (_ctx, stepData) => {
      if (!stepData?.configId) return 'Save Exam Setup before proceeding.';
      return true;
    },
  },
  { key: 'rules', title: 'Rules via AI' },
  {
    key: 'precheck',
    title: 'Pre-check',
    validate: (_ctx, stepData) => {
      if (stepData?.precheckResult && !stepData.precheckResult.canGenerate) {
        return 'Resolve blocking exam setup errors before generating.';
      }
      return true;
    },
  },
  {
    key: 'generate',
    title: 'Generate',
    validate: (_ctx, stepData) => {
      if (!stepData?.examTimetableId) return 'Generate an exam timetable before reviewing.';
      return true;
    },
  },
  { key: 'review', title: 'Review & Publish' },
];

const ExamSetupStep = ({ context, stepData, setStepData, next }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [rooms, setRooms] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [startDate, setStartDate] = useState('2026-05-01');
  const [endDate, setEndDate] = useState('2026-05-15');
  const [excludedDatesText, setExcludedDatesText] = useState('');
  const [minGapDays, setMinGapDays] = useState(1);
  const [maxDuties, setMaxDuties] = useState(4);
  const [slots, setSlots] = useState([
    { id: 'MORN', name: 'Morning', startTime: '09:30', endTime: '12:30' },
    { id: 'AFT', name: 'Afternoon', startTime: '14:00', endTime: '17:00' },
  ]);
  const [selectedRoomIds, setSelectedRoomIds] = useState([]);
  const [selectedInvigilatorIds, setSelectedInvigilatorIds] = useState([]);
  const [examRows, setExamRows] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await examApi.getSetupSummary({
        academicYearId: context.academicYearId,
        semesterId: context.semesterId,
        departmentId: context.departmentId,
        years: context.years || [],
      });
      setRooms(data.rooms || []);
      setFaculty(data.faculty || []);

      const cfg = data.config;
      if (cfg) {
        if (cfg.startDate) setStartDate(cfg.startDate);
        if (cfg.endDate) setEndDate(cfg.endDate);
        if (Array.isArray(cfg.excludedDates)) setExcludedDatesText(cfg.excludedDates.join(', '));
        if (cfg.minGapDaysBetweenExams !== undefined) setMinGapDays(cfg.minGapDaysBetweenExams);
        if (cfg.maxDutiesPerFaculty !== undefined) setMaxDuties(cfg.maxDutiesPerFaculty);
        if (cfg.slots?.length > 0) setSlots(cfg.slots);
        if (cfg.roomIds?.length > 0) setSelectedRoomIds(cfg.roomIds.map(String));
        if (cfg.invigilatorPoolIds?.length > 0) setSelectedInvigilatorIds(cfg.invigilatorPoolIds.map(String));
      } else {
        setSelectedRoomIds((data.rooms || []).map((r) => String(r._id)));
        setSelectedInvigilatorIds((data.faculty || []).map((f) => String(f._id)));
      }

      const existingMap = new Map((data.sessions || []).map((s) => [String(s.subjectId?._id || s.subjectId), s]));
      const rows = (data.subjects || []).map((sub) => {
        const ex = existingMap.get(String(sub._id));
        return {
          subjectId: String(sub._id),
          subjectName: sub.name,
          subjectCode: sub.code,
          year: ex?.year || sub.year || (context.years || [])[0] || 'General',
          groupKey: ex?.groupKey || 'ALL',
          studentCount: ex?.studentCount || 60,
          invigilatorsPerRoom: ex?.invigilatorsPerRoom || 1,
          teachingFacultyIds: sub.eligibleFacultyIds || [],
          included: data.sessions?.length > 0 ? Boolean(ex) : true,
        };
      });
      setExamRows(rows);
    } catch (err) {
      setError(err?.message || 'Failed to load exam setup data');
    } finally {
      setLoading(false);
    }
  }, [context.academicYearId, context.semesterId, context.departmentId, context.years]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleSelection = (id, list, setList) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSave = async () => {
    const activeExams = examRows.filter((r) => r.included);
    if (activeExams.length === 0) {
      toast.error('Select at least one subject to examine');
      return;
    }
    setSaving(true);
    try {
      const excludedDates = excludedDatesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await examApi.saveConfig({
        configId: stepData?.configId,
        academicYearId: context.academicYearId,
        semesterId: context.semesterId,
        departmentId: context.departmentId,
        years: context.years || [],
        startDate,
        endDate,
        excludedDates,
        slots,
        roomIds: selectedRoomIds,
        invigilatorPoolIds: selectedInvigilatorIds,
        maxDutiesPerFaculty: Number(maxDuties),
        minGapDaysBetweenExams: Number(minGapDays),
        exams: activeExams,
      });
      setStepData((prev) => ({
        ...prev,
        configId: saved.config._id,
        rules: saved.config.rules || prev?.rules || [],
        precheckResult: null,
      }));
      toast.success('Exam configuration saved');
      await next();
    } catch (err) {
      toast.error(err?.message || 'Failed to save exam setup');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading subjects, rooms, and invigilators..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <label className="block">
          <span className="text-xs font-medium text-slate-300">Exam Start Date</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-300">Exam End Date</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-300">Min Gap Days (Same Group)</span>
          <input
            type="number"
            min={0}
            value={minGapDays}
            onChange={(e) => setMinGapDays(Number(e.target.value))}
            className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-300">Max Duties / Faculty</span>
          <input
            type="number"
            min={1}
            value={maxDuties}
            onChange={(e) => setMaxDuties(Number(e.target.value))}
            className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-xs font-medium text-slate-300">Excluded Dates (comma-separated YYYY-MM-DD)</span>
        <input
          type="text"
          value={excludedDatesText}
          onChange={(e) => setExcludedDatesText(e.target.value)}
          placeholder="2026-05-05, 2026-05-10"
          className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
        />
      </label>

      {/* Daily Slots */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white">Daily Exam Slots</span>
          <button
            type="button"
            onClick={() =>
              setSlots((s) => [
                ...s,
                { id: `SLOT${s.length + 1}`, name: `Slot ${s.length + 1}`, startTime: '17:30', endTime: '19:30' },
              ])
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Slot
          </button>
        </div>
        <div className="space-y-2">
          {slots.map((sl, idx) => (
            <div key={sl.id + idx} className="grid grid-cols-12 gap-2 items-center">
              <input
                value={sl.name}
                onChange={(e) =>
                  setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                }
                aria-label={`Slot ${idx + 1} name`}
                className="col-span-5 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="time"
                value={sl.startTime}
                onChange={(e) =>
                  setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, startTime: e.target.value } : x)))
                }
                aria-label={`Slot ${idx + 1} start`}
                className="col-span-3 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
              />
              <input
                type="time"
                value={sl.endTime}
                onChange={(e) =>
                  setSlots((prev) => prev.map((x, i) => (i === idx ? { ...x, endTime: e.target.value } : x)))
                }
                aria-label={`Slot ${idx + 1} end`}
                className="col-span-3 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                aria-label={`Remove slot ${sl.name}`}
                onClick={() => setSlots((prev) => prev.filter((_, i) => i !== idx))}
                className="col-span-1 text-red-400 hover:text-red-300 flex justify-center"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Rooms & Invigilators */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="text-sm font-semibold text-white">Exam Rooms & Seating Capacity</div>
          <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
            {rooms.map((r) => {
              const active = selectedRoomIds.includes(String(r._id));
              return (
                <button
                  key={r._id}
                  type="button"
                  onClick={() => toggleSelection(String(r._id), selectedRoomIds, setSelectedRoomIds)}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                    active
                      ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {r.name} ({r.seatingCapacity} seats)
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="text-sm font-semibold text-white">Invigilator Pool</div>
          <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
            {faculty.map((f) => {
              const active = selectedInvigilatorIds.includes(String(f._id));
              return (
                <button
                  key={f._id}
                  type="button"
                  onClick={() => toggleSelection(String(f._id), selectedInvigilatorIds, setSelectedInvigilatorIds)}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                    active
                      ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {f.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Subjects / Exam Sessions */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="text-sm font-semibold text-white">Subjects & Student Counts</div>
        {examRows.length === 0 ? (
          <EmptyState title="No subjects found" description="Add subjects for this department & semester in Master Data." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left text-slate-300">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2">Include</th>
                  <th className="py-2 pr-2">Subject</th>
                  <th className="py-2 pr-2">Year</th>
                  <th className="py-2 pr-2">Group</th>
                  <th className="py-2 pr-2">Students</th>
                </tr>
              </thead>
              <tbody>
                {examRows.map((row, idx) => (
                  <tr key={row.subjectId} className="border-b border-slate-800/50">
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        checked={row.included}
                        onChange={(e) =>
                          setExamRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, included: e.target.checked } : x))
                          )
                        }
                      />
                    </td>
                    <td className="py-2 pr-2 font-medium text-white">
                      {row.subjectCode ? `${row.subjectCode} · ` : ''}
                      {row.subjectName}
                    </td>
                    <td className="py-2 pr-2">{row.year}</td>
                    <td className="py-2 pr-2">
                      <input
                        value={row.groupKey}
                        onChange={(e) =>
                          setExamRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, groupKey: e.target.value } : x))
                          )
                        }
                        className="w-24 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="number"
                        min={1}
                        value={row.studentCount}
                        onChange={(e) =>
                          setExamRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, studentCount: Number(e.target.value) } : x))
                          )
                        }
                        className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <Calendar className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'Saving Setup...' : 'Save Exam Setup & Continue'}</span>
        </button>
      </div>
    </div>
  );
};

const ExamRulesStep = ({ stepData, setStepData }) => {
  const [prompt, setPrompt] = useState('');
  const [parsing, setParsing] = useState(false);
  const [proposal, setProposal] = useState(null);
  const [saving, setSaving] = useState(false);
  const rules = stepData?.rules || [];

  const handlePreview = async (e) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setParsing(true);
    try {
      const res = await examApi.parseRule(prompt);
      setProposal(res.rule);
    } catch (err) {
      toast.error(err?.message || 'Failed to parse exam rule');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmRule = async () => {
    if (!proposal || !stepData?.configId) return;
    setSaving(true);
    try {
      const cfg = await examApi.getConfig(stepData.configId);
      const nextRules = [...rules, proposal];
      await examApi.saveConfig({ ...cfg, configId: cfg._id, rules: nextRules });
      setStepData((prev) => ({ ...prev, rules: nextRules }));
      setProposal(null);
      setPrompt('');
      toast.success('Exam rule added');
    } catch (err) {
      toast.error(err?.message || 'Failed to save rule');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-semibold text-white">AI Exam Rules (Preview Before Saving)</h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Describe constraints like "at least 2 gap days between exams", "avoid 2026-05-05", or "prefer morning".
        </p>
      </div>

      <form onSubmit={handlePreview} className="flex gap-2">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. At least 1 gap day between exams, avoid 2026-05-05..."
          className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white"
        />
        <button
          type="submit"
          disabled={parsing || !prompt.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>{parsing ? 'Parsing...' : 'Preview Rule'}</span>
        </button>
      </form>

      {proposal && (
        <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-500/40 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-white">{proposal.code}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                proposal.supportedBySolver
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {proposal.supportedBySolver ? `Supported (${proposal.type})` : 'Unsupported'}
            </span>
          </div>
          <p className="text-xs text-slate-300">{proposal.humanSummary}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirmRule}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              Confirm & Add Rule
            </button>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="px-4 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Active Exam Rules ({rules.length})
        </div>
        {rules.length === 0 ? (
          <div className="text-xs text-slate-500">No extra AI rules added yet (you can proceed directly).</div>
        ) : (
          <ul className="space-y-2">
            {rules.map((r, i) => (
              <li
                key={i}
                className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-200 flex items-center justify-between"
              >
                <span>
                  <strong>[{r.type}]</strong> {r.humanSummary || r.code}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

const ExamPrecheckStep = ({ stepData, setStepData, goToStep }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const result = stepData?.precheckResult || null;

  const runCheck = useCallback(async () => {
    if (!stepData?.configId) return;
    setLoading(true);
    setError('');
    try {
      const res = await examApi.precheck(stepData.configId);
      setStepData((prev) => ({ ...prev, precheckResult: res }));
    } catch (err) {
      setError(err?.message || 'Failed to run exam pre-check');
    } finally {
      setLoading(false);
    }
  }, [stepData?.configId, setStepData]);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  if (loading) return <LoadingState label="Validating exam dates, seating capacity, and invigilators..." />;
  if (error) return <ErrorState message={error} onRetry={runCheck} />;
  if (!result) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {result.canGenerate ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-400" aria-hidden="true" />
          )}
          <div>
            <h3 className="text-lg font-semibold text-white">
              {result.canGenerate ? 'Exam Pre-check Passed' : 'Blocking Setup Errors Found'}
            </h3>
            <p className="text-xs text-slate-400">
              {result.summary?.examCount || 0} exam(s) across {result.summary?.examDateCount || 0} date(s) &middot;{' '}
              {result.summary?.totalSeatingCapacity || 0} total seats
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={runCheck}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Re-run Pre-check</span>
        </button>
      </div>

      {result.errors?.length > 0 && (
        <ul className="space-y-2">
          {result.errors.map((err, idx) => (
            <li
              key={idx}
              className="p-3 rounded-xl bg-red-950/50 border border-red-700/60 text-sm text-red-200 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <strong>[{err.code}]</strong> {err.message}
                {err.suggestedFix && <div className="text-xs text-red-300/80 mt-0.5">{err.suggestedFix}</div>}
              </div>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="px-3 py-1 rounded-lg bg-red-900/60 hover:bg-red-800 text-white text-xs font-semibold"
              >
                Fix in Setup
              </button>
            </li>
          ))}
        </ul>
      )}

      {result.warnings?.length > 0 && (
        <ul className="space-y-2">
          {result.warnings.map((w, idx) => (
            <li
              key={idx}
              className="p-3 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      )}

      {result.canGenerate && (
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-sm text-emerald-200">
          All hard prerequisites satisfied. Click Next to generate the exam schedule.
        </div>
      )}
    </div>
  );
};

const ExamGenerateStep = ({ stepData, setStepData, next, goToStep }) => {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [diagnostics, setDiagnostics] = useState([]);
  const [error, setError] = useState('');
  const pollRef = useRef(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const pollJob = useCallback(
    (jobId) => {
      setRunning(true);
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const job = await schedulerApi.getJob(jobId);
          setProgress(job.progress || 25);
          if (job.status === 'COMPLETED' && job.result?.timetableId) {
            clearInterval(pollRef.current);
            setRunning(false);
            setStepData((prev) => ({
              ...prev,
              examTimetableId: job.result.timetableId,
              jobId: '',
            }));
            toast.success('Exam timetable generated!');
            await next();
          } else if (job.status === 'FAILED' || job.status === 'CANCELLED') {
            clearInterval(pollRef.current);
            setRunning(false);
            setDiagnostics(job.diagnostics || []);
            setError(job.error || 'Exam schedule generation did not succeed');
          }
        } catch (err) {
          clearInterval(pollRef.current);
          setRunning(false);
          setError(err?.message || 'Lost connection while polling exam solver');
        }
      }, 600);
    },
    [next, setStepData]
  );

  const handleGenerate = async () => {
    setError('');
    setDiagnostics([]);
    setRunning(true);
    setProgress(10);
    try {
      const job = await examApi.startJob({
        configId: stepData.configId,
        baseTimetableId: stepData.examTimetableId,
      });
      setStepData((prev) => ({ ...prev, jobId: job.jobId }));
      pollJob(job.jobId);
    } catch (err) {
      setRunning(false);
      setDiagnostics(err?.diagnostics || []);
      setError(err?.message || 'Failed to start exam solver');
    }
  };

  const handleCancel = async () => {
    if (stepData?.jobId) {
      await schedulerApi.cancelJob(stepData.jobId).catch(() => {});
    }
    if (pollRef.current) clearInterval(pollRef.current);
    setRunning(false);
    toast.success('Exam generation cancelled');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-white">Generate Exam Timetable (CP-SAT)</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Schedules exams with clash-free student groups, seating capacity room-splitting, invigilator duty caps & gap days.
          </p>
        </div>

        <div className="flex gap-2">
          {!running ? (
            <button
              type="button"
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>{stepData?.examTimetableId ? 'Re-generate Exam Timetable' : 'Start Exam Generation'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
            >
              <Square className="w-4 h-4" aria-hidden="true" />
              <span>Cancel Job</span>
            </button>
          )}
        </div>
      </div>

      {running && (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Solving exam schedule...</span>
            <span>{progress}%</span>
          </div>
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500 transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-950/50 border border-red-700/60 space-y-3">
          <div className="text-sm font-semibold text-red-200">{error}</div>
          {diagnostics.map((d, idx) => (
            <div key={idx} className="text-xs text-red-300">
              <strong>[{d.code}]</strong> {d.message}{' '}
              {d.suggestedRelaxation && <em>Suggested: {d.suggestedRelaxation}</em>}
            </div>
          ))}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
            >
              Adjust Exam Setup
            </button>
            <button
              type="button"
              onClick={() => goToStep(3)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
            >
              Relax Rules
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const ExamReviewStep = ({ stepData }) => {
  const { role } = useAuth();
  const [timetable, setTimetable] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState('date');
  const [rejectReason, setRejectReason] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const load = useCallback(async () => {
    if (!stepData?.examTimetableId) return;
    setLoading(true);
    setError('');
    try {
      const tt = await examApi.getTimetable(stepData.examTimetableId);
      setTimetable(tt);
    } catch (err) {
      setError(err?.message || 'Failed to load exam timetable');
    } finally {
      setLoading(false);
    }
  }, [stepData?.examTimetableId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggleLock = async (entry) => {
    try {
      const updated = await examApi.toggleLock(timetable._id, entry.examSessionId, !entry.locked);
      setTimetable(updated);
      toast.success(entry.locked ? 'Exam unlocked' : 'Exam locked');
    } catch (err) {
      toast.error(err?.message || 'Failed to toggle lock');
    }
  };

  const runLifecycle = async (fn, label) => {
    setBusyAction(true);
    try {
      const updated = await fn();
      setTimetable(updated);
      toast.success(label);
    } catch (err) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) return <LoadingState label="Loading exam timetable..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!timetable) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">
            Exam Schedule Review (v{timetable.version} &middot; {timetable.status})
          </h3>
          {timetable.rejectionReason && (
            <p className="text-xs text-red-300 mt-0.5">Rejection Reason: {timetable.rejectionReason}</p>
          )}
        </div>

        {/* View tabs */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'date', label: 'By Date' },
            { id: 'year', label: 'By Year' },
            { id: 'room', label: 'By Room' },
            { id: 'invigilator', label: 'Duty Chart' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                view === tab.id
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-900 text-slate-300 border-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grid / Table */}
      <div className="overflow-x-auto bg-slate-950/60 border border-slate-800 rounded-xl p-4">
        <table className="w-full text-xs text-left text-slate-300">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-2 pr-3">Date</th>
              <th className="py-2 pr-3">Slot</th>
              <th className="py-2 pr-3">Year</th>
              <th className="py-2 pr-3">Subject</th>
              <th className="py-2 pr-3">Rooms (Seats)</th>
              <th className="py-2 pr-3">Invigilators</th>
              <th className="py-2">Lock</th>
            </tr>
          </thead>
          <tbody>
            {(timetable.entries || []).map((e) => (
              <tr key={e.examSessionId} className="border-b border-slate-800/50">
                <td className="py-2 pr-3 font-medium text-white">{e.date}</td>
                <td className="py-2 pr-3">
                  {e.slotName || e.slotId} ({e.startTime}-{e.endTime})
                </td>
                <td className="py-2 pr-3">{e.year}</td>
                <td className="py-2 pr-3 font-semibold text-indigo-200">
                  {e.subjectCode ? `${e.subjectCode} · ` : ''}
                  {e.subjectName}
                </td>
                <td className="py-2 pr-3">
                  {(e.roomAllocations || [])
                    .map((ra) => `${ra.roomName || ra.resourceId} (${ra.allocatedStudents})`)
                    .join(', ')}
                </td>
                <td className="py-2 pr-3">
                  {(e.roomAllocations || [])
                    .flatMap((ra) => (ra.invigilatorIds || []).map((inv) => inv?.name || inv))
                    .join(', ') || 'None'}
                </td>
                <td className="py-2">
                  <button
                    type="button"
                    disabled={timetable.status === 'PUBLISHED'}
                    onClick={() => handleToggleLock(e)}
                    aria-label={e.locked ? `Unlock ${e.subjectCode || e.subjectName}` : `Lock ${e.subjectCode || e.subjectName}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                      e.locked
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {e.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    <span>{e.locked ? 'Locked' : 'Lock'}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Lifecycle Controls */}
      <div className="flex flex-wrap items-center gap-3">
        {(timetable.status === 'DRAFT' || timetable.status === 'REJECTED') && (
          <button
            type="button"
            disabled={busyAction}
            onClick={() =>
              runLifecycle(() => examApi.requestApproval(timetable._id, timetable.version), 'Submitted for HOD approval')
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Request Approval</span>
          </button>
        )}

        {timetable.status === 'APPROVAL_REQUESTED' && (role === 'HOD' || role === 'ADMIN') && (
          <>
            <button
              type="button"
              disabled={busyAction}
              onClick={() =>
                runLifecycle(() => examApi.approveTimetable(timetable._id, timetable.version), 'Exam timetable approved')
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Approve</span>
            </button>
            <div className="flex items-center gap-2">
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Rejection reason..."
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                disabled={busyAction || !rejectReason.trim()}
                onClick={() =>
                  runLifecycle(
                    () => examApi.rejectTimetable(timetable._id, rejectReason, timetable.version),
                    'Exam timetable rejected'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reject</span>
              </button>
            </div>
          </>
        )}

        {timetable.status === 'APPROVED' && role === 'ADMIN' && (
          <button
            type="button"
            disabled={busyAction}
            onClick={() =>
              runLifecycle(() => examApi.publishTimetable(timetable._id, timetable.version), 'Exam timetable published!')
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
          >
            <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Publish Exam Timetable</span>
          </button>
        )}
      </div>

      {/* Exports */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Exports ({view.toUpperCase()} View &middot; PDF & CSV)
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => examApi.downloadPdf(timetable._id, view)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export PDF ({view})</span>
          </button>
          <button
            type="button"
            onClick={() => examApi.downloadCsv(timetable._id, view)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV ({view})</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const ExamWizard = () => {
  return (
    <WizardShell
      type="EXAM"
      title="Generate Exam Timetable"
      subtitle="Configure exam dates, slots, room seating, invigilators, and schedule exams clash-free."
      steps={STEPS}
      initialContext={{
        academicYearId: '',
        semesterId: '',
        departmentId: '',
        years: [],
      }}
      renderStep={({ step, context, setContext, stepData, setStepData, next, goToStep }) => {
        if (step.key === 'context') {
          return (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Select Exam Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Select the academic year, semester, department, and study years included in this exam schedule.
                </p>
              </div>
              <ContextSelector value={context} onChange={setContext} yearMode="multi" showDivisions={false} />
            </div>
          );
        }

        if (step.key === 'setup') {
          return (
            <ExamSetupStep
              context={context}
              stepData={stepData}
              setStepData={setStepData}
              next={next}
            />
          );
        }

        if (step.key === 'rules') {
          return <ExamRulesStep stepData={stepData} setStepData={setStepData} />;
        }

        if (step.key === 'precheck') {
          return <ExamPrecheckStep stepData={stepData} setStepData={setStepData} goToStep={goToStep} />;
        }

        if (step.key === 'generate') {
          return (
            <ExamGenerateStep
              stepData={stepData}
              setStepData={setStepData}
              next={next}
              goToStep={goToStep}
            />
          );
        }

        if (step.key === 'review') {
          return <ExamReviewStep stepData={stepData} />;
        }

        return null;
      }}
    />
  );
};

export default ExamWizard;
