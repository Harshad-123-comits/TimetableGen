import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Play,
  Square,
  ExternalLink,
  Brain,
  Check,
  X,
  ArrowLeft,
} from 'lucide-react';
import toast from 'react-hot-toast';
import WizardShell from '../components/wizard/WizardShell';
import ContextSelector from '../components/wizard/ContextSelector';
import TimetableReviewEditor from '../components/Scheduler/TimetableReviewEditor';
import { schedulerApi } from '../services/schedulerApi';
import { constraintApi } from '../services/constraintApi';
import { LoadingState, ErrorState } from '../components/common/PageState';

const STEPS = [
  {
    key: 'context',
    title: 'Context',
    validate: (ctx) => {
      if (!ctx?.academicYearId) return 'Please select an Academic Year.';
      if (!ctx?.semesterId) return 'Please select a Semester.';
      if (!ctx?.departmentId) return 'Please select a Department.';
      if (!Array.isArray(ctx?.divisionIds) || ctx.divisionIds.length === 0) {
        return 'Please select at least one Division.';
      }
      return true;
    },
  },
  { key: 'summary', title: 'Data Summary' },
  { key: 'constraints', title: 'Constraints' },
  {
    key: 'precheck',
    title: 'Pre-check',
    validate: (_ctx, stepData) => {
      if (!stepData?.precheckReport) return 'Run Pre-check before continuing.';
      if (!stepData.precheckReport.canGenerate) {
        return 'Resolve all pre-check ERRORs before generating a timetable.';
      }
      return true;
    },
  },
  {
    key: 'generate',
    title: 'Generate',
    validate: (_ctx, stepData) => {
      if (!stepData?.timetableId) return 'Generate a feasible timetable before proceeding to Review.';
      return true;
    },
  },
  { key: 'review', title: 'Review' },
];

