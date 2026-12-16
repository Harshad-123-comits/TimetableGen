import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye, Check, X, GitCompare, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import { schedulerApi } from '../services/schedulerApi';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const Approvals = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedDiff, setSelectedDiff] = useState(null);
  const [loadingDiff, setLoadingDiff] = useState(false);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [conflictBanner, setConflictBanner] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    setConflictBanner(false);
    try {
      const res = await schedulerApi.getTimetables({ status: 'APPROVAL_REQUESTED', limit: 25 });
      setItems(Array.isArray(res) ? res : res?.items || []);
    } catch (err) {
      setError(err?.message || 'Failed to load approval queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const openReview = async (ttId) => {
    setLoadingDiff(true);
    try {
      const diffData = await schedulerApi.getReviewDiff(ttId);
      setSelectedDiff(diffData);
    } catch (err) {
      toast.error(err?.message || 'Failed to load comparison diff');
    } finally {
      setLoadingDiff(false);
    }
  };

  const handleApprove = async (tt) => {
    try {
      await schedulerApi.approveTimetable(tt._id, tt.version);
      toast.success('Timetable approved!');
      setSelectedDiff(null);
      await loadQueue();
    } catch (err) {
      if (err?.status === 409) {
        setConflictBanner(true);
        toast.error('Timetable changed concurrently. Reloading...');
      } else {
        toast.error(err?.message || 'Approval failed');
      }
    }
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      toast.error('Rejection reason is mandatory');
      return;
    }
    try {
      await schedulerApi.rejectTimetable(rejectTarget._id, rejectReason, rejectTarget.version);
      toast.success('Timetable rejected with feedback');
      setRejectTarget(null);
      setRejectReason('');
      setSelectedDiff(null);
      await loadQueue();
    } catch (err) {
      if (err?.status === 409) {
        setConflictBanner(true);
        toast.error('Timetable changed concurrently. Reloading...');
      } else {
        toast.error(err?.message || 'Rejection failed');
      }
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <CheckCircle2 className="w-7 h-7 text-amber-400" aria-hidden="true" />
          <span>Approvals Queue</span>
        </h2>
        <p className="text-slate-400 text-sm mt-1">
          Compare pending timetable requests side-by-side with the previous published version before approving or rejecting.
        </p>
      </div>

      {conflictBanner && (
        <div role="alert" className="flex items-center justify-between bg-amber-500/15 border border-amber-500/40 rounded-xl p-4 text-amber-200 text-sm">
          <span>Timetable changed while you were reviewing it. Reload to get the latest version.</span>
          <button
            type="button"
            onClick={loadQueue}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs"
          >
            Reload
          </button>
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading approval requests..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadQueue} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No pending approvals"
          description="There are no timetables awaiting approval right now."
          action={
            <Link to="/timetables" className="text-indigo-400 hover:underline text-sm font-medium">
              Browse all timetables
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {items.map((tt) => (
            <div
              key={tt._id}
              className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <h3 className="text-base font-semibold text-white">
                  {tt.academicContext?.departmentId?.name || 'Department'} —{' '}
                  {tt.academicContext?.semesterId?.name || 'Semester'} (v{tt.version ?? 1})
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Divisions: {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'} ·{' '}
                  {(tt.entries || []).length} session(s)
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openReview(tt._id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 text-xs font-semibold"
                >
                  <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Compare & Review</span>
                </button>
                <Link
                  to={`/scheduler?id=${tt._id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Grid</span>
                </Link>
                <button
                  type="button"
                  onClick={() => handleApprove(tt)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setRejectTarget(tt); setRejectReason(''); }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-300 text-xs font-semibold"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Side-by-side Diff Panel */}
      {loadingDiff && <LoadingState label="Comparing against previous published version..." />}
      {selectedDiff && !loadingDiff && (
        <div className="bg-[#0F172A] border border-indigo-500/40 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-white">
                Side-by-Side Comparison (Proposed v{selectedDiff.timetable?.version} vs{' '}
                {selectedDiff.previousTimetable
                  ? `Published v${selectedDiff.previousTimetable.version}`
                  : 'No Previous Published Version'})
              </h3>
              <p className="text-xs text-slate-400">
                {selectedDiff.diff?.filter((d) => d.changeType !== 'UNCHANGED').length || 0} change(s) out of{' '}
                {selectedDiff.diff?.length || 0} session(s)
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleApprove(selectedDiff.timetable)}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Approve v{selectedDiff.timetable?.version}</span>
              </button>
              <button
                type="button"
                onClick={() => { setRejectTarget(selectedDiff.timetable); setRejectReason(''); }}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reject</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="py-2 px-3">Subject</th>
                  <th className="py-2 px-3">Change</th>
                  <th className="py-2 px-3">Previous Published</th>
                  <th className="py-2 px-3">Proposed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {(selectedDiff.diff || []).map((row) => (
                  <tr key={row.sessionId}>
                    <td className="py-2 px-3 text-white font-medium">{row.subjectName}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          row.changeType === 'MOVED'
                            ? 'bg-amber-500/20 text-amber-300'
                            : row.changeType === 'ADDED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : row.changeType === 'REMOVED'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {row.changeType}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-400">{row.before}</td>
                    <td className="py-2 px-3 text-slate-200">{row.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-red-300">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              <h3 className="text-lg font-bold text-white">Reject Timetable v{rejectTarget.version}</h3>
            </div>
            <p className="text-xs text-slate-400">
              A rejection reason is required. It will be shown to the editor and recorded in the audit trail.
            </p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              aria-label="Rejection reason"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-sm"
              placeholder="Explain what needs to change..."
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 text-slate-400 hover:text-white text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReject}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-semibold"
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

export default Approvals;
