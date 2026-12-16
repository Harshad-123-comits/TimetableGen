import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, RotateCcw, AlertCircle } from 'lucide-react';
import ConfirmDialog from '../common/ConfirmDialog';
import { wizardApi } from '../../services/wizardApi';

/**
 * Reusable multi-step wizard shell with URL-synced state (`?step=&ctx=`)
 * and server-side WizardSession persistence so refreshes and resumes preserve progress.
 */
const WizardShell = ({
  type,
  title,
  subtitle,
  steps = [],
  initialContext = {},
  initialStepData = {},
  onReset,
  renderStep,
  hideFooterOnLastStep = false,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlStepRaw = Number(searchParams.get('step'));
  const urlCtx = searchParams.get('ctx') || '';

  const clampStep = useCallback(
    (s) => {
      if (!Number.isFinite(s) || s < 1) return 1;
      if (steps.length > 0 && s > steps.length) return steps.length;
      return Math.floor(s);
    },
    [steps.length]
  );

  const [currentStep, setCurrentStep] = useState(() => clampStep(urlStepRaw || 1));
  const [sessionId, setSessionId] = useState(urlCtx);
  const [context, setContextState] = useState(initialContext);
  const [stepData, setStepDataState] = useState(initialStepData);
  const [hydrating, setHydrating] = useState(true);
  const [saving, setSaving] = useState(false);
  const [stepError, setStepError] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const saveTimerRef = useRef(null);
  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;
  const latestRef = useRef({ currentStep, context, stepData, sessionId });
  latestRef.current = { currentStep, context, stepData, sessionId };

  const syncUrl = useCallback((nextStep, nextCtxId) => {
    setSearchParamsRef.current(
      (prev) => {
        const nextParams = new URLSearchParams(prev);
        nextParams.set('step', String(nextStep));
        if (nextCtxId) {
          nextParams.set('ctx', nextCtxId);
        } else {
          nextParams.delete('ctx');
        }
        return nextParams;
      },
      { replace: true }
    );
  }, []);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      setHydrating(true);
      try {
        const session = await wizardApi.getSession(type, urlCtx);
        if (!active) return;
        if (session && session._id) {
          setSessionId(session._id);
          if (session.context && Object.keys(session.context).length > 0) {
            setContextState(session.context);
          }
          if (session.stepData && Object.keys(session.stepData).length > 0) {
            setStepDataState(session.stepData);
          }
          const resolvedStep = clampStep(urlStepRaw || session.currentStep || 1);
          setCurrentStep(resolvedStep);
          syncUrl(resolvedStep, session._id);
        } else {
          const resolvedStep = clampStep(urlStepRaw || 1);
          setCurrentStep(resolvedStep);
          syncUrl(resolvedStep, urlCtx);
        }
      } catch {
        if (!active) return;
        const resolvedStep = clampStep(urlStepRaw || 1);
        setCurrentStep(resolvedStep);
      } finally {
        if (active) setHydrating(false);
      }
    };
    hydrate();
    return () => {
      active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
    // Run on mount / type change only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const persistNow = useCallback(
    async (nextStep, nextContext, nextStepData) => {
      setSaving(true);
      try {
        const saved = await wizardApi.saveSession(type, {
          currentStep: nextStep,
          context: nextContext,
          stepData: nextStepData,
          status: 'IN_PROGRESS',
        });
        if (saved?._id) {
          setSessionId(saved._id);
          syncUrl(nextStep, saved._id);
          return saved._id;
        }
      } catch {
        // Non-blocking fallback so wizard stays usable offline / in tests
      } finally {
        setSaving(false);
      }
      syncUrl(nextStep, latestRef.current.sessionId);
      return latestRef.current.sessionId;
    },
    [syncUrl, type]
  );

  const schedulePersist = useCallback(
    (nextStep, nextContext, nextStepData) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        persistNow(nextStep, nextContext, nextStepData);
      }, 300);
    },
    [persistNow]
  );

  const setContext = useCallback(
    (updater) => {
      setStepError('');
      const next = typeof updater === 'function' ? updater(latestRef.current.context) : updater;
      latestRef.current.context = next;
      setContextState(next);
      schedulePersist(latestRef.current.currentStep, next, latestRef.current.stepData);
    },
    [schedulePersist]
  );

  const setStepData = useCallback(
    (updater) => {
      setStepError('');
      const next = typeof updater === 'function' ? updater(latestRef.current.stepData) : updater;
      latestRef.current.stepData = next;
      setStepDataState(next);
      schedulePersist(latestRef.current.currentStep, latestRef.current.context, next);
    },
    [schedulePersist]
  );

  const validateStepAt = useCallback(
    (stepIndex) => {
      const stepDef = steps[stepIndex];
      if (!stepDef?.validate) return true;
      const res = stepDef.validate(latestRef.current.context, latestRef.current.stepData);
      if (res === true || res === undefined) return true;
      if (typeof res === 'string') {
        setStepError(res);
        return false;
      }
      if (res && res.valid === false) {
        setStepError(res.message || 'Please complete this step before continuing.');
        return false;
      }
      return true;
    },
    [steps]
  );

  const goToStep = useCallback(
    async (targetStep) => {
      const clamped = clampStep(targetStep);
      setStepError('');
      if (clamped > currentStep) {
        for (let i = currentStep - 1; i < clamped - 1; i += 1) {
          if (!validateStepAt(i)) return false;
        }
      }
      latestRef.current.currentStep = clamped;
      setCurrentStep(clamped);
      await persistNow(clamped, latestRef.current.context, latestRef.current.stepData);
      return true;
    },
    [clampStep, currentStep, persistNow, validateStepAt]
  );

  const next = useCallback(() => goToStep(currentStep + 1), [currentStep, goToStep]);
  const back = useCallback(() => goToStep(currentStep - 1), [currentStep, goToStep]);

  const handleReset = async () => {
    setConfirmResetOpen(false);
    setStepError('');
    try {
      await wizardApi.deleteSession(type);
    } catch {
      // ignore if none
    }
    setSessionId('');
    setContextState(initialContext);
    setStepDataState(initialStepData);
    setCurrentStep(1);
    syncUrl(1, '');
    onReset?.();
  };

  const activeIndex = Math.max(0, Math.min(steps.length - 1, currentStep - 1));
  const activeStep = steps[activeIndex] || {};
  const isFirst = currentStep <= 1;
  const isLast = currentStep >= steps.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white">{title}</h2>
          {subtitle && <p className="text-slate-400 text-sm mt-1">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3">
          {saving && (
            <span className="text-xs text-slate-400" aria-live="polite">
              Saving draft...
            </span>
          )}
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Start Over</span>
          </button>
        </div>
      </div>

      {/* Stepper */}
      <nav aria-label="Wizard progress" className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
        <ol className="flex flex-wrap items-center gap-2 sm:gap-3">
          {steps.map((s, idx) => {
            const stepNum = idx + 1;
            const isCurrent = stepNum === currentStep;
            const isDone = stepNum < currentStep;
            return (
              <li key={s.key || stepNum} className="flex items-center">
                <button
                  type="button"
                  onClick={() => goToStep(stepNum)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    isCurrent
                      ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                      : isDone
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                        : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${
                      isCurrent
                        ? 'bg-indigo-500 text-white'
                        : isDone
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" aria-hidden="true" /> : stepNum}
                  </span>
                  <span>{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step validation error */}
      {stepError && (
        <div
          role="alert"
          className="flex items-center gap-2.5 p-4 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200 text-sm"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
          <span>{stepError}</span>
        </div>
      )}

      {/* Active Step Content */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        {hydrating ? (
          <div className="py-12 text-center text-slate-400 text-sm" role="status">
            Loading wizard session...
          </div>
        ) : (
          renderStep?.({
            step: activeStep,
            stepNumber: currentStep,
            stepIndex: activeIndex,
            context,
            setContext,
            stepData,
            setStepData,
            goToStep,
            next,
            back,
            setStepError,
          })
        )}
      </div>

      {/* Footer Navigation */}
      {!(hideFooterOnLastStep && isLast) && (
        <div className="flex items-center justify-between gap-4 pt-2">
          <button
            type="button"
            onClick={back}
            disabled={isFirst || hydrating}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 text-sm font-semibold border border-slate-700 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>

          {!isLast && (
            <button
              type="button"
              onClick={next}
              disabled={hydrating}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm font-semibold transition-colors shadow-lg shadow-indigo-500/20"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmResetOpen}
        title="Reset Wizard"
        message="Clear your saved wizard progress and start from Step 1?"
        confirmLabel="Reset"
        onConfirm={handleReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
};

export default WizardShell;