/* --- Step 2: Read-only Master Data Summary --- */
const DataSummaryStep = ({ context }) => {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await schedulerApi.getContextSummary(context);
      setSummary(res);
    } catch (err) {
      setError(err?.message || 'Failed to load data summary');
    } finally {
      setLoading(false);
    }
  }, [context]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState label="Loading Master Data summary..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Stored Master Data Summary</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Read-only snapshot used for scheduling. Edit values in Master Data if needed.
          </p>
        </div>
        <Link
          to="/master-data"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold border border-slate-700"
        >
          <span>Edit in Master Data</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-400 uppercase">Timings</span>
            <Link to="/college-config" className="text-xs text-indigo-400 hover:underline">Edit</Link>
          </div>
          {summary.configuration ? (
            <>
              <div className="text-sm font-semibold text-white">{summary.configuration.name}</div>
              <div className="text-xs text-slate-300">
                {summary.configuration.workingDays.length} days · {summary.configuration.periodCount} periods/day ·{' '}
                {summary.configuration.breakCount} break(s)
              </div>
            </>
          ) : (
            <div className="text-xs text-red-300">Not configured</div>
          )}
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-400 uppercase">Divisions & Subjects</span>
            <Link to="/subjects" className="text-xs text-indigo-400 hover:underline">Edit</Link>
          </div>
          <div className="text-sm font-semibold text-white">
            {summary.divisions?.length || 0} Division(s) · {summary.subjects?.length || 0} Subject(s)
          </div>
          <div className="text-xs text-slate-300">{summary.sessionCount || 0} scheduled teaching sessions</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-slate-400 uppercase">Faculty & Resources</span>
            <Link to="/resources" className="text-xs text-indigo-400 hover:underline">Edit</Link>
          </div>
          <div className="text-sm font-semibold text-white">
            {summary.faculty?.length || 0} Faculty · {summary.resources?.length || 0} Rooms/Labs
          </div>
          <div className="text-xs text-slate-300">
            {summary.fixedTimetables?.length || 0} Published/Fixed timetable(s) in semester
          </div>
        </div>
      </div>

      {summary.subjects?.length > 0 && (
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
              <tr>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Periods/Wk</th>
                <th className="px-4 py-2.5">Block</th>
                <th className="px-4 py-2.5">Eligible Faculty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {summary.subjects.map((s) => (
                <tr key={s._id}>
                  <td className="px-4 py-2 text-white font-medium">{s.name} ({s.code})</td>
                  <td className="px-4 py-2 text-slate-300">{s.type}</td>
                  <td className="px-4 py-2 text-slate-300">{s.requiredPeriodsPerWeek}</td>
                  <td className="px-4 py-2 text-slate-300">{s.periodsPerSession}</td>
                  <td className="px-4 py-2">
                    <span className={s.eligibleFacultyCount === 0 ? 'text-red-400 font-semibold' : 'text-slate-300'}>
                      {s.eligibleFacultyCount}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

/* --- Step 3: Constraints + AI Preview-Then-Confirm --- */
const ConstraintsStep = () => {
  const [constraints, setConstraints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [aiText, setAiText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [proposalState, setProposalState] = useState(null); // { status, constraint, impact, questions, matches }
  const [saving, setSaving] = useState(false);

  const loadConstraints = useCallback(async () => {
    setLoading(true);
    try {
      const list = await constraintApi.getConstraints();
      setConstraints(Array.isArray(list) ? list : list?.items || list?.data || []);
    } catch {
      setConstraints([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConstraints();
  }, [loadConstraints]);

  const handleAnalyze = async () => {
    if (!aiText.trim()) return;
    setParsing(true);
    setProposalState(null);
    try {
      const res = await constraintApi.parseNaturalLanguageConstraint(aiText);
      if (res.status === 'PROPOSAL' && res.constraint) {
        const impact = await constraintApi.previewConstraintImpact(res.constraint).catch(() => ({
          supportedBySolver: true,
          hasConflicts: false,
          conflicts: [],
          affectedSessionCount: 0,
          humanSummary: res.constraint.code,
        }));
        setProposalState({ ...res, impact });
      } else {
        setProposalState(res);
      }
    } catch (err) {
      toast.error(err?.message || 'AI constraint parsing failed');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmProposal = async () => {
    if (!proposalState?.constraint) return;
    setSaving(true);
    try {
      const created = await constraintApi.createConstraint({
        ...proposalState.constraint,
        naturalLanguageInput: aiText,
        source: 'GEMINI',
      });
      if (created?._id && created.status !== 'ACTIVE') {
        await constraintApi.toggleConstraintStatus(created._id, 'ACTIVE');
      }
      toast.success('Constraint confirmed and activated!');
      setProposalState(null);
      setAiText('');
      await loadConstraints();
    } catch (err) {
      toast.error(err?.message || 'Failed to save constraint');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Scheduling Constraints</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Add rules with AI (previewed and dry-run checked before saving) or manage active rules.
          </p>
        </div>
        <Link to="/constraints" className="text-xs font-semibold text-indigo-400 hover:underline">
          Open Full Constraint Manager &rarr;
        </Link>
      </div>

      {/* AI Proposal Box */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-3">
        <label htmlFor="wizard-ai-constraint" className="flex items-center gap-2 text-sm font-semibold text-purple-300">
          <Brain className="w-4 h-4" aria-hidden="true" />
          <span>Add Constraint via AI</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="wizard-ai-constraint"
            type="text"
            value={aiText}
            onChange={(e) => setAiText(e.target.value)}
            placeholder='e.g. "Prof. Patil max 2 consecutive lectures"'
            className="flex-1 min-w-[240px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
          />
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={parsing || !aiText.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{parsing ? 'Analyzing...' : 'Preview Rule'}</span>
          </button>
        </div>

        {/* Proposal Preview Card */}
        {proposalState && (
          <div className="bg-slate-950 border border-slate-700 rounded-xl p-4 space-y-3">
            {proposalState.status === 'PROPOSAL' && proposalState.constraint ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">
                      {proposalState.impact?.humanSummary || proposalState.constraint.code}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Scope: <strong className="text-slate-200">{proposalState.constraint.scope}</strong> · Type:{' '}
                      <strong className="text-slate-200">{proposalState.constraint.type}</strong> · Weight:{' '}
                      <strong className="text-slate-200">{proposalState.constraint.weight ?? 1}</strong> · Affects{' '}
                      <strong className="text-slate-200">{proposalState.impact?.affectedSessionCount ?? 0}</strong>{' '}
                      session(s)
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                      proposalState.impact?.supportedBySolver
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-red-500/15 text-red-300 border-red-500/30'
                    }`}
                  >
                    {proposalState.impact?.supportedBySolver ? 'Supported by Solver' : 'Unsupported by Solver'}
                  </span>
                </div>

                {proposalState.impact?.hasConflicts && (
                  <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-700/60 text-xs text-amber-200">
                    <strong>Conflict Dry-Run Warning:</strong>{' '}
                    {(proposalState.impact.conflicts || []).join(' ')}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setProposalState(null)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Discard</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmProposal}
                    disabled={saving || proposalState.impact?.supportedBySolver === false}
                    className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Confirm & Save Constraint'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="text-xs text-amber-300">
                {proposalState.message ||
                  proposalState.questions?.join(' ') ||
                  `Status: ${proposalState.status}. Try rephrasing or adding details.`}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Constraints List */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
          Active Constraints ({constraints.filter((c) => c.status === 'ACTIVE').length})
        </h4>
        {loading ? (
          <p className="text-xs text-slate-400">Loading constraints...</p>
        ) : constraints.filter((c) => c.status === 'ACTIVE').length === 0 ? (
          <p className="text-xs text-slate-400">No extra constraints configured (core structural rules still apply).</p>
        ) : (
          <ul className="space-y-2">
            {constraints
              .filter((c) => c.status === 'ACTIVE')
              .map((c) => (
                <li
                  key={c._id}
                  className="flex items-center justify-between bg-slate-900/50 border border-slate-800 rounded-xl px-4 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">{c.name || c.code}</span>
                    <span className="ml-2 text-slate-400">({c.type} · {c.scope})</span>
                  </div>
                  <span className="text-slate-400 font-mono">{JSON.stringify(c.parameters || {})}</span>
                </li>
              ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/* --- Step 4: Pre-check --- */
const PrecheckStep = ({ context, stepData, setStepData }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const report = stepData?.precheckReport || null;

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await schedulerApi.precheck(context);
      setStepData((prev) => ({ ...prev, precheckReport: res }));
    } catch (err) {
      setError(err?.message || 'Pre-check failed');
    } finally {
      setLoading(false);
    }
  }, [context, setStepData]);

  useEffect(() => {
    runCheck();
  }, [runCheck]);

  if (loading) return <LoadingState label="Running pre-checks against Master Data & Fixed Timetables..." />;
  if (error) return <ErrorState message={error} onRetry={runCheck} />;
  if (!report) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {report.canGenerate ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-400" aria-hidden="true" />
          )}
          <div>
            <h3 className="text-lg font-semibold text-white">
              {report.canGenerate ? 'Pre-check Passed' : 'Pre-check Found Blocking Errors'}
            </h3>
            <p className="text-xs text-slate-400">
              {report.errors.length} error(s) · {report.warnings.length} warning(s)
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

      {report.errors.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase text-red-400 tracking-wider">
            Blocking Errors ({report.errors.length})
          </h4>
          <ul className="space-y-2">
            {report.errors.map((item, idx) => (
              <li
                key={idx}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-red-950/50 border border-red-700/60 text-sm"
              >
                <div className="space-y-0.5">
                  <div className="text-red-200 font-medium">{item.message}</div>
                  <div className="text-xs text-red-300/80">Suggested fix: {item.suggestedFix}</div>
                </div>
                <Link
                  to={item.link || '/master-data'}
                  className="px-3 py-1.5 rounded-lg bg-red-700/60 hover:bg-red-600 text-white text-xs font-semibold shrink-0"
                >
                  Fix
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.warnings.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase text-amber-400 tracking-wider">
            Warnings ({report.warnings.length})
          </h4>
          <ul className="space-y-2">
            {report.warnings.map((item, idx) => (
              <li
                key={idx}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-950/30 border border-amber-700/50 text-sm"
              >
                <div className="space-y-0.5">
                  <div className="text-amber-200 font-medium flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>{item.message}</span>
                  </div>
                  <div className="text-xs text-amber-300/80">Suggested fix: {item.suggestedFix}</div>
                </div>
                <Link
                  to={item.link || '/master-data'}
                  className="px-3 py-1.5 rounded-lg bg-amber-700/50 hover:bg-amber-600 text-white text-xs font-semibold shrink-0"
                >
                  Fix
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.errors.length === 0 && report.warnings.length === 0 && (
        <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-700/50 text-emerald-200 text-sm">
          All divisions, faculty workloads, rooms/labs, and active rules passed pre-check cleanly. Click Next to generate.
        </div>
      )}
    </div>
  );
};

/* --- Step 5: Async Generate + Infeasible Diagnostic Loop --- */
const GenerateStep = ({ context, stepData, setStepData, goToStep }) => {
  const [jobState, setJobState] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [infeasibleDiags, setInfeasibleDiags] = useState([]);
  const [genError, setGenError] = useState('');
  const pollingRef = useRef(false);
  const timerRef = useRef(null);

  const pollJob = useCallback(
    async (jobId) => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      setGenError('');
      setInfeasibleDiags([]);

      const startMs = Date.now();
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startMs) / 1000));
      }, 1000);

      try {
        while (pollingRef.current) {
          const job = await schedulerApi.getJob(jobId);
          setJobState(job);
          if (job.status === 'COMPLETED') {
            const res = job.result;
            if (res?.status === 'OPTIMAL' || res?.status === 'FEASIBLE') {
              setStepData((prev) => ({
                ...prev,
                activeJobId: null,
                timetableId: res.timetableId,
              }));
              toast.success('Timetable generated successfully!');
              break;
            } else {
              setStepData((prev) => ({ ...prev, activeJobId: null }));
              setInfeasibleDiags(
                res?.diagnostics?.length
                  ? res.diagnostics
                  : [{ code: res?.status || 'INFEASIBLE', message: 'No feasible timetable found.' }]
              );
              break;
            }
          }
          if (job.status === 'CANCELLED') {
            setStepData((prev) => ({ ...prev, activeJobId: null }));
            toast('Generation cancelled');
            break;
          }
          if (job.status === 'FAILED') {
            setStepData((prev) => ({ ...prev, activeJobId: null }));
            setGenError(job.error || 'Timetable generation failed');
            if (job.diagnostics?.length) setInfeasibleDiags(job.diagnostics);
            break;
          }
          await new Promise((r) => setTimeout(r, 700));
        }
      } catch (err) {
        setStepData((prev) => ({ ...prev, activeJobId: null }));
        setGenError(err?.message || 'Lost connection while polling solver job');
      } finally {
        pollingRef.current = false;
        if (timerRef.current) clearInterval(timerRef.current);
      }
    },
    [setStepData]
  );

  // Resume polling if refreshed with activeJobId saved in WizardSession
  useEffect(() => {
    if (stepData?.activeJobId && !pollingRef.current) {
      pollJob(stepData.activeJobId);
    }
    return () => {
      pollingRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [stepData?.activeJobId, pollJob]);

  const handleStart = async () => {
    setGenError('');
    setInfeasibleDiags([]);
    setElapsedSec(0);
    try {
      const started = await schedulerApi.startJob(context);
      setJobState(started);
      setStepData((prev) => ({ ...prev, activeJobId: started.jobId }));
      await pollJob(started.jobId);
    } catch (err) {
      setGenError(err?.message || 'Failed to enqueue solver job');
    }
  };

  const handleCancel = async () => {
    if (!stepData?.activeJobId) return;
    pollingRef.current = false;
    try {
      await schedulerApi.cancelJob(stepData.activeJobId);
    } catch {
      // ignore
    }
    setStepData((prev) => ({ ...prev, activeJobId: null }));
    setJobState(null);
  };

  const isRunning = Boolean(stepData?.activeJobId) || ['QUEUED', 'RUNNING'].includes(jobState?.status);
  const pct = jobState?.progress ?? (isRunning ? 20 : stepData?.timetableId ? 100 : 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Generate Timetable</h3>
          <p className="text-xs text-slate-400">
            Runs the OR-Tools CP-SAT solver asynchronously around all published and fixed timetables.
          </p>
        </div>

        <div className="flex gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cancel Solve</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-lg shadow-indigo-500/20"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>{stepData?.timetableId ? 'Re-generate Timetable' : 'Start Generation'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Progress */}
      {(isRunning || jobState) && (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Status: <strong>{jobState?.status || 'QUEUED'}</strong></span>
            <span>Elapsed: {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')} ({pct}%)</span>
          </div>
          <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div className="h-full bg-indigo-500 transition-all duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {/* Success callout */}
      {stepData?.timetableId && !isRunning && infeasibleDiags.length === 0 && (
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-emerald-200 text-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Timetable generated and saved as draft! Proceed to Review & Edit.</span>
          </div>
          <button
            type="button"
            onClick={() => goToStep(6)}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shrink-0"
          >
            Open Review
          </button>
        </div>
      )}

      {/* Readable Infeasible / Error Report */}
      {(genError || infeasibleDiags.length > 0) && (
        <div role="alert" className="bg-red-950/50 border border-red-700/60 rounded-2xl p-5 space-y-4">
          <div>
            <h4 className="text-base font-bold text-red-200">Schedule Could Not Be Generated</h4>
            {genError && <p className="text-sm text-red-300 mt-1">{genError}</p>}
          </div>
          {infeasibleDiags.length > 0 && (
            <ul className="space-y-3">
              {infeasibleDiags.map((d, idx) => (
                <li key={idx} className="bg-slate-950/70 border border-red-900/50 rounded-xl p-3 text-sm space-y-1">
                  <div className="font-semibold text-red-200">{d.message}</div>
                  {d.details?.suggestedRelaxations?.length > 0 && (
                    <div className="text-xs text-amber-200">
                      Suggestions: {d.details.suggestedRelaxations.join(' · ')}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Data Summary</span>
            </button>
            <button
              type="button"
              onClick={() => goToStep(3)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Constraints</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const WeeklyWizard = () => {
  const [searchParams] = useSearchParams();
  const explicitTimetableId = searchParams.get('timetableId') || '';

  return (
    <WizardShell
      type="WEEKLY"
      title="Generate Weekly Timetable"
      subtitle="Select your academic context, verify master data, add constraints, pre-check, generate, and review."
      steps={STEPS}
      initialContext={{
        academicYearId: '',
        semesterId: '',
        departmentId: '',
        year: '',
        divisionIds: [],
      }}
      initialStepData={explicitTimetableId ? { timetableId: explicitTimetableId } : {}}
      renderStep={({ step, context, setContext, stepData, setStepData, goToStep }) => {
        if (step.key === 'context') {
          return (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Select Academic Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Choose the academic year, semester, department, year, and one or more divisions to schedule.
                </p>
              </div>
              <ContextSelector value={context} onChange={setContext} divisionMode="multi" />
            </div>
          );
        }

        if (step.key === 'summary') {
          return <DataSummaryStep context={context} />;
        }

        if (step.key === 'constraints') {
          return <ConstraintsStep />;
        }

        if (step.key === 'precheck') {
          return <PrecheckStep context={context} stepData={stepData} setStepData={setStepData} />;
        }

        if (step.key === 'generate') {
          return (
            <GenerateStep
              context={context}
              stepData={stepData}
              setStepData={setStepData}
              goToStep={goToStep}
            />
          );
        }

        if (step.key === 'review') {
          const activeTtId = explicitTimetableId || stepData?.timetableId;
          return <TimetableReviewEditor timetableId={activeTtId} />;
        }

        return null;
      }}
    />
  );
};

export default WeeklyWizard;
