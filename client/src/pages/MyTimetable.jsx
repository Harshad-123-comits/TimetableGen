import React, { useEffect, useState, useCallback } from 'react';
import { Calendar, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { schedulerApi } from '../services/schedulerApi';
import { configApi, subjectApi, academicApi, resourceApi } from '../services/entityApi';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const MyTimetable = () => {
  const [data, setData] = useState(null);
  const [config, setConfig] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [myRes, cfgRes, subRes, divRes, resRes] = await Promise.all([
        schedulerApi.getMyTimetable(),
        configApi.getConfig().catch(() => null),
        subjectApi.getSubjects().catch(() => []),
        academicApi.getDivisions().catch(() => []),
        resourceApi.getResources().catch(() => []),
      ]);
      setData(myRes);
      setConfig(cfgRes);
      setSubjects(unwrap(subRes));
      setDivisions(unwrap(divRes));
      setResources(unwrap(resRes));
    } catch (err) {
      setError(err?.message || 'Failed to load your timetable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const getName = (id, list, fallback) => {
    const found = list.find((x) => x._id === id || x.id === id);
    return found ? found.name : fallback;
  };

  const handleExportPdf = async () => {
    if (!data?.primaryTimetableId || !data?.faculty?._id) return;
    try {
      await schedulerApi.downloadTimetablePdf(
        data.primaryTimetableId,
        `view=faculty&entityId=${encodeURIComponent(data.faculty._id)}`
      );
    } catch (err) {
      toast.error(err?.message || 'Failed to export PDF');
    }
  };

  if (loading) return <LoadingState label="Loading your weekly timetable..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  const entries = data?.entries || [];
  const snapshot = data?.configurationSnapshot;
  const days = snapshot?.days || config?.workingDays || [];
  const periods = snapshot?.periods || (config?.periods || []).filter((p) => !p.type || p.type === 'TEACHING');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <Calendar className="w-7 h-7 text-indigo-400" aria-hidden="true" />
            <span>My Timetable</span>
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            {data?.faculty
              ? `Read-only published teaching schedule for ${data.faculty.name} (${data.faculty.employeeId}).`
              : 'Your user account is not linked to a Faculty profile yet.'}
          </p>
        </div>

        {data?.primaryTimetableId && data?.faculty?._id && (
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export PDF</span>
          </button>
        )}
      </div>

      {!data?.faculty ? (
        <EmptyState
          title="No Faculty Profile Linked"
          description="Ask an administrator to link your account to a Faculty record to view your personal schedule."
        />
      ) : entries.length === 0 ? (
        <EmptyState
          title="No Published Classes Yet"
          description="You do not have any sessions in currently published timetables."
        />
      ) : (
        <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 overflow-x-auto">
          <table className="w-full text-left border-collapse border border-slate-700 text-xs">
            <thead>
              <tr>
                <th className="border border-slate-700 bg-slate-900 p-3">Day / Period</th>
                {periods.map((p) => (
                  <th key={p.id || p.name} className="border border-slate-700 bg-slate-900 p-3">
                    {p.name}
                    <div className="text-[10px] text-slate-400">
                      {p.startTime} - {p.endTime}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day}>
                  <td className="border border-slate-700 bg-slate-900 font-bold p-3 w-28">{day}</td>
                  {periods.map((p) => {
                    const pid = p.id || p.name;
                    const cellEntries = entries.filter((e) => e.day === day && e.startPeriodId === pid);
                    const spanEntry = entries.find(
                      (e) => e.day === day && e.periodIds?.includes(pid) && e.startPeriodId !== pid
                    );
                    if (spanEntry && cellEntries.length === 0) return null;

                    return (
                      <td
                        key={`${day}-${pid}`}
                        colSpan={cellEntries[0]?.periodIds?.length || 1}
                        className="border border-slate-700 p-2 align-top min-w-[130px]"
                      >
                        {cellEntries.map((entry, idx) => (
                          <div
                            key={`${entry.sessionId}-${idx}`}
                            className="p-2 rounded-lg bg-indigo-950/40 border border-indigo-500/30 space-y-0.5"
                          >
                            <div className="font-semibold text-indigo-300">
                              {getName(entry.subjectId, subjects, 'Subject')}
                            </div>
                            <div className="text-slate-300">
                              {getName(entry.resourceId, resources, 'Room')}
                            </div>
                            <div className="text-slate-400">
                              {getName(entry.divisionId, divisions, 'Division')}
                            </div>
                          </div>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default MyTimetable;
