import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  BookOpen,
  Building2,
  Tags,
  Wrench,
  Layers,
  Users,
  CalendarClock,
  Shield,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { setupApi } from '../services/entityApi';
import { LoadingState, ErrorState } from '../components/common/PageState';

const ICON_BY_KEY = {
  collegeConfig: Clock,
  academicStructure: BookOpen,
  roomsAndLabs: Building2,
  subjects: Layers,
  faculty: Users,
  facultyAvailability: CalendarClock,
};

const STATUS_STYLES = {
  complete: {
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    label: 'Complete',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-400',
  },
  warnings: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    label: 'Warnings',
    Icon: AlertTriangle,
    iconColor: 'text-amber-400',
  },
  incomplete: {
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
    label: 'Incomplete',
    Icon: XCircle,
    iconColor: 'text-red-400',
  },
};

const EXTRA_LINKS = [
  { title: 'Resource Types', description: 'Classroom & lab categories', to: '/resource-types', icon: Tags },
  { title: 'Equipment', description: 'Projectors, PCs, lab gear', to: '/equipment', icon: Wrench },
  { title: 'Global Constraints', description: 'Rules & AI constraint manager', to: '/constraints', icon: Shield },
];

const MasterDataHub = () => {
  const { role } = useAuth();
  const isReadOnly = role === 'HOD';
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await setupApi.getStatus();
      setStatusData(data);
    } catch (err) {
      setError(err?.message || 'Failed to load Master Data status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const progress = statusData?.overallProgress ?? 0;
  const items = statusData?.items || [];
  const problems = statusData?.problems || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white">Master Data Setup</h2>
          <p className="text-slate-400 text-sm mt-1">
            {isReadOnly
              ? 'Read-only view of institution setup, rooms, subjects, and faculty.'
              : 'Set up your institution once; Weekly, Update, and Exam wizards reuse this data.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isReadOnly && (
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Read-Only (HOD)
            </span>
          )}
          <button
            type="button"
            onClick={loadStatus}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh Status</span>
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingState label="Checking Master Data completeness..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadStatus} />
      ) : (
        <>
          {/* Progress Bar Card */}
          <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-white">Setup Completeness</h3>
                <p className="text-xs text-slate-400">
                  {statusData?.isReady
                    ? 'Core Master Data is ready for timetable generation.'
                    : 'Complete all required sections below before generating timetables.'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    statusData?.isReady
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {statusData?.isReady ? 'Ready' : 'Setup Needed'}
                </span>
                <span className="text-xl font-bold text-white" aria-label="Setup completeness percentage">
                  {progress}%
                </span>
              </div>
            </div>
            <div
              className="w-full h-3 bg-slate-900 rounded-full overflow-hidden border border-slate-800"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full transition-all duration-300 ${
                  progress >= 100 ? 'bg-emerald-500' : progress >= 50 ? 'bg-indigo-500' : 'bg-amber-500'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Checklist Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((item, index) => {
              const Icon = ICON_BY_KEY[item.key] || Layers;
              const style = STATUS_STYLES[item.status] || STATUS_STYLES.incomplete;
              const StatusIcon = style.Icon;
              return (
                <div
                  key={item.key}
                  className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400">
                          <Icon className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="text-xs text-slate-400 font-semibold">Step {index + 1}</div>
                          <h3 className="text-base font-semibold text-white">{item.title}</h3>
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${style.badge}`}>
                        <StatusIcon className={`w-3.5 h-3.5 ${style.iconColor}`} aria-hidden="true" />
                        <span>{style.label}</span>
                      </span>
                    </div>

                    {/* Counts */}
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(item.counts || {}).map(([k, v]) => (
                        <span
                          key={k}
                          className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-xs text-slate-300"
                        >
                          {k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}:{' '}
                          <strong className="text-white">{v}</strong>
                        </span>
                      ))}
                    </div>

                    {/* Problems */}
                    {item.problems?.length > 0 && (
                      <ul className="space-y-1 text-xs text-amber-200 bg-amber-950/30 border border-amber-700/40 rounded-xl p-3">
                        {item.problems.map((p, idx) => (
                          <li key={idx}>• {p}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <Link
                      to={item.link}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      <span>{isReadOnly ? 'View' : 'Configure'}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>

          {/* All Detected Problems */}
          {problems.length > 0 && (
            <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 space-y-2">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Detected Issues ({problems.length})
              </h3>
              <ul className="divide-y divide-slate-800 text-sm">
                {problems.map((prob, idx) => (
                  <li key={idx} className="py-2 flex items-center justify-between gap-4">
                    <span className={prob.severity === 'ERROR' ? 'text-red-300' : 'text-amber-200'}>
                      [{prob.severity}] {prob.message}
                    </span>
                    <Link to={prob.link} className="text-xs font-semibold text-indigo-400 hover:underline shrink-0">
                      Fix &rarr;
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Supporting Configuration */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {EXTRA_LINKS.map((sec) => {
              const Icon = sec.icon;
              return (
                <Link
                  key={sec.to}
                  to={sec.to}
                  className="bg-[#0F172A] border border-slate-800 hover:border-indigo-500/40 rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-slate-900 text-cyan-400">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-white">{sec.title}</div>
                      <div className="text-xs text-slate-400">{sec.description}</div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default MasterDataHub;
