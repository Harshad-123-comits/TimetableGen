import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Eye, GitCompare, History, Check, X, Send, UploadCloud, Copy, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { schedulerApi } from '../services/schedulerApi';
import { academicApi } from '../services/entityApi';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  PUBLISHED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  APPROVED: 'bg-green-500/15 text-green-300 border-green-500/30',
  APPROVAL_REQUESTED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  REJECTED: 'bg-red-500/15 text-red-300 border-red-500/30',
  DRAFT: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  OPTIMAL: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  FEASIBLE: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  ARCHIVED: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
  EXTERNAL_FIXED: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
};

const Timetables = () => {
  const { role } = useAuth();
  const navigate = useNavigate();
  const isAdmin = role === 'ADMIN';
  const isAdminOrHod = role === 'ADMIN' || role === 'HOD';

  const [items, setItems] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Pagination
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [semFilter, setSemFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Modals
  const [auditLogs, setAuditLogs] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [compareIds, setCompareIds] = useState([]);
  const [compareDiff, setCompareDiff] = useState(null);
  const [conflictBanner, setConflictBanner] = useState(false);
  const [publishedSuccess, setPublishedSuccess] = useState(null);
  const [rollbackTarget, setRollbackTarget] = useState(null);

  const loadFilters = useCallback(async () => {
    try {
      const [depts, sems] = await Promise.all([
        academicApi.getDepartments().catch(() => []),
        academicApi.getSemesters().catch(() => []),
      ]);
      setDepartments(Array.isArray(depts) ? depts : []);
      setSemesters(Array.isArray(sems) ? sems : []);
    } catch {
      // ignore
    }
  }, []);

  const loadTimetables = useCallback(async () => {
    setLoading(true);
    try {
      const res = await schedulerApi.getTimetables({
        status: statusFilter,
        department: deptFilter,
        semester: semFilter,
        page,
        limit: 10,
      });
      if (Array.isArray(res)) {
        setItems(res);
        setTotal(res.length);
        setTotalPages(1);
      } else {
        setItems(res.items || []);
        setTotal(res.total || 0);
        setTotalPages(res.totalPages || 1);
      }
      setConflictBanner(false);
    } catch (err) {
      toast.error(err.message || 'Failed to load timetables');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, deptFilter, semFilter, page]);

  useEffect(() => {
    loadFilters();
  }, [loadFilters]);

  useEffect(() => {
    loadTimetables();
  }, [loadTimetables]);

  const handleLifecycleAction = async (fn, successMsg, onSuccess) => {
    try {
      const res = await fn();
      toast.success(successMsg);
      onSuccess?.(res);
      await loadTimetables();
    } catch (err) {
      if (err.status === 409) {
        setConflictBanner(true);
        toast.error('Timetable was modified by another user. Please reload.');
      } else {
        toast.error(err.message || 'Action failed');
      }
    }
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const runCompare = () => {
    if (compareIds.length !== 2) return;
    const [a, b] = compareIds.map((id) => items.find((x) => x._id === id)).filter(Boolean);
    if (!a || !b) return;
    const mapA = new Map((a.entries || []).map((e) => [e.sessionId?.toString(), e]));
    const mapB = new Map((b.entries || []).map((e) => [e.sessionId?.toString(), e]));
    const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
    const diffs = [];
    for (const sid of allKeys) {
      const ea = mapA.get(sid);
      const eb = mapB.get(sid);
      const sigA = ea ? `${ea.day} ${ea.startPeriodId} (${ea.resourceId})` : 'Missing';
      const sigB = eb ? `${eb.day} ${eb.startPeriodId} (${eb.resourceId})` : 'Missing';
      if (sigA !== sigB) {
        diffs.push({ sessionId: sid, before: sigA, after: sigB });
      }
    }
    setCompareDiff({ a, b, diffs });
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center">
            <Calendar className="mr-3 text-indigo-400" /> Timetables
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Browse, compare versions, review audit trails, and manage approval workflows.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {compareIds.length === 2 && (
            <button
              onClick={runCompare}
              className="flex items-center space-x-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold px-4 py-2 rounded-xl"
            >
              <GitCompare className="w-4 h-4" />
              <span>Compare Selected (2)</span>
            </button>
          )}
          {isAdminOrHod && (
            <button
              onClick={() => navigate('/scheduler')}
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold px-4 py-2 rounded-xl"
            >
              + Generate New
            </button>
          )}
        </div>
      </div>

      {conflictBanner && (
        <div role="alert" className="flex items-center justify-between bg-amber-500/15 border border-amber-500/40 rounded-xl p-4 text-amber-200 text-sm">
          <span>A timetable changed while you were viewing it. Reload to get the latest version.</span>
          <button
            onClick={loadTimetables}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs"
          >
            Reload
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="tt-status-filter" className="block text-xs font-semibold text-slate-400 mb-1">Status</label>
          <select
            id="tt-status-filter"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="">All Statuses</option>
            {['OPTIMAL', 'FEASIBLE', 'DRAFT', 'APPROVAL_REQUESTED', 'APPROVED', 'REJECTED', 'PUBLISHED', 'EXTERNAL_FIXED', 'ARCHIVED'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tt-dept-filter" className="block text-xs font-semibold text-slate-400 mb-1">Department</label>
          <select
            id="tt-dept-filter"
            value={deptFilter}
            onChange={(e) => { setDeptFilter(e.target.value); setPage(1); }}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tt-sem-filter" className="block text-xs font-semibold text-slate-400 mb-1">Semester</label>
          <select
            id="tt-sem-filter"
            value={semFilter}
            onChange={(e) => { setSemFilter(e.target.value); setPage(1); }}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="">All Semesters</option>
            {semesters.map((s) => (
              <option key={s._id} value={s._id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* List */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-400 text-sm">Loading timetables...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-sm">No timetables match your filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950/70 text-xs uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Cmp</th>
                  <th className="px-4 py-3">Context</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Entries</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {items.map((tt) => (
                  <tr key={tt._id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select timetable ${tt._id} for comparison`}
                        checked={compareIds.includes(tt._id)}
                        onChange={() => toggleCompare(tt._id)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">
                        {tt.academicContext?.departmentId?.name || 'Department'} — {tt.academicContext?.semesterId?.name || 'Semester'}
                      </div>
                      <div className="text-xs text-slate-400">
                        Divisions: {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'}
                      </div>
                      {tt.status === 'REJECTED' && tt.rejectionReason && (
                        <div className="text-xs text-red-300 mt-0.5">
                          Rejected: {tt.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_BADGE[tt.status] || 'bg-slate-800 text-slate-300 border-slate-700'}`}>
                        {tt.isFixed || tt.status === 'EXTERNAL_FIXED' ? 'FIXED' : tt.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">v{tt.version ?? 1}</td>
                    <td className="px-4 py-3 text-slate-300">{tt.entries?.length || 0}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button
                          onClick={() => navigate(`/scheduler?id=${tt._id}`)}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/30 text-xs font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Open</span>
                        </button>
                        {isAdminOrHod && (
                          <button
                            onClick={async () => {
                              try {
                                const logs = await schedulerApi.getAuditLogs(tt._id);
                                setAuditLogs(Array.isArray(logs) ? logs : []);
                              } catch (e) {
                                toast.error(e.message || 'Failed to load audit logs');
                              }
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 text-xs font-semibold"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Audit</span>
                          </button>
                        )}
                        {isAdminOrHod && !(tt.isFixed || tt.status === 'EXTERNAL_FIXED') && ['DRAFT', 'VALIDATED'].includes(tt.status) && (
                          <button
                            onClick={() =>
                              handleLifecycleAction(
                                () => schedulerApi.requestApproval(tt._id, tt.version),
                                'Approval requested'
                              )
                            }
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-600/20 text-amber-300 hover:bg-amber-600/30 text-xs font-semibold"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Request Approval</span>
                          </button>
                        )}
                        {isAdminOrHod && tt.status === 'APPROVAL_REQUESTED' && (
                          <>
                            <button
                              onClick={() =>
                                handleLifecycleAction(
                                  () => schedulerApi.approveTimetable(tt._id, tt.version),
                                  'Timetable approved'
                                )
                              }
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-green-600/20 text-green-300 hover:bg-green-600/30 text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              onClick={() => { setRejectTarget(tt); setRejectReason(''); }}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-red-600/20 text-red-300 hover:bg-red-600/30 text-xs font-semibold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        {isAdmin && tt.status === 'APPROVED' && (
                          <button
                            onClick={() =>
                              handleLifecycleAction(
                                () => schedulerApi.publishTimetable(tt._id, tt.version),
                                'Timetable published',
                                (published) => setPublishedSuccess(published || tt)
                              )
                            }
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 text-xs font-semibold"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            <span>Publish</span>
                          </button>
                        )}
                        {isAdminOrHod && tt.status === 'REJECTED' && (
                          <button
                            onClick={() => navigate(`/timetables/weekly/new?step=6&timetableId=${tt._id}`)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/30 text-xs font-semibold"
                          >
                            <span>Edit & Resubmit</span>
                          </button>
                        )}
                        {isAdminOrHod && !(tt.isFixed || tt.status === 'EXTERNAL_FIXED') && ['PUBLISHED', 'APPROVED'].includes(tt.status) && (
                          <button
                            onClick={() =>
                              handleLifecycleAction(
                                () => schedulerApi.createDraft(tt._id),
                                'Draft created'
                              )
                            }
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-blue-600/20 text-blue-300 hover:bg-blue-600/30 text-xs font-semibold"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Create Draft</span>
                          </button>
                        )}
                        {isAdmin && tt.status === 'PUBLISHED' && (
                          <button
                            type="button"
                            onClick={() => setRollbackTarget(tt)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-600/20 text-amber-300 hover:bg-amber-600/30 text-xs font-semibold"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Rollback</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-400">
          <span>Total: {total} timetable(s)</span>
          <div className="flex items-center space-x-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded bg-slate-800 disabled:opacity-40 text-white"
            >
              Prev
            </button>
            <span>Page {page} of {totalPages}</span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded bg-slate-800 disabled:opacity-40 text-white"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Audit Modal */}
      {auditLogs && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-auto p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-white">Audit Trail</h3>
              <button onClick={() => setAuditLogs(null)} className="text-slate-400 hover:text-white">&times; Close</button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="text-slate-400 text-sm">No audit logs found.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {auditLogs.map((l, idx) => (
                  <li key={l._id || idx} className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex justify-between gap-3">
                    <div>
                      <span className="font-semibold text-indigo-300">{l.action}</span>
                      <span className="text-slate-400 ml-2">({l.oldStatus || 'NONE'} &rarr; {l.newStatus || 'NONE'})</span>
                      {l.details?.reason && (
                        <div className="text-xs text-red-300 mt-1">Reason: {l.details.reason}</div>
                      )}
                    </div>
                    <span className="text-xs text-slate-500">{new Date(l.timestamp).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Compare Modal */}
      {compareDiff && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-auto p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-white">
                Version Comparison (v{compareDiff.a.version} vs v{compareDiff.b.version})
              </h3>
              <button onClick={() => setCompareDiff(null)} className="text-slate-400 hover:text-white">&times; Close</button>
            </div>
            {compareDiff.diffs.length === 0 ? (
              <p className="text-emerald-400 text-sm">No schedule differences between these two versions.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Session ID</th>
                    <th className="py-2 pr-3">v{compareDiff.a.version} ({compareDiff.a.status})</th>
                    <th className="py-2">v{compareDiff.b.version} ({compareDiff.b.status})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {compareDiff.diffs.map((d) => (
                    <tr key={d.sessionId}>
                      <td className="py-2 pr-3 text-slate-300 font-mono">{d.sessionId}</td>
                      <td className="py-2 pr-3 text-red-300">{d.before}</td>
                      <td className="py-2 text-emerald-300">{d.after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-white mb-2">Reject Timetable</h3>
            <p className="text-slate-400 text-sm mb-4">Provide a rejection reason for v{rejectTarget.version}.</p>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white text-sm mb-4"
              placeholder="Reason for rejection..."
            />
            <div className="flex justify-end space-x-3">
              <button onClick={() => setRejectTarget(null)} className="px-4 py-2 text-slate-400 hover:text-white text-sm">Cancel</button>
              <button
                onClick={async () => {
                  if (!rejectReason.trim()) return toast.error('Rejection reason is required');
                  await handleLifecycleAction(
                    () => schedulerApi.rejectTimetable(rejectTarget._id, rejectReason, rejectTarget.version),
                    'Timetable rejected'
                  );
                  setRejectTarget(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-sm font-semibold"
              >
                Submit Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish Success Modal */}
      {publishedSuccess && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-xl font-bold text-emerald-300">Timetable Published!</h3>
            <p className="text-sm text-slate-300">
              Version v{publishedSuccess.version ?? 1} is now published. Notifications have been sent to affected faculty and HODs.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => navigate(`/scheduler?id=${publishedSuccess._id}&view=division`)}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Division View
              </button>
              <button
                type="button"
                onClick={() => navigate(`/scheduler?id=${publishedSuccess._id}&view=faculty`)}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Faculty View
              </button>
              <button
                type="button"
                onClick={() => navigate(`/scheduler?id=${publishedSuccess._id}&view=room`)}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                Room View
              </button>
            </div>
            <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-800">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => schedulerApi.downloadTimetableCsv(publishedSuccess._id)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => schedulerApi.downloadTimetablePdf(publishedSuccess._id)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Export PDF
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPublishedSuccess(null)}
                className="px-4 py-1.5 text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(rollbackTarget)}
        title="Rollback Published Timetable"
        message={`Restore the previous archived version for v${rollbackTarget?.version ?? 1}? This creates a new published version without mutating history.`}
        confirmLabel="Rollback"
        onConfirm={async () => {
          const target = rollbackTarget;
          setRollbackTarget(null);
          if (!target) return;
          await handleLifecycleAction(
            () => schedulerApi.rollbackTimetable(target._id),
            'Rolled back to previous version'
          );
        }}
        onCancel={() => setRollbackTarget(null)}
      />
    </div>
  );
};

export default Timetables;
