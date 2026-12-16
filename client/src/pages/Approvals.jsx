import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye } from 'lucide-react';
import { schedulerApi } from '../services/schedulerApi';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const Approvals = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await schedulerApi.getTimetables({ status: 'APPROVAL_REQUESTED', limit: 25 });
      setItems(Array.isArray(res) ? res : res?.items || []);
    } catch (err) {
      setError(err?.message || 'Failed to load approval queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <CheckCircle2 className="w-7 h-7 text-amber-400" aria-hidden="true" />
          <span>Approvals Queue</span>
        </h2>
        <p className="text-slate-400 text-sm mt-1">
          Review pending timetable approval requests for your department.
        </p>
      </div>

      {loading ? (
        <LoadingState label="Loading approval requests..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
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
        <div className="space-y-3">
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
                  Divisions: {tt.academicContext?.divisionIds?.map((d) => d.name || d).join(', ') || '-'}
                </p>
              </div>
              <Link
                to={`/timetables?status=APPROVAL_REQUESTED`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Review in Timetables</span>
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Approvals;
