import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  Clock,
  RefreshCw,
  Sparkles,
  UploadCloud,
  Download,
  Check,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { schedulerApi } from '../../services/schedulerApi';
import { configApi, academicApi, subjectApi, facultyApi, resourceApi } from '../../services/entityApi';
import { DraggableSession } from './DraggableSession';
import { DroppableCell } from './DroppableCell';
import { LoadingState, ErrorState } from '../common/PageState';

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const TimetableReviewEditor = ({
  timetableId,
  initialTimetable = null,
  onTimetableUpdated,
  onPublished,
  showPublishAction = true,
  readOnly = false,
}) => {
  const [timetable, setTimetable] = useState(initialTimetable);
  const [loading, setLoading] = useState(!initialTimetable);
  const [loadError, setLoadError] = useState('');

  const [config, setConfig] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [resources, setResources] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [batches, setBatches] = useState([]);

  const [viewMode, setViewMode] = useState('division');
  const [viewEntityId, setViewEntityId] = useState('');

  const [isMoving, setIsMoving] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [conflictStale, setConflictStale] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  // Live DnD feedback
  const [activeDragSession, setActiveDragSession] = useState(null);
  const [hoveredCellFeedback, setHoveredCellFeedback] = useState(null);
  const validationCacheRef = useRef(new Map());
  const validationAbortRef = useRef(null);

  // Keyboard move modal
  const [keyboardMoveSession, setKeyboardMoveSession] = useState(null);
  const [kbTargetDay, setKbTargetDay] = useState('');
  const [kbTargetPeriod, setKbTargetPeriod] = useState('');

  // AI edit state
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPreview, setAiPreview] = useState(null);
  const [saveAiRule, setSaveAiRule] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const loadMetadata = useCallback(async () => {
    try {
      const [cfg, subRes, facRes, resRes, divRes, batRes] = await Promise.all([
        configApi.getConfig().catch(() => null),
        subjectApi.getSubjects().catch(() => []),
        facultyApi.getFaculty().catch(() => []),
        resourceApi.getResources().catch(() => []),
        academicApi.getDivisions().catch(() => []),
        academicApi.getBatches().catch(() => []),
      ]);
      setConfig(cfg);
      setSubjects(unwrap(subRes));
      setFaculty(unwrap(facRes));
      setResources(unwrap(resRes));
      setDivisions(unwrap(divRes));
      setBatches(unwrap(batRes));
    } catch {
      // handled gracefully
    }
  }, []);

  const loadTimetable = useCallback(async () => {
    if (!timetableId) return;
    setLoading(true);
    setLoadError('');
    try {
      const tt = await schedulerApi.getTimetableById(timetableId);
      setTimetable(tt);
      setConflictStale(false);
      onTimetableUpdated?.(tt);
    } catch (err) {
      setLoadError(err?.message || 'Failed to load timetable');
    } finally {
      setLoading(false);
    }
  }, [timetableId, onTimetableUpdated]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    if (initialTimetable) {
      setTimetable(initialTimetable);
      setLoading(false);
    } else if (timetableId) {
      loadTimetable();
    }
  }, [initialTimetable, timetableId, loadTimetable]);

  const ttId = timetable?._id || timetable?.timetableId || timetableId;
  const entries = useMemo(() => timetable?.entries || timetable?.timetable || [], [timetable]);
  const isPublishedOrFixed =
    readOnly || timetable?.status === 'PUBLISHED' || timetable?.isFixed || timetable?.status === 'EXTERNAL_FIXED';
  const canEditGrid = !isPublishedOrFixed;

  const effectiveConfig = useMemo(() => {
    if (timetable?.configurationSnapshot?.periods?.length) {
      return {
        workingDays: timetable.configurationSnapshot.days || config?.workingDays || [],
        periods: timetable.configurationSnapshot.periods,
      };
    }
    if (!config) return null;
    return {
      workingDays: config.workingDays || [],
      periods: (config.periods || []).filter((p) => !p.type || p.type === 'TEACHING'),
    };
  }, [timetable, config]);

  const viewEntities = useMemo(() => {
    if (viewMode === 'faculty') {
      const ids = new Set(entries.map((e) => e.facultyId).filter(Boolean));
      return faculty.filter((f) => ids.has(f._id));
    }
    if (viewMode === 'room') {
      const ids = new Set(entries.map((e) => e.resourceId).filter(Boolean));
      return resources.filter((r) => ids.has(r._id));
    }
    const ids = new Set(entries.map((e) => e.divisionId).filter(Boolean));
    return divisions.filter((d) => ids.has(d._id));
  }, [entries, viewMode, faculty, resources, divisions]);

  const filteredEntries = useMemo(() => {
    if (!viewEntityId) return entries;
    if (viewMode === 'faculty') return entries.filter((e) => e.facultyId === viewEntityId);
    if (viewMode === 'room') return entries.filter((e) => e.resourceId === viewEntityId);
    return entries.filter((e) => e.divisionId === viewEntityId);
  }, [entries, viewMode, viewEntityId]);

  const handleApiError = (err, fallback) => {
    if (err?.status === 409 || err?.message === 'TIMETABLE_CHANGED') {
      setConflictStale(true);
      setErrorBanner('Timetable changed while you were editing. Click Reload Latest.');
      toast.error('Timetable changed concurrently. Please reload.');
    } else {
      const msg = err?.message || fallback;
      setErrorBanner(msg);
      toast.error(msg);
    }
  };

  const executeMove = async (sessionId, targetDay, targetStartPeriodId) => {
    if (!ttId) return false;
    setIsMoving(true);
    setErrorBanner('');
    try {
      const validation = await schedulerApi.validateMove({
        timetableId: ttId,
        sessionId,
        targetDay,
        targetStartPeriodId,
      });
      if (!validation.isValid) {
        const msg = validation.diagnostics?.[0]?.message || 'Invalid move';
        setErrorBanner(`Move rejected: ${msg}`);
        toast.error(msg);
        return false;
      }

      const updated = await schedulerApi.moveTimetable(ttId, {
        sessionId,
        targetDay,
        targetStartPeriodId,
        expectedVersion: timetable?.version,
      });
      setTimetable(updated);
      onTimetableUpdated?.(updated);
      toast.success('Session moved');
      return true;
    } catch (err) {
      handleApiError(err, 'Move failed');
      return false;
    } finally {
      setIsMoving(false);
    }
  };

  const handleToggleLock = async (session) => {
    if (!ttId) return;
    setErrorBanner('');
    try {
      const updated = await schedulerApi.lockSession(
        ttId,
        session.sessionId,
        !session.locked,
        timetable?.version
      );
      setTimetable(updated);
      onTimetableUpdated?.(updated);
      toast.success(session.locked ? 'Session unlocked' : 'Session locked');
    } catch (err) {
      handleApiError(err, 'Failed to update lock');
    }
  };

  const handleResolveUnlocked = async () => {
    if (!ttId) return;
    setIsResolving(true);
    setErrorBanner('');
    try {
      const updated = await schedulerApi.resolveUnlocked(ttId, timetable?.version);
      setTimetable(updated);
      onTimetableUpdated?.(updated);
      toast.success('Re-solved unlocked sessions while preserving locks!');
    } catch (err) {
      handleApiError(err, 'Could not re-solve unlocked sessions');
    } finally {
      setIsResolving(false);
    }
  };

  const handleAiPreview = async () => {
    if (!ttId || !aiInput.trim()) return;
    setAiLoading(true);
    setAiPreview(null);
    setErrorBanner('');
    try {
      const preview = await schedulerApi.aiEditPreview(ttId, aiInput);
      setAiPreview(preview);
      if (preview.parseResult?.status !== 'PROPOSAL') {
        toast.error(preview.parseResult?.message || 'AI could not produce a supported edit rule.');
      } else if (!preview.supportedBySolver) {
        toast.error('Proposed constraint is not supported by the solver.');
      } else if (preview.status === 'INFEASIBLE') {
        toast.error('Requested edit is infeasible with locked sessions/constraints.');
      } else {
        toast.success(`Preview ready (${preview.diff?.length || 0} session(s) affected)`);
      }
    } catch (err) {
      toast.error(err?.message || 'AI preview failed');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiApply = async () => {
    if (!ttId || !aiPreview?.previewEntries?.length) return;
    setAiLoading(true);
    try {
      const updated = await schedulerApi.aiEditApply(ttId, {
        previewEntries: aiPreview.previewEntries,
        expectedVersion: timetable?.version,
        proposal: aiPreview.proposal,
        saveRule: saveAiRule,
      });
      setTimetable(updated);
      onTimetableUpdated?.(updated);
      setAiPreview(null);
      setAiInput('');
      toast.success('AI edit applied!');
    } catch (err) {
      handleApiError(err, 'Failed to apply AI edit');
    } finally {
      setAiLoading(false);
    }
  };

  const handleFinalValidateAndPublish = async () => {
    if (!ttId) return;
    setErrorBanner('');
    try {
      const validation = await schedulerApi.validateTimetable(ttId, timetable?.version);
      if (validation?.timetable) {
        setTimetable(validation.timetable);
        onTimetableUpdated?.(validation.timetable);
      }
      if (!validation?.isValid) {
        const msg =
          validation?.errors?.map((e) => e.message).join(' · ') ||
          'Final validation failed. Resolve conflicts before publishing.';
        setErrorBanner(msg);
        toast.error('Final validation failed');
        return;
      }
      const nextVer = validation?.timetable?.version ?? timetable?.version;
      const published = await schedulerApi.publishTimetable(ttId, nextVer);
      setTimetable(published);
      onTimetableUpdated?.(published);
      onPublished?.(published);
      toast.success('Timetable validated & published!');
    } catch (err) {
      handleApiError(err, 'Failed to validate and publish timetable');
    }
  };

  const handleDragStart = (event) => {
    setActiveDragSession(event.active.data.current || null);
    setHoveredCellFeedback(null);
    validationCacheRef.current = new Map();
  };

  const handleDragOver = async (event) => {
    const { active, over } = event;
    if (!over || !ttId || typeof schedulerApi.validateMove !== 'function') {
      setHoveredCellFeedback(null);
      return;
    }
    const session = active.data.current;
    const targetDay = over.data.current?.day;
    const targetStartPeriodId = over.data.current?.periodId;
    if (!session || !targetDay || !targetStartPeriodId) return;

    const cellId = over.id;
    if (session.day === targetDay && session.startPeriodId === targetStartPeriodId) {
      setHoveredCellFeedback({ cellId, isValid: true, reason: '' });
      return;
    }

    const cacheKey = `${session.sessionId}-${targetDay}-${targetStartPeriodId}`;
    if (validationCacheRef.current.has(cacheKey)) {
      setHoveredCellFeedback({ cellId, ...validationCacheRef.current.get(cacheKey) });
      return;
    }

    validationAbortRef.current?.abort();
    const controller = new AbortController();
    validationAbortRef.current = controller;

    try {
      const validation = await schedulerApi.validateMove(
        { timetableId: ttId, sessionId: session.sessionId, targetDay, targetStartPeriodId },
        { signal: controller.signal }
      );
      if (controller.signal.aborted || !validation) return;
      const entry = {
        isValid: Boolean(validation.isValid),
        reason: validation.diagnostics?.[0]?.message || 'Invalid slot',
      };
      validationCacheRef.current.set(cacheKey, entry);
      setHoveredCellFeedback({ cellId, ...entry });
    } catch {
      // ignore aborted drag validations
    }
  };

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    setActiveDragSession(null);
    setHoveredCellFeedback(null);
    validationAbortRef.current?.abort();
    if (!over || !ttId) return;

    const sessionId = active.data.current.sessionId;
    const targetDay = over.data.current.day;
    const targetStartPeriodId = over.data.current.periodId;
    if (active.data.current.day === targetDay && active.data.current.startPeriodId === targetStartPeriodId) {
      return;
    }
    await executeMove(sessionId, targetDay, targetStartPeriodId);
  };

  if (loading) return <LoadingState label="Loading timetable grid..." />;
  if (loadError) return <ErrorState message={loadError} onRetry={loadTimetable} />;
  if (!timetable) return null;

  const days = effectiveConfig?.workingDays || [];
  const periods = effectiveConfig?.periods || [];
  const exportQuery = viewEntityId ? `view=${viewMode}&entityId=${encodeURIComponent(viewEntityId)}` : '';
  const lockedCount = entries.filter((e) => e.locked).length;

  return (
    <div className="space-y-5">
      {/* 409 Conflict Banner */}
      {conflictStale && (
        <div role="alert" className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm flex items-center justify-between gap-4">
          <span>Timetable changed concurrently. Reload to get the latest version before editing.</span>
          <button
            type="button"
            onClick={loadTimetable}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
          >
            Reload Latest
          </button>
        </div>
      )}

      {errorBanner && !conflictStale && (
        <div role="alert" className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200 text-sm">
          {errorBanner}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          {['division', 'faculty', 'room'].map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setViewMode(mode);
                setViewEntityId('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                viewMode === mode
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {mode}
            </button>
          ))}

          <select
            aria-label="Filter view entity"
            value={viewEntityId}
            onChange={(e) => setViewEntityId(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
          >
            <option value="">All ({viewMode})</option>
            {viewEntities.map((ent) => (
              <option key={ent._id} value={ent._id}>
                {ent.name}
              </option>
            ))}
          </select>

          <span className="text-xs text-slate-400 ml-2">
            Status: <strong className="text-white">{timetable.status}</strong> · v{timetable.version ?? 1} · Locked:{' '}
            <strong className="text-amber-300">{lockedCount}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditGrid && (
            <button
              type="button"
              onClick={handleResolveUnlocked}
              disabled={isResolving}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isResolving ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isResolving ? 'Re-solving...' : 'Re-solve Unlocked Only'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => schedulerApi.downloadTimetableCsv(ttId, exportQuery)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => schedulerApi.downloadTimetablePdf(ttId, exportQuery)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
          {showPublishAction &&
            canEditGrid &&
            ['DRAFT', 'VALIDATED', 'OPTIMAL', 'FEASIBLE', 'GENERATED'].includes(timetable.status) && (
              <button
                type="button"
                onClick={handleFinalValidateAndPublish}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Final Validate &amp; Publish</span>
              </button>
            )}
        </div>
      </div>

      {/* AI Edit Assistant */}
      {canEditGrid && (
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-purple-300">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>AI Schedule Adjustment (Preview Before Applying)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder='e.g. "Move Dr. Sharma lectures to the morning"'
              aria-label="AI edit instruction"
              className="flex-1 min-w-[240px] bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
            />
            <button
              type="button"
              onClick={handleAiPreview}
              disabled={aiLoading || !aiInput.trim()}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {aiLoading ? 'Analyzing & Previewing...' : 'Preview AI Edit'}
            </button>
          </div>

          {aiPreview && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-300">
                  Proposed Rule:{' '}
                  <strong className="text-white">{aiPreview.proposal?.code || aiPreview.parseResult?.status}</strong>
                  {aiPreview.supportedBySolver === false && (
                    <span className="ml-2 px-2 py-0.5 rounded bg-red-500/20 text-red-300">Unsupported</span>
                  )}
                </div>
                {aiPreview.previewEntries?.length > 0 && (
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={saveAiRule}
                        onChange={(e) => setSaveAiRule(e.target.checked)}
                      />
                      <span>Save rule too</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleAiApply}
                      disabled={aiLoading}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm & Apply</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiPreview(null)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Discard</span>
                    </button>
                  </div>
                )}
              </div>

              {aiPreview.diff?.length > 0 ? (
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-1.5 pr-3">Session</th>
                      <th className="py-1.5 pr-3">Current</th>
                      <th className="py-1.5">Proposed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {aiPreview.diff.map((d) => (
                      <tr key={d.sessionId}>
                        <td className="py-1.5 pr-3 text-white">{d.subjectName}</td>
                        <td className="py-1.5 pr-3 text-red-300">{d.before}</td>
                        <td className="py-1.5 text-emerald-300">{d.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-xs text-slate-400">
                  {aiPreview.diagnostics?.[0]?.message || 'No session positions changed in preview.'}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Grid */}
      {effectiveConfig && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          <div className="relative overflow-x-auto">
            {isMoving && (
              <div className="absolute inset-0 bg-gray-900/50 z-40 flex items-center justify-center">
                <div className="bg-gray-800 p-4 rounded shadow text-blue-400 flex items-center font-bold">
                  <Clock className="animate-spin mr-2" /> Validating move...
                </div>
              </div>
            )}
            {activeDragSession && hoveredCellFeedback && !hoveredCellFeedback.isValid && (
              <div role="status" className="mb-3 bg-red-900/40 border border-red-600/50 text-red-200 px-4 py-2 rounded-lg text-sm">
                <strong>Drop Rejected:</strong> {hoveredCellFeedback.reason}
              </div>
            )}
            <table className="w-full text-left border-collapse border border-gray-700">
              <thead>
                <tr>
                  <th className="border border-gray-700 bg-gray-800 p-3 text-xs">Day / Period</th>
                  {periods.map((p) => (
                    <th key={p.id || p.name} className="border border-gray-700 bg-gray-800 p-3 text-xs">
                      {p.name}
                      <br />
                      <span className="text-[11px] text-gray-400">
                        {p.startTime} - {p.endTime}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day}>
                    <td className="border border-gray-700 bg-gray-800 font-bold p-3 w-28 text-xs">{day}</td>
                    {periods.map((p) => {
                      const pid = p.id || p.name;
                      const cellId = `${day}-${pid}`;
                      const cellEntries = filteredEntries.filter(
                        (e) => e.day === day && e.startPeriodId === pid
                      );
                      const spanEntry = filteredEntries.find(
                        (e) => e.day === day && e.periodIds?.includes(pid) && e.startPeriodId !== pid
                      );
                      if (spanEntry && cellEntries.length === 0) return null;

                      const feedback =
                        hoveredCellFeedback && hoveredCellFeedback.cellId === cellId
                          ? hoveredCellFeedback
                          : null;

                      return (
                        <DroppableCell
                          key={cellId}
                          id={cellId}
                          day={day}
                          periodId={pid}
                          colSpan={cellEntries.length > 0 ? cellEntries[0].periodIds?.length || 1 : undefined}
                          validationState={feedback ? (feedback.isValid ? 'valid' : 'invalid') : null}
                          validationReason={feedback?.reason}
                        >
                          {cellEntries.map((entry, idx) => (
                            <DraggableSession
                              key={`${entry.sessionId}-${idx}`}
                              id={entry.sessionId}
                              session={entry}
                              subjects={subjects}
                              faculty={faculty}
                              resources={resources}
                              divisions={divisions}
                              batches={batches}
                              canEdit={canEditGrid}
                              onToggleLock={handleToggleLock}
                              onKeyboardMove={(sess) => {
                                setKeyboardMoveSession(sess);
                                setKbTargetDay(sess.day);
                                setKbTargetPeriod(sess.startPeriodId);
                              }}
                            />
                          ))}
                        </DroppableCell>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DndContext>
      )}

      {/* Keyboard Move Modal */}
      {keyboardMoveSession && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4">
            <h4 className="text-lg font-bold text-white">Move Session</h4>
            <div className="space-y-3">
              <div>
                <label htmlFor="kb-day" className="block text-xs text-slate-400 mb-1">
                  Target Day
                </label>
                <select
                  id="kb-day"
                  value={kbTargetDay}
                  onChange={(e) => setKbTargetDay(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="kb-period" className="block text-xs text-slate-400 mb-1">
                  Target Period
                </label>
                <select
                  id="kb-period"
                  value={kbTargetPeriod}
                  onChange={(e) => setKbTargetPeriod(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {periods.map((p) => (
                    <option key={p.id || p.name} value={p.id || p.name}>
                      {p.name} ({p.startTime} - {p.endTime})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKeyboardMoveSession(null)}
                className="px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await executeMove(keyboardMoveSession.sessionId, kbTargetDay, kbTargetPeriod);
                  if (ok) setKeyboardMoveSession(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Confirm Move
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimetableReviewEditor;
