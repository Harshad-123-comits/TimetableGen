import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Copy, CheckCircle2, AlertCircle, UploadCloud, RefreshCw, GitBranch } from 'lucide-react';
import toast from 'react-hot-toast';
import WizardShell from '../components/wizard/WizardShell';
import ContextSelector from '../components/wizard/ContextSelector';
import TimetableReviewEditor from '../components/Scheduler/TimetableReviewEditor';
import { schedulerApi } from '../services/schedulerApi';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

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
  {
    key: 'load',
    title: 'Load Published',
    validate: (_ctx, stepData) => {
      if (!stepData?.draftTimetableId) {
        return 'Create or select a Draft v+1 from a published timetable before proceeding.';
      }
      return true;
    },
  },
  { key: 'edit', title: 'Edit Draft' },
  {
    key: 'validate',
    title: 'Validate',
    validate: (_ctx, stepData) => {
      if (!stepData?.validationResult?.isValid) {
        return 'Validate the draft timetable with zero errors before publishing.';
      }
      return true;
    },
  },
  { key: 'submit', title: 'Publish' },
];

const LoadPublishedStep = ({ context, stepData, setStepData, next }) => {
  const [published, setPublished] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creatingId, setCreatingId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await schedulerApi.getTimetables({
        status: 'PUBLISHED',
        department: context.departmentId,
        semester: context.semesterId,
        limit: 20,
      });
      const list = Array.isArray(res) ? res : res?.items || [];
      setPublished(list);
    } catch (err) {
      setError(err?.message || 'Failed to load published timetables');
    } finally {
      setLoading(false);
    }
  }, [context.departmentId, context.semesterId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateDraft = async (tt) => {
    setCreatingId(tt._id);
    try {
      const draft = await schedulerApi.createDraft(tt._id);
      setStepData((prev) => ({
        ...prev,
        sourceTimetableId: tt._id,
        draftTimetableId: draft._id,
        draftVersion: draft.version,
        validationResult: null,
        submitted: false,
      }));
      toast.success(`Created Draft v${draft.version} (published v${tt.version} stays read-only)`);
      await next();
    } catch (err) {
      toast.error(err?.message || 'Failed to create draft');
    } finally {
      setCreatingId('');
    }
  };

  if (loading) return <LoadingState label="Loading published timetables..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-white">Select Published Timetable to Update</h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Published timetables are read-only. Creating a draft clones it to v+1 so you can safely edit and validate.
        </p>
      </div>

      {stepData?.draftTimetableId && (
        <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/40 flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-indigo-200">
            Active Draft v{stepData.draftVersion || '?'} is ready to edit.
          </span>
          <button
            type="button"
            onClick={next}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            Resume Editing Draft
          </button>
        </div>
      )}

      {published.length === 0 ? (
        <EmptyState
          title="No Published Timetables Found"
          description="There is no published timetable for this department and semester yet."
          action={
            <Link to="/timetables/weekly/new" className="text-indigo-400 hover:underline text-sm font-medium">
              Generate a Weekly Timetable first
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {published.map((tt) => (
            <div
              key={tt._id}
              className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <div className="text-sm font-semibold text-white">
                  {tt.academicContext?.departmentId?.name || 'Department'} —{' '}
                  {tt.academicContext?.semesterId?.name || 'Semester'} (Published v{tt.version ?? 1})
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Divisions: {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'} ·{' '}
                  {(tt.entries || []).length} session(s)
                </div>
              </div>
              <button
                type="button"
                disabled={creatingId === tt._id}
                onClick={() => handleCreateDraft(tt)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{creatingId === tt._id ? 'Creating Draft...' : `Create Draft v${(tt.version ?? 1) + 1} & Edit`}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const ValidateStep = ({ stepData, setStepData }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const validation = stepData?.validationResult || null;

  const runValidation = useCallback(async () => {
    if (!stepData?.draftTimetableId) return;
    setLoading(true);
    setError('');
    try {
      const res = await schedulerApi.validateTimetable(stepData.draftTimetableId);
      setStepData((prev) => ({
        ...prev,
        validationResult: res,
        ...(res.timetable?.version ? { draftVersion: res.timetable.version } : {}),
      }));
    } catch (err) {
      setError(err?.message || 'Validation failed');
    } finally {
      setLoading(false);
    }
  }, [stepData?.draftTimetableId, setStepData]);

  useEffect(() => {
    runValidation();
  }, [runValidation]);

  if (loading) return <LoadingState label="Validating draft against Node rules and CP-SAT solver..." />;
  if (error) return <ErrorState message={error} onRetry={runValidation} />;
  if (!validation) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {validation.isValid ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-400" aria-hidden="true" />
          )}
          <div>
            <h3 className="text-lg font-semibold text-white">
              {validation.isValid ? 'Draft Validated & Solver-Feasible' : 'Validation Issues Detected'}
            </h3>
            <p className="text-xs text-slate-400">
              Node Validator: {validation.nodeValid ? 'Passed' : 'Failed'} · Solver Feasibility:{' '}
              {validation.solverFeasible ? 'Feasible' : 'Infeasible'}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          {validation.needsImpactReport && (
            <Link
              to={`/impact-report?timetableId=${stepData.draftTimetableId}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Open Impact Report</span>
            </Link>
          )}
          <button
            type="button"
            onClick={runValidation}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Re-run Validation</span>
          </button>
        </div>
      </div>

      {validation.errors?.length > 0 ? (
        <ul className="space-y-2">
          {validation.errors.map((e, idx) => (
            <li key={idx} className="p-3 rounded-xl bg-red-950/50 border border-red-700/60 text-sm text-red-200">
              <strong>[{e.code}]</strong> {e.message}
            </li>
          ))}
        </ul>
      ) : (
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-sm text-emerald-200">
          Your updated draft fits cleanly around all published and fixed timetables. Click Next to publish.
        </div>
      )}
    </div>
  );
};

const SubmitStep = ({ stepData, setStepData }) => {
  const [publishing, setPublishing] = useState(false);

  const handlePublish = async () => {
    if (!stepData?.draftTimetableId) return;
    setPublishing(true);
    try {
      const updated = await schedulerApi.publishTimetable(stepData.draftTimetableId, stepData.draftVersion);
      setStepData((prev) => ({
        ...prev,
        published: true,
        draftVersion: updated.version,
      }));
      toast.success('Updated timetable published and faculty notified!');
    } catch (err) {
      toast.error(err?.message || 'Failed to publish timetable');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-5">
      <h3 className="text-lg font-semibold text-white">Final Validation Complete — Publish Updated Timetable</h3>
      {stepData?.published ? (
        <div className="p-5 rounded-xl bg-emerald-950/40 border border-emerald-700/50 space-y-3">
          <div className="text-emerald-200 font-semibold">
            Version v{stepData.draftVersion} is now published!
          </div>
          <p className="text-xs text-slate-300">
            Previous published versions with overlapping divisions were archived automatically and affected faculty have been notified.
          </p>
          <div className="flex gap-3">
            <Link
              to={`/scheduler?id=${stepData.draftTimetableId}`}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
            >
              View Published Timetable
            </Link>
            <Link to="/timetables" className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold">
              All Timetables
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            Draft v{stepData?.draftVersion} passed validation around all published and fixed timetables. Publish now to replace the prior version and notify faculty.
          </p>
          <button
            type="button"
            disabled={publishing}
            onClick={handlePublish}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold"
          >
            <UploadCloud className="w-4 h-4" aria-hidden="true" />
            <span>{publishing ? 'Publishing...' : 'Publish Timetable'}</span>
          </button>
        </div>
      )}
    </div>
  );
};

const UpdateWizard = () => {
  return (
    <WizardShell
      type="UPDATE"
      title="Update Existing Timetable"
      subtitle="Select a published timetable, create draft v+1, edit with live validation, run final validation around other timetables, and publish."
      steps={STEPS}
      initialContext={{
        academicYearId: '',
        semesterId: '',
        departmentId: '',
        year: '',
        divisionIds: [],
      }}
      renderStep={({ step, context, setContext, stepData, setStepData, next }) => {
        if (step.key === 'context') {
          return (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Select Target Timetable Context</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Choose the academic year, semester, department, and divisions of the published timetable to update.
                </p>
              </div>
              <ContextSelector value={context} onChange={setContext} divisionMode="multi" />
            </div>
          );
        }

        if (step.key === 'load') {
          return (
            <LoadPublishedStep
              context={context}
              stepData={stepData}
              setStepData={setStepData}
              next={next}
            />
          );
        }

        if (step.key === 'edit') {
          return (
            <TimetableReviewEditor
              timetableId={stepData?.draftTimetableId}
              showPublishAction={false}
              onTimetableUpdated={(tt) =>
                setStepData((prev) => ({
                  ...prev,
                  draftVersion: tt.version,
                  validationResult: null,
                }))
              }
            />
          );
        }

        if (step.key === 'validate') {
          return <ValidateStep stepData={stepData} setStepData={setStepData} />;
        }

        if (step.key === 'submit') {
          return <SubmitStep stepData={stepData} setStepData={setStepData} />;
        }

        return null;
      }}
    />
  );
};

export default UpdateWizard;
