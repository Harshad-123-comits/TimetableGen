import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { GitBranch, Check, X, Play, AlertTriangle, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { schedulerApi } from '../services/schedulerApi';
import { useAuth } from '../context/AuthContext';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const ImpactReport = () => {
  const { role } = useAuth();
  const isAdmin = role === 'ADMIN';
  const [searchParams] = useSearchParams();
  const sourceTimetableId = searchParams.get('timetableId') || '';

  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await schedulerApi.listImpactReports();
      setReports(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err?.message || 'Failed to load impact reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleCompute = async () => {
    if (!sourceTimetableId) return;
    setComputing(true);
    try {
      const res = await schedulerApi.computeImpact({ timetableId: sourceTimetableId });
      if (!res.hasImpact) {
        toast.success(res.message || 'No other timetables impacted.');
      } else {
        toast.success('Impact report generated and affected HODs notified.');
      }
      await loadReports();
    } catch (err) {
      toast.error(err?.message || 'Failed to compute impact');
    } finally {
      setComputing(false);
    }
  };

  const handleApproveDept = async (reportId, departmentId) => {
    try {
      await schedulerApi.approveImpact(reportId, departmentId);
      toast.success('Department impact approved!');
      await loadReports();
    } catch (err) {
      toast.error(err?.message || 'Failed to approve impact');
    }
  };

  const handleReject = async (reportId) => {
    try {
      await schedulerApi.rejectImpact(reportId, 'Rejected by reviewer');
      toast.success('Impact report rejected');
      await loadReports();
    } catch (err) {
      toast.error(err?.message || 'Failed to reject impact');
    }
  };

  const handleApply = async (reportId) => {
    try {
      await schedulerApi.applyImpact(reportId);
      toast.success('Created draft v+1 versions for affected timetables!');
      await loadReports();
    } catch (err) {
      toast.error(err?.message || 'Failed to apply impact report');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <GitBranch className="w-7 h-7 text-amber-400" aria-hidden="true" />
            <span>Cross-Timetable Impact Report</span>
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Minimal-disruption adjustments when a schedule update conflicts with other published timetables. Nothing applies until each affected HOD approves.
          </p>
        </div>

        {sourceTimetableId && (
          <button
            type="button"
            onClick={handleCompute}
            disabled={computing}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{computing ? 'Computing...' : 'Compute Impact for Timetable'}</span>
          </button>
        )}
      </div>

      {loading ? (
        <LoadingState label="Loading impact reports..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadReports} />
      ) : reports.length === 0 ? (
        <EmptyState
          title="No impact reports"
          description="Cross-department conflicts appear here when an update requires moving sessions in another published timetable."
        />
      ) : (
        <div className="space-y-5">
          {reports.map((rep) => (
            <div key={rep._id} className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-white">Impact Report</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        rep.status === 'APPLIED'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : rep.status === 'READY_TO_APPLY'
                            ? 'bg-green-500/15 text-green-300 border-green-500/30'
                            : rep.status === 'REJECTED'
                              ? 'bg-red-500/15 text-red-300 border-red-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{rep.reason}</p>
                </div>

                <div className="flex gap-2">
                  {isAdmin && rep.status === 'READY_TO_APPLY' && (
                    <button
                      type="button"
                      onClick={() => handleApply(rep._id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>Apply & Create Draft v+1 Versions</span>
                    </button>
                  )}
                  {rep.status === 'PENDING_HOD_APPROVALS' && (
                    <button
                      type="button"
                      onClick={() => handleReject(rep._id)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-300 text-xs font-semibold"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {(rep.affectedTimetables || []).map((aff, idx) => (
                  <div key={idx} className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-white">
                          {aff.departmentName || 'Department'} (Published v{aff.sourceVersion})
                        </span>
                        <span className="ml-2 text-xs text-slate-400">
                          {aff.movedSessions?.length || 0} moved session(s)
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {aff.hodApproved ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            HOD Approved
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              Awaiting HOD
                            </span>
                            {rep.status === 'PENDING_HOD_APPROVALS' && (
                              <button
                                type="button"
                                onClick={() => handleApproveDept(rep._id, aff.departmentId)}
                                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                              >
                                Approve Department Impact
                              </button>
                            )}
                          </>
                        )}
                        {aff.createdDraftTimetableId && (
                          <Link
                            to={`/scheduler?id=${aff.createdDraftTimetableId}`}
                            className="px-3 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 text-xs font-semibold"
                          >
                            Open Draft v+1
                          </Link>
                        )}
                      </div>
                    </div>

                    {aff.movedSessions?.length > 0 && (
                      <table className="w-full text-left text-xs">
                        <thead className="text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="py-1.5 pr-3">Subject</th>
                            <th className="py-1.5 pr-3">Current</th>
                            <th className="py-1.5 pr-3">Proposed</th>
                            <th className="py-1.5">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {aff.movedSessions.map((ms) => (
                            <tr key={ms.sessionId}>
                              <td className="py-1.5 pr-3 text-white">{ms.subjectName}</td>
                              <td className="py-1.5 pr-3 text-red-300">{ms.before}</td>
                              <td className="py-1.5 pr-3 text-emerald-300">{ms.after}</td>
                              <td className="py-1.5 text-slate-400">{ms.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ImpactReport;
