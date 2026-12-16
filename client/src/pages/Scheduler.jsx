import React, { useState, useEffect } from 'react';
import { schedulerApi } from '../services/schedulerApi';
import { configApi, academicApi, subjectApi, facultyApi, resourceApi } from '../services/entityApi';
import { Calendar, Play, AlertCircle, CheckCircle, Clock } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { DraggableSession } from '../components/Scheduler/DraggableSession';
import { DroppableCell } from '../components/Scheduler/DroppableCell';
import toast from 'react-hot-toast';

const Scheduler = () => {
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
  const [isMoving, setIsMoving] = useState(false);
  const [result, setResult] = useState(null);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [auditLogs, setAuditLogs] = useState(null);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [error, setError] = useState(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );

  useEffect(() => {
    fetchData();
  }, []);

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

  const handleGenerate = async () => {
    const divisionIds = Array.from(
      new Set([selectedDivision, ...extraDivisions].filter(Boolean))
    );
    if (!selectedSemester || divisionIds.length === 0) {
      const msg = 'Please select Semester and Division';
      toast.error(msg);
      setError({ message: msg });
      return;
    }

    setIsGenerating(true);
    setResult(null);
    setError(null);

    const context = {
      semesterId: selectedSemester,
      divisionIds,
    };

    try {
      const data = await schedulerApi.generateTimetable(context);
      setResult(data);
    } catch (err) {
      setError(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    if (!over || !result || !result.timetableId) return;

    const sessionId = active.data.current.sessionId;
    const targetDay = over.data.current.day;
    const targetStartPeriodId = over.data.current.periodId;

    if (active.data.current.day === targetDay && active.data.current.startPeriodId === targetStartPeriodId) {
      return; // No change
    }

    setIsMoving(true);
    setError(null);

    try {
      const moveData = {
        timetableId: result.timetableId,
        sessionId,
        targetDay,
        targetStartPeriodId,
        expectedVersion: result.version
      };

      // 1. Validate
      const validation = await schedulerApi.validateMove(moveData);
      
      if (!validation.isValid) {
        setError({ message: 'Invalid Move', diagnostics: validation.diagnostics });
        setIsMoving(false);
        return;
      }

      // 2. Persist
      const updatedTimetable = await schedulerApi.moveTimetable(result.timetableId, moveData);
      
      // 3. Update UI
      setResult({
        ...result,
        status: updatedTimetable.status,
        version: updatedTimetable.version,
        timetable: updatedTimetable.entries
      });

    } catch (err) {
      setError({ message: err.message || 'Move failed', diagnostics: err.diagnostics });
    } finally {
      setIsMoving(false);
    }
  };

  const renderGrid = () => {
    if (!result || !result.timetable || result.timetable.length === 0 || !config) return null;
    
    const days = config.workingDays || [];
    const periods = config.periods.filter(p => p.type === 'TEACHING') || [];
    
    return (
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <div className="relative overflow-x-auto mt-8">
          {isMoving && (
            <div className="absolute inset-0 bg-gray-900/50 z-50 flex items-center justify-center">
              <div className="bg-gray-800 p-4 rounded shadow text-blue-400 flex items-center font-bold">
                <Clock className="animate-spin mr-2" /> Validating move...
              </div>
            </div>
          )}
          <table className="w-full text-left border-collapse border border-gray-700">
            <thead>
              <tr>
                <th className="border border-gray-700 bg-gray-800 p-3">Day / Period</th>
                {periods.map(p => (
                  <th key={p.id || p.name} className="border border-gray-700 bg-gray-800 p-3">
                    {p.name}<br/><span className="text-xs text-gray-400">{p.startTime} - {p.endTime}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map(day => (
                <tr key={day}>
                  <td className="border border-gray-700 bg-gray-800 font-bold p-3 w-32">{day}</td>
                  {periods.map((p) => {
                    const cellId = `${day}-${p.id || p.name}`;
                    const cellEntries = result.timetable.filter(e => e.day === day && e.startPeriodId === (p.id || p.name));
                    const spanEntry = result.timetable.find(e => e.day === day && e.periodIds.includes(p.id || p.name) && e.startPeriodId !== (p.id || p.name));
                    
                    if (spanEntry) return null; // Covered by colSpan

                    if (cellEntries.length === 0) {
                      return (
                        <DroppableCell key={cellId} id={cellId} day={day} periodId={p.id || p.name}>
                          {null}
                        </DroppableCell>
                      );
                    }

                    return (
                      <DroppableCell 
                        key={cellId} 
                        id={cellId} 
                        day={day} 
                        periodId={p.id || p.name} 
                        colSpan={cellEntries[0].periodIds.length}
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

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center">
          <Calendar className="mr-3 text-blue-500" /> Timetable Scheduler
        </h2>
        <p className="text-gray-400 mt-2">Generate and view optimized college timetables.</p>
      </div>

      <div className="bg-gray-800 rounded-xl p-6 shadow-xl border border-gray-700 flex gap-4 items-end">
        <div className="flex-1">
          <label className="block text-sm font-medium text-gray-400 mb-2">Semester</label>
          <select 
            className="w-full bg-gray-900 text-white rounded p-2 border border-gray-700"
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
          >
            <option value="">Select Semester...</option>
            {semesters.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-sm font-medium text-gray-400 mb-2">Primary Division</label>
          <select 
            className="w-full bg-gray-900 text-white rounded p-2 border border-gray-700"
            value={selectedDivision}
            onChange={(e) => setSelectedDivision(e.target.value)}
          >
            <option value="">Select Division...</option>
            {divisions.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}
          </select>
          {divisions.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {divisions
                .filter((d) => d._id !== selectedDivision)
                .map((d) => {
                  const checked = extraDivisions.includes(d._id);
                  return (
                    <label key={d._id} className="inline-flex items-center space-x-1.5 text-xs text-gray-300 bg-gray-900/70 px-2 py-1 rounded border border-gray-700 cursor-pointer">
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
        <div>
          <button 
            onClick={handleGenerate}
            disabled={isGenerating || isMoving}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium px-6 py-2 rounded transition-colors flex items-center"
          >
            {isGenerating ? <Clock className="animate-spin mr-2" /> : <Play className="mr-2 w-4 h-4" />}
            {isGenerating ? 'Generating...' : 'Generate Timetable'}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-800 rounded p-4 text-red-200">
          <h3 className="font-bold flex items-center"><AlertCircle className="mr-2 w-5 h-5"/> Error</h3>
          <p>{error.message || 'An error occurred during generation.'}</p>
          {error.diagnostics && error.diagnostics.length > 0 && (
            <ul className="list-disc ml-6 mt-2">
              {error.diagnostics.map((d, i) => (
                <li key={i}>{d.message} ({d.code})</li>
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
              <li key={i}><strong>{d.code}</strong>: {d.message}</li>
            ))}
          </ul>
        </div>
      )}

      {result && ['OPTIMAL', 'FEASIBLE', 'DRAFT', 'GENERATED', 'VALIDATED', 'APPROVAL_REQUESTED', 'APPROVED', 'PUBLISHED', 'ARCHIVED', 'REJECTED'].includes(result.status) && (
        <div className={`border rounded p-4 ${['OPTIMAL', 'PUBLISHED', 'APPROVED'].includes(result.status) ? 'bg-green-900/20 border-green-800 text-green-200' : result.status === 'REJECTED' ? 'bg-red-900/20 border-red-800 text-red-200' : 'bg-blue-900/20 border-blue-800 text-blue-200'}`}>
          <div className="flex justify-between items-start">
            <div>
              <h3 className="font-bold flex items-center text-lg mb-2">
                <CheckCircle className="mr-2 w-5 h-5" /> 
                Timetable ({result.status})
              </h3>
              <div className="flex gap-6 text-sm opacity-90 mt-2">
                <div><strong>Quality Score:</strong> {result.qualityScore || result.statistics?.objectiveValue || 0}</div>
                {result.timetableId && <div><strong>Timetable ID:</strong> {result.timetableId}</div>}
                {result.version !== undefined && <div><strong>Version:</strong> {result.version}</div>}
              </div>
              {result.rejectionReason && (
                <div className="mt-2 text-red-300"><strong>Rejection Reason:</strong> {result.rejectionReason}</div>
              )}
            </div>
            
            {/* ACTION BAR */}
            <div className="flex gap-2">
              {['DRAFT', 'VALIDATED', 'REJECTED', 'GENERATED', 'OPTIMAL', 'FEASIBLE'].includes(result.status) && (
                <button onClick={async () => {
                  try {
                    const res = await schedulerApi.requestApproval(result.timetableId);
                    setResult({...result, status: res.status});
                  } catch (e) { setError({message: 'Approval request failed', diagnostics: e.diagnostics || [{message: e.message}]}); }
                }} className="bg-yellow-600 hover:bg-yellow-500 text-white px-4 py-2 rounded text-sm font-bold">
                  Request Approval
                </button>
              )}
              {result.status === 'APPROVAL_REQUESTED' && (
                <>
                  <button onClick={async () => {
                    try {
                      const res = await schedulerApi.approveTimetable(result.timetableId);
                      setResult(res);
                      toast.success('Approved successfully');
                    } catch (e) { toast.error('Approval failed: ' + (e.diagnostics?.[0]?.message || e.message)); }
                  }} className="bg-green-600 hover:bg-green-500 text-white px-4 py-2 rounded text-sm font-bold shadow shadow-green-900/50">
                    Approve
                  </button>
                  <button onClick={() => setRejectModalOpen(true)} className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded text-sm font-bold shadow shadow-red-900/50">
                    Reject
                  </button>
                </>
              )}
              {result.status === 'APPROVED' && (
                <button onClick={async () => {
                  try {
                    const res = await schedulerApi.publishTimetable(result.timetableId);
                    setResult({...result, status: res.status});
                  } catch (e) { setError({message: 'Publish failed', diagnostics: e.diagnostics || [{message: e.message}]}); }
                }} className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-2 rounded text-sm font-bold">
                  Publish
                </button>
              )}
              {result.status === 'PUBLISHED' && (
                <button onClick={async () => {
                  try {
                    const res = await schedulerApi.createDraft(result.timetableId);
                    setResult({...result, status: res.status, timetableId: res._id, version: res.version, timetable: res.entries});
                  } catch (e) { setError({message: 'Draft creation failed', diagnostics: e.diagnostics || [{message: e.message}]}); }
                }} className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded text-sm font-bold">
                  Create New Draft
                </button>
              )}
                <button onClick={async () => {
                  try {
                    const logs = await schedulerApi.getAuditLogs(result.timetableId);
                    setAuditLogs(Array.isArray(logs) ? logs : []);
                  } catch (e) { toast.error(e.message || 'Failed to fetch audit logs'); }
                }} className="bg-gray-700 hover:bg-gray-600 border border-gray-600 text-white px-4 py-2 rounded text-sm font-bold">
                  View Audit Log
                </button>
                <div className="relative group inline-block">
                  <button className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded text-sm font-bold flex items-center">
                    Export
                  </button>
                  <div className="absolute hidden group-hover:block bg-gray-800 border border-gray-600 right-0 mt-1 rounded w-32 shadow-xl z-50">
                    <button onClick={() => schedulerApi.downloadTimetableCsv(result.timetableId)} className="block w-full text-left px-4 py-2 text-sm text-white hover:bg-gray-700">CSV</button>
                    <button onClick={() => schedulerApi.downloadTimetablePdf(result.timetableId)} className="block w-full text-left px-4 py-2 text-sm text-white hover:bg-gray-700">PDF</button>
                  </div>
                </div>
                <button onClick={async () => {
                  try {
                    const data = await schedulerApi.getTimetableAnalytics(result.timetableId);
                    setAnalyticsData(data);
                    setShowAnalytics(true);
                  } catch (e) { toast.error(e.message || 'Failed to fetch analytics'); }
                }} className="bg-teal-600 hover:bg-teal-500 text-white px-4 py-2 rounded text-sm font-bold">
                  Analytics
                </button>
            </div>
          </div>
        </div>
      )}

      {renderGrid()}
      
      {showAnalytics && analyticsData && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 border border-gray-600 rounded-xl max-w-4xl w-full max-h-[90vh] overflow-auto p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-white">Timetable Analytics</h2>
              <button onClick={() => setShowAnalytics(false)} className="text-gray-400 hover:text-white">&times; Close</button>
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
                <div className="text-2xl text-white font-bold">{analyticsData.timetableSummary.totalTeachingHours.toFixed(1)}</div>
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
                  {analyticsData.facultyWorkload.map(fw => (
                    <tr key={fw.facultyId} className="border-b border-gray-700">
                      <td className="p-2">{fw.facultyName}</td>
                      <td className="p-2">{fw.sessionCount}</td>
                      <td className="p-2">{fw.weeklyHours.toFixed(1)} / {fw.maxWeeklyHours}</td>
                      <td className="p-2">
                        <div className="flex items-center">
                          <div className="w-full bg-gray-600 h-2 rounded mr-2">
                            <div className="bg-blue-500 h-2 rounded" style={{ width: `${Math.min(100, fw.utilizationPercentage)}%` }}></div>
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
                  {analyticsData.resourceUtilization.map(ru => (
                    <tr key={ru.resourceId} className="border-b border-gray-700">
                      <td className="p-2">{ru.resourceName}</td>
                      <td className="p-2">{ru.occupiedPeriods}</td>
                      <td className="p-2">{ru.availablePeriods}</td>
                      <td className="p-2">
                        <div className="flex items-center">
                          <div className="w-full bg-gray-600 h-2 rounded mr-2">
                            <div className="bg-green-500 h-2 rounded" style={{ width: `${Math.min(100, ru.utilizationPercentage)}%` }}></div>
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
              <button onClick={() => setAuditLogs(null)} className="text-gray-400 hover:text-white">&times; Close</button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="text-gray-400 text-sm">No audit logs recorded yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {auditLogs.map((l, idx) => (
                  <li key={l._id || idx} className="bg-gray-900/70 border border-gray-700 rounded p-3 flex justify-between">
                    <div>
                      <span className="font-semibold text-indigo-300">{l.action}</span>
                      <span className="text-gray-400 ml-2">({l.oldStatus || 'NONE'} &rarr; {l.newStatus || 'NONE'})</span>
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
                    const res = await schedulerApi.rejectTimetable(result.timetableId, rejectReason);
                    setResult(res);
                    toast.success('Rejected successfully');
                    setRejectModalOpen(false);
                    setRejectReason('');
                  } catch (e) { toast.error('Rejection failed: ' + (e.diagnostics?.[0]?.message || e.message)); }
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
