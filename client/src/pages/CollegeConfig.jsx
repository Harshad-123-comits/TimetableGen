import React, { useState, useEffect } from 'react';
import { configApi } from '../services/entityApi';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';

const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const CollegeConfig = () => {
  const { role } = useAuth();
  const canEdit = role !== 'HOD' && role !== 'FACULTY';

  const [config, setConfig] = useState({
    name: '',
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    collegeStartTime: '08:00',
    collegeEndTime: '17:00',
    periods: [],
    breaks: [],
    daySchedules: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    try {
      const data = await configApi.getConfig();
      if (data && Object.keys(data).length > 0) {
        setConfig({
          ...data,
          workingDays: data.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
          periods: data.periods || [],
          breaks: data.breaks || [],
          daySchedules: data.daySchedules || [],
        });
      }
    } catch (err) {
      toast.error('Failed to load college config: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      if (config._id) {
        await configApi.updateConfig(config);
      } else {
        await configApi.initializeConfig(config);
      }
      toast.success('Configuration saved successfully!');
      fetchConfig();
    } catch (err) {
      toast.error('Failed to save config: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleDay = (day) => {
    if (!canEdit) return;
    const exists = config.workingDays.includes(day);
    const next = exists
      ? config.workingDays.filter((d) => d !== day)
      : ALL_DAYS.filter((d) => d === day || config.workingDays.includes(d));
    setConfig({ ...config, workingDays: next });
  };

  const addPeriod = () => {
    setConfig({
      ...config,
      periods: [
        ...config.periods,
        {
          id: `P${config.periods.length + 1}`,
          name: `P${config.periods.length + 1}`,
          startTime: '',
          endTime: '',
          durationMinutes: 60,
          type: 'TEACHING',
        },
      ],
    });
  };

  const updatePeriod = (index, field, value) => {
    const newPeriods = [...config.periods];
    newPeriods[index] = {
      ...newPeriods[index],
      [field]: field === 'durationMinutes' ? Number(value) : value,
    };
    setConfig({ ...config, periods: newPeriods });
  };

  const removePeriod = (index) => {
    setConfig({ ...config, periods: config.periods.filter((_, i) => i !== index) });
  };

  const addBreak = () => {
    setConfig({
      ...config,
      breaks: [
        ...(config.breaks || []),
        { name: 'Lunch Break', startTime: '12:00', endTime: '13:00', type: 'LUNCH' },
      ],
    });
  };

  const updateBreak = (index, field, value) => {
    const nextBreaks = [...(config.breaks || [])];
    nextBreaks[index] = { ...nextBreaks[index], [field]: value };
    setConfig({ ...config, breaks: nextBreaks });
  };

  const removeBreak = (index) => {
    setConfig({ ...config, breaks: (config.breaks || []).filter((_, i) => i !== index) });
  };

  const toggleDayOverridePeriod = (day, periodId) => {
    if (!canEdit) return;
    const allIds = (config.periods || []).map((p) => p.id || p.name);
    const existing = (config.daySchedules || []).find((ds) => ds.day === day);
    const currentSet = new Set(existing?.enabledPeriodIds || allIds);
    if (currentSet.has(periodId)) currentSet.delete(periodId);
    else currentSet.add(periodId);

    const nextEnabled = allIds.filter((id) => currentSet.has(id));
    const others = (config.daySchedules || []).filter((ds) => ds.day !== day);
    setConfig({
      ...config,
      daySchedules:
        nextEnabled.length === allIds.length
          ? others
          : [...others, { day, enabledPeriodIds: nextEnabled }],
    });
  };

  if (loading) {
    return (
      <div className="text-slate-400 p-8 flex justify-center">
        <div className="animate-pulse flex items-center space-x-2">
          <div className="w-4 h-4 bg-indigo-500 rounded-full" />
          <span>Loading configuration...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
        <h2 className="text-3xl font-bold text-white">College Configuration</h2>
        {!canEdit && (
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            Read-Only View
          </span>
        )}
      </div>

      <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl space-y-6">
        <h3 className="text-xl font-semibold text-indigo-400">Basic Settings</h3>
        <div className="grid grid-cols-2 gap-6">
          <div className="col-span-2 md:col-span-1">
            <label className="block text-sm font-medium text-slate-400 mb-2">College Name</label>
            <input
              type="text"
              disabled={!canEdit}
              value={config.name || ''}
              onChange={(e) => setConfig({ ...config, name: e.target.value })}
              className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all disabled:opacity-60"
              placeholder="e.g. Example Engineering College"
            />
          </div>
          <div className="flex space-x-4">
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-400 mb-2">Start Time</label>
              <input
                type="time"
                disabled={!canEdit}
                value={config.collegeStartTime || ''}
                onChange={(e) => setConfig({ ...config, collegeStartTime: e.target.value })}
                className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all disabled:opacity-60"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-400 mb-2">End Time</label>
              <input
                type="time"
                disabled={!canEdit}
                value={config.collegeEndTime || ''}
                onChange={(e) => setConfig({ ...config, collegeEndTime: e.target.value })}
                className="w-full bg-[#0F172A] border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        <div>
          <span className="block text-sm font-medium text-slate-400 mb-2">Working Days</span>
          <div className="flex flex-wrap gap-2">
            {ALL_DAYS.map((day) => {
              const active = config.workingDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => toggleDay(day)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-[#0F172A] text-slate-400 border-slate-700'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl">
        <h3 className="text-xl font-semibold text-indigo-400 mb-6 flex justify-between items-center">
          <span>Periods</span>
          {canEdit && (
            <button
              type="button"
              onClick={addPeriod}
              className="text-sm bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 px-4 py-1.5 rounded-lg border border-indigo-500/20 transition-colors"
            >
              + Add Period
            </button>
          )}
        </h3>
        <div className="space-y-3">
          {config.periods?.length === 0 && (
            <p className="text-slate-500 text-sm italic">No periods defined. Add some above.</p>
          )}
          {config.periods?.map((p, idx) => (
            <div
              key={idx}
              className="flex flex-wrap items-center gap-3 bg-[#0F172A] p-4 rounded-xl border border-slate-700/50 hover:border-slate-600 transition-colors"
            >
              <input
                type="text"
                disabled={!canEdit}
                value={p.name}
                onChange={(e) => updatePeriod(idx, 'name', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white w-24 focus:ring-2 focus:ring-indigo-500/50"
                placeholder="P1"
              />
              <input
                type="time"
                disabled={!canEdit}
                value={p.startTime}
                onChange={(e) => updatePeriod(idx, 'startTime', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:ring-2 focus:ring-indigo-500/50"
              />
              <span className="text-slate-500">to</span>
              <input
                type="time"
                disabled={!canEdit}
                value={p.endTime}
                onChange={(e) => updatePeriod(idx, 'endTime', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:ring-2 focus:ring-indigo-500/50"
              />
              <input
                type="number"
                disabled={!canEdit}
                value={p.durationMinutes || 60}
                onChange={(e) => updatePeriod(idx, 'durationMinutes', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white w-20"
                aria-label="Duration minutes"
              />
              {canEdit && (
                <div className="flex-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removePeriod(idx)}
                    className="text-red-400 hover:text-red-300 p-2 hover:bg-red-400/10 rounded-lg transition-colors"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Breaks */}
      <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl">
        <h3 className="text-xl font-semibold text-indigo-400 mb-4 flex justify-between items-center">
          <span>Breaks</span>
          {canEdit && (
            <button
              type="button"
              onClick={addBreak}
              className="text-sm bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 px-4 py-1.5 rounded-lg border border-indigo-500/20 transition-colors"
            >
              + Add Break
            </button>
          )}
        </h3>
        <div className="space-y-3">
          {(config.breaks || []).length === 0 && (
            <p className="text-slate-500 text-sm italic">No breaks configured.</p>
          )}
          {(config.breaks || []).map((b, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-3 bg-[#0F172A] p-3 rounded-xl border border-slate-700/50">
              <input
                type="text"
                disabled={!canEdit}
                value={b.name}
                onChange={(e) => updateBreak(idx, 'name', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
                placeholder="Lunch Break"
              />
              <input
                type="time"
                disabled={!canEdit}
                value={b.startTime}
                onChange={(e) => updateBreak(idx, 'startTime', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
              />
              <span className="text-slate-500">to</span>
              <input
                type="time"
                disabled={!canEdit}
                value={b.endTime}
                onChange={(e) => updateBreak(idx, 'endTime', e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white text-sm"
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => removeBreak(idx)}
                  className="ml-auto text-red-400 hover:text-red-300 text-xs px-2 py-1"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Per-day Schedule Overrides (e.g., Short Saturday) */}
      {config.periods?.length > 0 && config.workingDays?.length > 0 && (
        <div className="bg-[#1E293B]/80 backdrop-blur-xl p-6 rounded-2xl border border-slate-700/50 shadow-xl space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-indigo-400">Per-Day Active Periods (e.g. Short Saturday)</h3>
            <p className="text-xs text-slate-400">Toggle periods off on specific days like half-day Saturday.</p>
          </div>
          <div className="space-y-2">
            {config.workingDays.map((day) => {
              const ds = (config.daySchedules || []).find((x) => x.day === day);
              const enabledSet = new Set(
                ds?.enabledPeriodIds || config.periods.map((p) => p.id || p.name)
              );
              return (
                <div key={day} className="flex flex-wrap items-center gap-3 bg-[#0F172A] px-4 py-2.5 rounded-xl border border-slate-800">
                  <span className="w-24 text-xs font-semibold text-slate-200">{day}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {config.periods.map((p) => {
                      const pid = p.id || p.name;
                      const on = enabledSet.has(pid);
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => toggleDayOverridePeriod(day, pid)}
                          className={`px-2 py-1 rounded text-xs font-semibold border ${
                            on
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-slate-900 text-slate-500 border-slate-800 line-through'
                          }`}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {canEdit && (
        <div className="flex justify-end pt-4">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-8 py-3 rounded-xl transition-all shadow-lg shadow-indigo-500/20 transform hover:-translate-y-0.5"
          >
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      )}
    </div>
  );
};

export default CollegeConfig;
