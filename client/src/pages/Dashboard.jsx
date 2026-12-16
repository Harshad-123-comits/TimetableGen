import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Users,
  BookOpen,
  DoorOpen,
  Calendar,
  Shield,
  ArrowRight,
  Upload,
  CheckCircle2,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  Database,
  AlertTriangle,
  FileEdit,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { dashboardApi } from '../services/entityApi';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  PUBLISHED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  APPROVED: 'bg-green-500/15 text-green-300 border-green-500/30',
  APPROVAL_REQUESTED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  REJECTED: 'bg-red-500/15 text-red-300 border-red-500/30',
  DRAFT: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  OPTIMAL: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  FEASIBLE: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
};

const WIZARD_ROUTE_MAP = {
  WEEKLY: '/timetables/weekly/new',
  UPDATE: '/timetables/update',
  EXAM: '/timetables/exam/new',
};

const formatContextLabel = (tt) => {
  const dept = tt.academicContext?.departmentId?.name || 'Department';
  const sem = tt.academicContext?.semesterId?.name || 'Semester';
  return `${dept} — ${sem}`;
};

const Dashboard = () => {
  const { user, role } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const isAdmin = role === 'ADMIN';
  const isAdminOrHod = role === 'ADMIN' || role === 'HOD';

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await dashboardApi.getSummary();
        if (active) setSummary(data);
      } catch (err) {
        if (active) {
          setError(err.message || 'Failed to load dashboard metrics');
          toast.error(err.message || 'Failed to load dashboard metrics');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const counts = summary?.counts || {};
  const pendingApprovals = summary?.pendingApprovals || [];
  const myDrafts = summary?.myDrafts || [];
  const latestPublished = summary?.latestPublished || [];
  const activeWizardSessions = summary?.activeWizardSessions || [];

  const statCards = [
    { label: 'Departments', value: counts.departments ?? 0, icon: Building2, color: 'text-cyan-400', bg: 'bg-cyan-500/10' },
    { label: 'Faculty Members', value: counts.faculty ?? 0, icon: Users, color: 'text-indigo-400', bg: 'bg-indigo-500/10' },
    { label: 'Subjects', value: counts.subjects ?? 0, icon: BookOpen, color: 'text-purple-400', bg: 'bg-purple-500/10' },
    { label: 'Rooms & Labs', value: counts.resources ?? 0, icon: DoorOpen, color: 'text-amber-400', bg: 'bg-amber-500/10' },
    { label: 'Active Constraints', value: counts.constraints ?? 0, icon: Shield, color: 'text-pink-400', bg: 'bg-pink-500/10' },
    { label: 'Published Timetables', value: counts.publishedTimetables ?? 0, icon: CheckCircle2, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-indigo-400">
            Dashboard
          </h2>
          <p className="text-slate-400 mt-1">
            Welcome back{user?.name ? `, ${user.name}` : ''}. Overview of your academic scheduling workspace.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {isAdminOrHod ? (
            <>
              <Link
                to="/timetables/weekly/new"
                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors shadow-lg shadow-indigo-500/20"
              >
                <Calendar className="w-4 h-4" aria-hidden="true" />
                <span>New Weekly Timetable</span>
              </Link>
              <Link
                to="/timetables/update"
                className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold px-4 py-2.5 rounded-xl border border-slate-700 transition-colors"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>Update Existing</span>
              </Link>
              <Link
                to="/timetables/exam/new"
                className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold px-4 py-2.5 rounded-xl border border-slate-700 transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                <span>New Exam Schedule</span>
              </Link>
              <Link
                to="/master-data"
                className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold px-4 py-2.5 rounded-xl border border-slate-700 transition-colors"
              >
                <Database className="w-4 h-4" aria-hidden="true" />
                <span>Master Data</span>
              </Link>
              {isAdmin && (
                <Link
                  to="/import"
                  className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold px-4 py-2.5 rounded-xl border border-slate-700 transition-colors"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Import</span>
                </Link>
              )}
            </>
          ) : (
            <Link
              to="/my-timetable"
              className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors shadow-lg shadow-indigo-500/20"
            >
              <Calendar className="w-4 h-4" aria-hidden="true" />
              <span>My Timetable</span>
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-red-300 text-sm">
          {error}
        </div>
      )}

      {/* Stat Cards */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-2xl bg-slate-900/70 border border-slate-800 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex items-center justify-between shadow-lg"
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{card.label}</p>
                  <p className="text-3xl font-bold text-white mt-1">{card.value}</p>
                </div>
                <div className={`p-3 rounded-xl ${card.bg}`}>
                  <Icon className={`w-6 h-6 ${card.color}`} aria-hidden="true" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Active Wizard Drafts */}
      {isAdminOrHod && activeWizardSessions.length > 0 && (
        <div className="bg-indigo-950/30 border border-indigo-500/30 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-indigo-200 uppercase tracking-wider">Resume In-Progress Wizards</h3>
          <div className="flex flex-wrap gap-3">
            {activeWizardSessions.map((ws) => (
              <Link
                key={ws._id}
                to={`${WIZARD_ROUTE_MAP[ws.type] || '/timetables/weekly/new'}?step=${ws.currentStep}&ctx=${ws._id}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-200 text-xs font-semibold"
              >
                <span>Resume {ws.type} (Step {ws.currentStep})</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Pending Approvals + My Drafts */}
      {isAdminOrHod && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" />
                <span>Pending Approvals ({pendingApprovals.length})</span>
              </h3>
              <Link to="/approvals" className="text-xs font-semibold text-indigo-400 hover:text-indigo-300">
                Open Queue &rarr;
              </Link>
            </div>
            {pendingApprovals.length === 0 ? (
              <p className="text-sm text-slate-400 py-4">No timetables awaiting approval.</p>
            ) : (
              <ul className="space-y-2.5">
                {pendingApprovals.map((tt) => (
                  <li
                    key={tt._id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/70 border border-slate-800"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{formatContextLabel(tt)}</p>
                      <p className="text-xs text-slate-400">
                        v{tt.version ?? 1} · {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'}
                      </p>
                    </div>
                    <Link
                      to="/approvals"
                      className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 text-xs font-semibold shrink-0"
                    >
                      Review
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <FileEdit className="w-5 h-5 text-blue-400" aria-hidden="true" />
                <span>My Drafts ({myDrafts.length})</span>
              </h3>
              <Link to="/timetables" className="text-xs font-semibold text-indigo-400 hover:text-indigo-300">
                View All &rarr;
              </Link>
            </div>
            {myDrafts.length === 0 ? (
              <p className="text-sm text-slate-400 py-4">No draft timetables yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {myDrafts.map((tt) => (
                  <li
                    key={tt._id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/70 border border-slate-800"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{formatContextLabel(tt)}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            STATUS_BADGE[tt.status] || 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {tt.status}
                        </span>
                        <span className="text-xs text-slate-400">v{tt.version ?? 1}</span>
                      </div>
                    </div>
                    <Link
                      to={`/scheduler?id=${tt._id}`}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 text-xs font-semibold shrink-0"
                    >
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Latest Published */}
      <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-white flex items-center space-x-2">
            <Clock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            <span>Latest Published ({counts.publishedTimetables ?? latestPublished.length})</span>
          </h3>
          <Link to="/timetables?status=PUBLISHED" className="text-xs font-semibold text-indigo-400 hover:text-indigo-300">
            Browse Published &rarr;
          </Link>
        </div>

        {loading ? (
          <p className="text-slate-400 text-sm">Loading timetables...</p>
        ) : latestPublished.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-sm">
            No published timetables yet.{' '}
            {isAdminOrHod && (
              <Link to="/timetables/weekly/new" className="text-indigo-400 hover:underline font-medium">
                Start Weekly Timetable Wizard
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 pr-4">Department / Semester</th>
                  <th className="py-3 pr-4">Divisions</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Version</th>
                  <th className="py-3 pr-4">Quality Score</th>
                  <th className="py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {latestPublished.map((tt) => (
                  <tr key={tt._id} className="hover:bg-slate-800/30">
                    <td className="py-3 pr-4 text-white font-medium">
                      <Link to={`/scheduler?id=${tt._id}`} className="hover:text-indigo-300">
                        {formatContextLabel(tt)}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-slate-300">
                      {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          STATUS_BADGE[tt.status] || 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {tt.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-slate-300">v{tt.version ?? 1}</td>
                    <td className="py-3 pr-4 text-slate-300">{tt.qualityScore ?? '-'}</td>
                    <td className="py-3 text-slate-400 text-xs">
                      {tt.updatedAt ? new Date(tt.updatedAt).toLocaleString() : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
