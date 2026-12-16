import React, { useState, useEffect, useRef, useMemo, useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { schedulerApi } from '../services/schedulerApi';
import { configApi, academicApi, subjectApi, facultyApi, resourceApi } from '../services/entityApi';
import { Calendar, Play, AlertCircle, CheckCircle, Clock, RefreshCw } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core';
import { DraggableSession } from '../components/Scheduler/DraggableSession';
import { DroppableCell } from '../components/Scheduler/DroppableCell';
import toast from 'react-hot-toast';
import { AuthContext } from '../context/AuthContext';

const Scheduler = () => {
  const auth = useContext(AuthContext);
  const role = auth?.role || 'ADMIN';
  const isAdmin = role === 'ADMIN';
  const isAdminOrHod = role === 'ADMIN' || role === 'HOD';

  const [searchParams] = useSearchParams();
  const initialTimetableId = searchParams.get('id');
  const initialView = searchParams.get('view');

  const [config, setConfig] = useState(null);
  const [semesters, setSemesters] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [resources, setResources] = useState([]);
  const [batches, setBatches] = useState([]);

  const [selectedSemester, setSelectedSemester] = useState('');
  const [selectedDivision, setSelectedDivision] = useState('');
  const [extraDivisions, setExtraDivisions] = useState([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generateProgress, setGenerateProgress] = useState(null);
  const [isMoving, setIsMoving] = useState(false);
  const generateAbortRef = React.useRef(null);
  const [result, setResult] = useState(null);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [auditLogs, setAuditLogs] = useState(null);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [error, setError] = useState(null);
  const [conflictStale, setConflictStale] = useState(false);

  // View Mode: division | faculty | room
  const [viewMode, setViewMode] = useState(
    ['division', 'faculty', 'room'].includes(initialView) ? initialView : 'division'
  );
  const [viewEntityId, setViewEntityId] = useState('');

  // Live DnD validity feedback
  const [activeDragSession, setActiveDragSession] = useState(null);
  const [hoveredCellFeedback, setHoveredCellFeedback] = useState(null); // { cellId, isValid, reason }
  const validationCacheRef = useRef(new Map());
  const validationAbortRef = useRef(null);

  // Keyboard accessible move dialog
  const [keyboardMoveSession, setKeyboardMoveSession] = useState(null);
  const [kbTargetDay, setKbTargetDay] = useState('');
  const [kbTargetPeriod, setKbTargetPeriod] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (initialTimetableId) {
      loadTimetableById(initialTimetableId);
    }
  }, [initialTimetableId]);

  const normalizeTimetableResponse = (tt) => ({
    ...tt,
    timetableId: tt.timetableId || tt._id,
    timetable: tt.timetable || tt.entries || [],
  });

  const loadTimetableById = async (id) => {
    try {
      const tt = await schedulerApi.getTimetableById(id);
      setResult(normalizeTimetableResponse(tt));
      setConflictStale(false);
      setError(null);
    } catch (err) {
      toast.error(err.message || 'Failed to load timetable');
    }
  };

  const fetchData = async () => {
    try {
      const [confData, semData, divData, subData, facData, resData, batData] = await Promise.all([
        configApi.getConfig(),
        academicApi.getSemesters(),
        academicApi.getDivisions(),
        subjectApi.getSubjects(),
        facultyApi.getFaculty(),
        resourceApi.getResources(),
        academicApi.getBatches(),
      ]);

      setConfig(confData);
      setSemesters(Array.isArray(semData) ? semData : []);
      setDivisions(Array.isArray(divData) ? divData : []);
      setSubjects(Array.isArray(subData) ? subData : []);
      setFaculty(Array.isArray(facData) ? facData : []);
      setResources(Array.isArray(resData) ? resData : []);
      setBatches(Array.isArray(batData) ? batData : []);
    } catch (err) {
      toast.error(err.message || 'Failed to load scheduler data');
    }
  };

  const handleApiConflictOrError = (err, fallbackTitle) => {
    if (err?.status === 409 || err?.message === 'TIMETABLE_CHANGED') {
      setConflictStale(true);
      toast.error('Timetable changed by another user. Please reload.');
      setError({ message: 'Timetable changed concurrently. Click Reload Latest to refresh.' });
    } else {
      setError({
        message: err?.message || fallbackTitle,
        diagnostics: err?.diagnostics,
      });
      toast.error(err?.diagnostics?.[0]?.message || err?.message || fallbackTitle);
    }
  };

  const handleGenerate = async () => {
    const divisionIds = Array.from(new Set([selectedDivision, ...extraDivisions].filter(Boolean)));
    if (!selectedSemester || divisionIds.length === 0) {
      const msg = 'Please select Semester and Division';
      toast.error(msg);
      setError({ message: msg });
      return;
    }

    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;

    setIsGenerating(true);
    setGenerateProgress({ status: 'QUEUED', progress: 0 });
    setResult(null);
    setError(null);
    setConflictStale(false);

    const context = {
      semesterId: selectedSemester,
      divisionIds,
    };

    try {
      const data = await schedulerApi.generateTimetable(context, {
        signal: controller.signal,
        onProgress: (job) => setGenerateProgress(job),
      });
      setResult(normalizeTimetableResponse(data));
      setViewEntityId('');
    } catch (err) {
      if (err?.code === 'CANCELLED' || err?.name === 'AbortError') {
        toast.info('Generation cancelled');
      } else {
        setError(err);
      }
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      setIsGenerating(false);
      setGenerateProgress(null);
    }
  };

  const handleCancelGenerate = () => {
    generateAbortRef.current?.abort();
  };

  const executeMove = async (sessionId, targetDay, targetStartPeriodId) => {
    if (!result?.timetableId) return;
    setIsMoving(true);
    setError(null);
    try {
      const moveData = {
        timetableId: result.timetableId,
        sessionId,
        targetDay,
        targetStartPeriodId,
        expectedVersion: result.version,
      };
      const validation = await schedulerApi.validateMove(moveData);
      if (!validation.isValid) {
        const reason = validation.diagnostics?.[0]?.message || 'Invalid move';
        setError({ message: `Move rejected: ${reason}`, diagnostics: validation.diagnostics });
        toast.error(reason);
        return false;
      }

      const updatedTimetable = await schedulerApi.moveTimetable(result.timetableId, moveData);
      setResult({
        ...result,
        status: updatedTimetable.status,
        version: updatedTimetable.version,
        timetable: updatedTimetable.entries,
      });
      setConflictStale(false);
      toast.success('Session moved');
      return true;
    } catch (err) {
      handleApiConflictOrError(err, 'Move failed');
      return false;
    } finally {
      setIsMoving(false);
    }
  };

  const handleDragStart = (event) => {
    setActiveDragSession(event.active.data.current || null);
    setHoveredCellFeedback(null);
    validationCacheRef.current = new Map();
  };

  const handleDragOver = async (event) => {
    const { active, over } = event;
    if (!over || !result?.timetableId || typeof schedulerApi.validateMove !== 'function') {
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
      const cached = validationCacheRef.current.get(cacheKey);
      setHoveredCellFeedback({ cellId, ...cached });
      return;
    }

    if (validationAbortRef.current) {
      validationAbortRef.current.abort();
    }
    const controller = new AbortController();
    validationAbortRef.current = controller;

    try {
      const validation = await schedulerApi.validateMove(
        {
          timetableId: result.timetableId,
          sessionId: session.sessionId,
          targetDay,
          targetStartPeriodId,
        },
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
      // Ignore aborted or transient drag-over validation errors
    }
  };

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    setActiveDragSession(null);
    setHoveredCellFeedback(null);
    if (validationAbortRef.current) {
      validationAbortRef.current.abort();
    }
    if (!over || !result || !result.timetableId) return;

    const sessionId = active.data.current.sessionId;
    const targetDay = over.data.current.day;
    const targetStartPeriodId = over.data.current.periodId;

    if (active.data.current.day === targetDay && active.data.current.startPeriodId === targetStartPeriodId) {
      return;
    }

    await executeMove(sessionId, targetDay, targetStartPeriodId);
  };

  const effectiveConfig = useMemo(() => {
    if (result?.configurationSnapshot?.periods?.length) {
      return {
        workingDays: result.configurationSnapshot.days || config?.workingDays || [],
        periods: result.configurationSnapshot.periods,
      };
    }
    if (!config) return null;
    return {
      workingDays: config.workingDays || [],
      periods: (config.periods || []).filter((p) => !p.type || p.type === 'TEACHING'),
    };
  }, [result, config]);

  const filteredEntries = useMemo(() => {
    const entries = result?.timetable || [];
    if (!viewEntityId) return entries;
    if (viewMode === 'faculty') return entries.filter((e) => e.facultyId === viewEntityId);
    if (viewMode === 'room') return entries.filter((e) => e.resourceId === viewEntityId);
    if (viewMode === 'division') return entries.filter((e) => e.divisionId === viewEntityId);
    return entries;
  }, [result, viewMode, viewEntityId]);

  const canEditGrid = isAdminOrHod && result?.status !== 'PUBLISHED';

  const viewEntities = useMemo(() => {
    const entries = result?.timetable || [];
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
  }, [result, viewMode, faculty, resources, divisions]);

  const renderGrid = () => {
    if (!result || !result.timetable || result.timetable.length === 0 || !effectiveConfig) return null;

    const days = effectiveConfig.workingDays || [];
    const periods = effectiveConfig.periods || [];

    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
      >
        <div className="relative overflow-x-auto mt-6">
          {isMoving && (
            <div className="absolute inset-0 bg-gray-900/50 z-50 flex items-center justify-center">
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
                <th className="border border-gray-700 bg-gray-800 p-3">Day / Period</th>
                {periods.map((p) => (
                  <th key={p.id || p.name} className="border border-gray-700 bg-gray-800 p-3">
                    {p.name}
                    <br />
                    <span className="text-xs text-gray-400">
                      {p.startTime} - {p.endTime}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day}>
                  <td className="border border-gray-700 bg-gray-800 font-bold p-3 w-32">{day}</td>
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
                            key={entry.sessionId + idx}
                            id={entry.sessionId}
                            session={entry}
                            subjects={subjects}
                            faculty={faculty}
                            resources={resources}
                            divisions={divisions}
                            batches={batches}
                            canEdit={canEditGrid}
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
    );
  };

  const exportQuery = viewEntityId ? `view=${viewMode}&entityId=${encodeURIComponent(viewEntityId)}` : '';

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center">
          <Calendar className="mr-3 text-blue-500" /> Timetable Scheduler
        </h2>
        <p className="text-gray-400 mt-2">Generate, inspect, drag-and-drop edit, and export college timetables.</p>
      </div>

      {isAdminOrHod && (
        <div className="bg-gray-800 rounded-xl p-6 shadow-xl border border-gray-700 flex flex-wrap gap-4 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-sm font-medium text-gray-400 mb-2">Semester</label>
            <select
              className="w-full bg-gray-900 text-white rounded p-2 border border-gray-700"
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
            >
              <option value="">Select Semester...</option>
              {semesters.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-sm font-medium text-gray-400 mb-2">Primary Division</label>
            <select
              className="w-full bg-gray-900 text-white rounded p-2 border border-gray-700"
              value={selectedDivision}
              onChange={(e) => setSelectedDivision(e.target.value)}
            >
              <option value="">Select Division...</option>
              {divisions.map((d) => (
                <option key={d._id} value={d._id}>{d.name}</option>
              ))}
            </select>
            {divisions.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {divisions
                  .filter((d) => d._id !== selectedDivision)
                  .map((d) => {
                    const checked = extraDivisions.includes(d._id);
                    return (
                      <label
                        key={d._id}
                        className="inline-flex items-center space-x-1.5 text-xs text-gray-300 bg-gray-900/70 px-2 py-1 rounded border border-gray-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setExtraDivisions((prev) =>
                              e.target.checked ? [...prev, d._id] : prev.filter((id) => id !== d._id)
                            );
                          }}
                        />
                        <span>+ {d.name}</span>
                      </label>
                    );
                  })}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleGenerate}
              disabled={isGenerating || isMoving}
              className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium px-6 py-2 rounded transition-colors flex items-center"
            >
              {isGenerating ? <Clock className="animate-spin mr-2" /> : <Play className="mr-2 w-4 h-4" />}
              {isGenerating
                ? generateProgress?.progress > 0
                  ? `Generating... (${generateProgress.progress}%)`
                  : 'Generating...'
                : 'Generate Timetable'}
            </button>
            {isGenerating && (
              <button
                type="button"
                onClick={handleCancelGenerate}
                className="bg-slate-700 hover:bg-red-600 text-slate-200 hover:text-white font-medium px-3 py-2 rounded transition-colors text-sm"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {result && result.status === 'REJECTED' && result.rejectionReason && (
        <div role="alert" className="bg-red-950/60 border border-red-700/60 rounded-xl p-4 text-red-200 text-sm">
          <strong className="font-bold">Timetable Rejected:</strong> {result.rejectionReason}
        </div>
      )}

      {conflictStale && result?.timetableId && (
        <div role="alert" className="bg-amber-900/40 border border-amber-600/50 rounded-xl p-4 text-amber-200 flex items-center justify-between">
          <span>This timetable was modified elsewhere (version conflict). Reload the latest version to continue.</span>
          <button
            onClick={() => loadTimetableById(result.timetableId)}
            className="inline-flex items-center space-x-1.5 bg-amber-600 hover:bg-amber-500 text-white px-4 py-1.5 rounded-lg text-sm font-semibold"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload Latest</span>
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-900/30 border border-red-800 rounded p-4 text-red-200">
          <h3 className="font-bold flex items-center">
            <AlertCircle className="mr-2 w-5 h-5" /> Error
          </h3>
          <p>{error.message || 'An error occurred during generation.'}</p>
          {error.diagnostics && error.diagnostics.length > 0 && (
            <ul className="list-disc ml-6 mt-2">
              {error.diagnostics.map((d, i) => (
                <li key={i}>
                  {d.message} ({d.code})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {result && result.status === 'INFEASIBLE' && (
        <div className="bg-yellow-900/30 border border-yellow-800 rounded p-4 text-yellow-200">
          <h3 className="font-bold flex items-center mb-2">Timetable cannot be generated (INFEASIBLE)</h3>
          <ul className="list-disc ml-6">
            {result.diagnostics?.map((d, i) => (
              <li key={i}>
                <strong>{d.code}</strong>: {d.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {result &&
        [
          'OPTIMAL',
          'FEASIBLE',
          'DRAFT',
          'GENERATED',
          'VALIDATED',
          'APPROVAL_REQUESTED',
          'APPROVED',
          'PUBLISHED',
          'ARCHIVED',
          'REJECTED',
        ].includes(result.status) && (
          <div
            className={`border rounded p-4 ${
              ['OPTIMAL', 'PUBLISHED', 'APPROVED'].includes(result.status)
                ? 'bg-green-900/20 border-green-800 text-green-200'
                : result.status === 'REJECTED'
                  ? 'bg-red-900/20 border-red-800 text-red-200'
                  : 'bg-blue-900/20 border-blue-800 text-blue-200'
            }`}
          >
            <div className="flex flex-wrap justify-between items-start gap-4">
              <div>
                <h3 className="font-bold flex items-center text-lg mb-2">
                  <CheckCircle className="mr-2 w-5 h-5" />
                  Timetable ({result.status})
                </h3>
                <div className="flex flex-wrap gap-6 text-sm opacity-90 mt-2">
                  <div>
                    <strong>Quality Score:</strong> {result.qualityScore || result.statistics?.objectiveValue || 0}
                  </div>
                  {result.timetableId && (
                    <div>
                      <strong>Timetable ID:</strong> {result.timetableId}
                    </div>
                  )}
                  {result.version !== undefined && (
                    <div>
                      <strong>Version:</strong> {result.version}
                    </div>
                  )}
                </div>
                {result.rejectionReason && (
                  <div className="mt-2 text-red-300">
                    <strong>Rejection Reason:</strong> {result.rejectionReason}
                  </div>
                )}
              </div>

              {/* ACTION BAR */}
              <div className="flex flex-wrap gap-2">
                {isAdminOrHod &&
                  ['DRAFT', 'VALIDATED', 'REJECTED', 'GENERATED', 'OPTIMAL', 'FEASIBLE'].includes(result.status) && (
                    <button
                      onClick={async () => {
                        try {
                          const res = await schedulerApi.requestApproval(result.timetableId, result.version);
                          setResult({ ...result, status: res.status, version: res.version });
                          toast.success('Approval requested');
                        } catch (e) {
                          handleApiConflictOrError(e, 'Approval request failed');
                        }
                      }}
                      className="bg-yellow-600 hover:bg-yellow-500 text-white px-4 py-2 rounded text-sm font-bold"
                    >
                      Request Approval
                    </button>
                  )}
                {isAdminOrHod && result.status === 'APPROVAL_REQUESTED' && (
                  <>
                    <button
                      onClick={async () => {
                        try {
                          const res = await schedulerApi.approveTimetable(result.timetableId, result.version);
                          setResult(normalizeTimetableResponse(res));
                          toast.success('Approved successfully');
                        } catch (e) {
                          handleApiConflictOrError(e, 'Approval failed');
                        }
                      }}
                      className="bg-green-600 hover:bg-green-500 text-white px-4 py-2 rounded text-sm font-bold shadow shadow-green-900/50"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => setRejectModalOpen(true)}
                      className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded text-sm font-bold shadow shadow-red-900/50"
                    >
                      Reject
                    </button>
                  </>
                )}
                {isAdmin && result.status === 'APPROVED' && (
                  <button
                    onClick={async () => {
                      try {
                        const res = await schedulerApi.publishTimetable(result.timetableId, result.version);
                        setResult({ ...result, status: res.status, version: res.version });
                        toast.success('Published successfully');
                      } catch (e) {
                        handleApiConflictOrError(e, 'Publish failed');
                      }
                    }}
                    className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-2 rounded text-sm font-bold"
                  >
                    Publish
                  </button>
                )}
                {isAdminOrHod && result.status === 'PUBLISHED' && (
                  <button
                    onClick={async () => {
                      try {
                        const res = await schedulerApi.createDraft(result.timetableId);
                        setResult(normalizeTimetableResponse(res));
                        toast.success('New draft created');
                      } catch (e) {
                        handleApiConflictOrError(e, 'Draft creation failed');
                      }
                    }}
                    className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded text-sm font-bold"
                  >
                    Create New Draft
                  </button>
                )}
                {isAdminOrHod && result.timetableId && (
                  <button
                    onClick={async () => {
                      try {
                        const logs = await schedulerApi.getAuditLogs(result.timetableId);
                        setAuditLogs(Array.isArray(logs) ? logs : []);
                      } catch (e) {
                        toast.error(e.message || 'Failed to fetch audit logs');
                      }
                    }}
                    className="bg-gray-700 hover:bg-gray-600 border border-gray-600 text-white px-4 py-2 rounded text-sm font-bold"
                  >
                    View Audit Log
                  </button>
                )}
                {result.timetableId && (
                  <div className="relative group inline-block">
                    <button className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded text-sm font-bold flex items-center">
                      Export
                    </button>
                    <div className="absolute hidden group-hover:block bg-gray-800 border border-gray-600 right-0 mt-1 rounded w-32 shadow-xl z-50">
                      <button
                        onClick={() => schedulerApi.downloadTimetableCsv(result.timetableId, exportQuery)}
                        className="block w-full text-left px-4 py-2 text-sm text-white hover:bg-gray-700"
                      >
                        CSV
                      </button>
                      <button
                        onClick={() => schedulerApi.downloadTimetablePdf(result.timetableId, exportQuery)}
                        className="block w-full text-left px-4 py-2 text-sm text-white hover:bg-gray-700"
                      >
                        PDF
                      </button>
                    </div>
                  </div>
                )}
                {isAdminOrHod && result.timetableId && (
                  <button
                    onClick={async () => {
                      try {
                        const data = await schedulerApi.getTimetableAnalytics(result.timetableId);
                        setAnalyticsData(data);
                        setShowAnalytics(true);
                      } catch (e) {
                        toast.error(e.message || 'Failed to fetch analytics');
                      }
                    }}
                    className="bg-teal-600 hover:bg-teal-500 text-white px-4 py-2 rounded text-sm font-bold"
                  >
                    Analytics
                  </button>
                )}
              </div>
            </div>

            {/* View Switcher (Division / Faculty / Room) */}
            {result.timetable?.length > 0 && (
              <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">View By:</span>
                {['division', 'faculty', 'room'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setViewMode(mode);
                      setViewEntityId('');
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors ${
                      viewMode === mode
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
                <select
                  aria-label="Filter view entity"
                  value={viewEntityId}
                  onChange={(e) => setViewEntityId(e.target.value)}
                  className="bg-slate-900 border border-slate-700 text-white text-xs rounded-lg px-3 py-1.5"
                >
                  <option value="">All ({viewMode}s)</option>
                  {viewEntities.map((ent) => (
                    <option key={ent._id} value={ent._id}>
                      {ent.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

      {renderGrid()}

      {/* Keyboard Accessible Move Modal */}
      {keyboardMoveSession && effectiveConfig && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Move Session</h3>
            <div>
              <label htmlFor="kb-day" className="block text-xs text-slate-400 mb-1">Target Day</label>
              <select
                id="kb-day"
                value={kbTargetDay}
                onChange={(e) => setKbTargetDay(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              >
                {effectiveConfig.workingDays.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="kb-period" className="block text-xs text-slate-400 mb-1">Target Start Period</label>
              <select
                id="kb-period"
                value={kbTargetPeriod}
                onChange={(e) => setKbTargetPeriod(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              >
                {effectiveConfig.periods.map((p) => {
                  const pid = p.id || p.name;
                  return (
                    <option key={pid} value={pid}>
                      {p.name} ({p.startTime} - {p.endTime})
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="flex justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setKeyboardMoveSession(null)}
                className="px-4 py-2 text-sm text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await executeMove(keyboardMoveSession.sessionId, kbTargetDay, kbTargetPeriod);
                  if (ok) setKeyboardMoveSession(null);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-semibold"
              >
                Validate & Move
              </button>
            </div>
          </div>
        </div>
      )}

      {showAnalytics && analyticsData && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 border border-gray-600 rounded-xl max-w-4xl w-full max-h-[90vh] overflow-auto p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-white">Timetable Analytics</h2>
              <button onClick={() => setShowAnalytics(false)} className="text-gray-400 hover:text-white">
                &times; Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              <div className="bg-gray-700 p-4 rounded">
                <div className="text-sm text-gray-400">Solver Quality Score</div>
                <div className="text-2xl text-white font-bold">{analyticsData.timetableSummary.qualityScore}</div>
              </div>
              <div className="bg-gray-700 p-4 rounded">
                <div className="text-sm text-gray-400">Total Sessions</div>
                <div className="text-2xl text-white font-bold">{analyticsData.timetableSummary.totalSessions}</div>
              </div>
              <div className="bg-gray-700 p-4 rounded">
                <div className="text-sm text-gray-400">Total Teaching Hours</div>
                <div className="text-2xl text-white font-bold">
                  {analyticsData.timetableSummary.totalTeachingHours.toFixed(1)}
                </div>
              </div>
            </div>

            <h3 className="text-xl font-bold text-white mb-4">Faculty Workload</h3>
            <div className="overflow-x-auto mb-8">
              <table className="w-full text-left text-gray-300">
                <thead className="bg-gray-900">
                  <tr>
                    <th className="p-2">Faculty</th>
                    <th className="p-2">Sessions</th>
                    <th className="p-2">Hours (Weekly)</th>
                    <th className="p-2">Utilization</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsData.facultyWorkload.map((fw) => (
                    <tr key={fw.facultyId} className="border-b border-gray-700">
                      <td className="p-2">{fw.facultyName}</td>
                      <td className="p-2">{fw.sessionCount}</td>
                      <td className="p-2">
                        {fw.weeklyHours.toFixed(1)} / {fw.maxWeeklyHours}
                      </td>
                      <td className="p-2">
                        <div className="flex items-center">
                          <div className="w-full bg-gray-600 h-2 rounded mr-2">
                            <div
                              className="bg-blue-500 h-2 rounded"
                              style={{ width: `${Math.min(100, fw.utilizationPercentage)}%` }}
                            ></div>
                          </div>
                          <span className="text-xs">{fw.utilizationPercentage.toFixed(0)}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="text-xl font-bold text-white mb-4">Resource Utilization</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-gray-300">
                <thead className="bg-gray-900">
                  <tr>
                    <th className="p-2">Resource</th>
                    <th className="p-2">Occupied Periods</th>
                    <th className="p-2">Available Periods</th>
                    <th className="p-2">Utilization</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsData.resourceUtilization.map((ru) => (
                    <tr key={ru.resourceId} className="border-b border-gray-700">
                      <td className="p-2">{ru.resourceName}</td>
                      <td className="p-2">{ru.occupiedPeriods}</td>
                      <td className="p-2">{ru.availablePeriods}</td>
                      <td className="p-2">
                        <div className="flex items-center">
                          <div className="w-full bg-gray-600 h-2 rounded mr-2">
                            <div
                              className="bg-green-500 h-2 rounded"
                              style={{ width: `${Math.min(100, ru.utilizationPercentage)}%` }}
                            ></div>
                          </div>
                          <span className="text-xs">{ru.utilizationPercentage.toFixed(0)}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditLogs && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 border border-gray-600 rounded-xl max-w-2xl w-full max-h-[80vh] overflow-auto p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold text-white">Audit Trail</h2>
              <button onClick={() => setAuditLogs(null)} className="text-gray-400 hover:text-white">
                &times; Close
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="text-gray-400 text-sm">No audit logs recorded yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {auditLogs.map((l, idx) => (
                  <li key={l._id || idx} className="bg-gray-900/70 border border-gray-700 rounded p-3 flex justify-between">
                    <div>
                      <span className="font-semibold text-indigo-300">{l.action}</span>
                      <span className="text-gray-400 ml-2">
                        ({l.oldStatus || 'NONE'} &rarr; {l.newStatus || 'NONE'})
                      </span>
                    </div>
                    <span className="text-xs text-gray-500">{new Date(l.timestamp).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#0F172A] rounded-2xl w-full max-w-md border border-slate-700/50 shadow-2xl p-6">
            <h3 className="text-xl font-bold text-white mb-4">Reject Timetable</h3>
            <p className="text-slate-400 mb-4">Please provide a reason for rejecting this timetable draft.</p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full bg-[#1E293B] border border-slate-700 rounded-xl p-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 mb-6"
              rows={4}
              placeholder="e.g. Schedule for CSE is unbalanced..."
            />
            <div className="flex justify-end space-x-3">
              <button
                onClick={() => setRejectModalOpen(false)}
                className="px-4 py-2 text-slate-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!rejectReason.trim()) return toast.error('Please enter a reason');
                  try {
                    const res = await schedulerApi.rejectTimetable(result.timetableId, rejectReason, result.version);
                    setResult(normalizeTimetableResponse(res));
                    toast.success('Rejected successfully');
                    setRejectModalOpen(false);
                    setRejectReason('');
                  } catch (e) {
                    handleApiConflictOrError(e, 'Rejection failed');
                  }
                }}
                className="bg-red-600 hover:bg-red-500 text-white px-6 py-2 rounded-lg font-medium shadow-lg shadow-red-500/20"
              >
                Submit Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Scheduler;
