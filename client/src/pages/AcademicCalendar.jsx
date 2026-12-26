import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { Calendar as CalendarIcon, Plus, Trash2, ChevronLeft, ChevronRight, Upload, Edit3, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { calendarApi } from '../services/calendarApi';
import { academicApi } from '../services/entityApi';
import { useAuth } from '../context/useAuth';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';
import ConfirmDialog from '../components/common/ConfirmDialog';

const WEEKDAYS_MON_SAT = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const EMPTY_FORM = {
  _id: null,
  academicYearId: '',
  semesterId: '',
  departmentId: '',
  name: '',
  startDate: '',
  endDate: '',
  workingWeekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  holidays: [],
  vacations: [],
  noTeachingRanges: [],
  dayOverrides: [],
};

function buildMonthCells(yearMonth) {
  if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) return [];
  const [y, m] = yearMonth.split('-').map(Number);
  const firstDt = new Date(Date.UTC(y, m - 1, 1));
  const startOffset = firstDt.getUTCDay(); // 0=Sun
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const mm = String(m).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    cells.push({ day, ymd: `${y}-${mm}-${dd}` });
  }
  return cells;
}

function shiftMonth(yearMonth, delta) {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

const AcademicCalendar = () => {
  const { role } = useAuth();
  const isAdmin = role === 'ADMIN';

  const [calendars, setCalendars] = useState([]);
  const [years, setYears] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Sub-item draft inputs inside editor
  const [holidayInput, setHolidayInput] = useState({ date: '', name: '' });
  const [vacationInput, setVacationInput] = useState({ from: '', to: '', name: '' });
  const [noTeachInput, setNoTeachInput] = useState({ from: '', to: '', reason: '' });
  const [overrideInput, setOverrideInput] = useState({ date: '', followsWeekday: 'Monday' });
  const [csvText, setCsvText] = useState('');
  const [showCsvBox, setShowCsvBox] = useState(false);

  const [viewMonth, setViewMonth] = useState('2026-08');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [calList, yrList, semList, deptList] = await Promise.all([
        calendarApi.list(),
        academicApi.getYears().catch(() => []),
        academicApi.getSemesters().catch(() => []),
        academicApi.getDepartments().catch(() => []),
      ]);
      const cals = unwrap(calList);
      setCalendars(cals);
      setYears(unwrap(yrList));
      setSemesters(unwrap(semList));
      setDepartments(unwrap(deptList));

      if (cals.length > 0) {
        setSelectedId((prev) => {
          const exists = cals.some((c) => c._id === prev);
          const activeCal = exists ? cals.find((c) => c._id === prev) : cals[0];
          if (activeCal?.startDate) {
            setViewMonth(activeCal.startDate.slice(0, 7));
          }
          return activeCal._id;
        });
      }
    } catch (err) {
      setError(err?.message || 'Failed to load academic calendars');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedCalendar = useMemo(
    () => calendars.find((c) => c._id === selectedId) || calendars[0] || null,
    [calendars, selectedId]
  );

  const filteredSemesters = useMemo(() => {
    if (!form.academicYearId) return semesters;
    return semesters.filter((s) => String(s.academicYearId?._id || s.academicYearId) === form.academicYearId);
  }, [semesters, form.academicYearId]);

  const openNewForm = () => {
    const defaultYr = years[0]?._id || '';
    const defaultSem = semesters.find((s) => String(s.academicYearId?._id || s.academicYearId) === defaultYr)?._id || semesters[0]?._id || '';
    setForm({
      ...EMPTY_FORM,
      academicYearId: defaultYr,
      semesterId: defaultSem,
    });
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (cal) => {
    setForm({
      _id: cal._id,
      academicYearId: String(cal.academicYearId?._id || cal.academicYearId || ''),
      semesterId: String(cal.semesterId?._id || cal.semesterId || ''),
      departmentId: String(cal.departmentId?._id || cal.departmentId || ''),
      name: cal.name || '',
      startDate: cal.startDate || '',
      endDate: cal.endDate || '',
      workingWeekdays: cal.workingWeekdays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      holidays: cal.holidays || [],
      vacations: cal.vacations || [],
      noTeachingRanges: cal.noTeachingRanges || [],
      dayOverrides: cal.dayOverrides || [],
    });
    setFormError('');
    setShowForm(true);
  };

  const handleToggleWeekday = (day) => {
    setForm((prev) => {
      const has = prev.workingWeekdays.includes(day);
      return {
        ...prev,
        workingWeekdays: has
          ? prev.workingWeekdays.filter((d) => d !== day)
          : [...prev.workingWeekdays, day],
      };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!form.academicYearId || !form.semesterId) {
      setFormError('Academic Year and Semester are required.');
      return;
    }
    if (!form.startDate || !form.endDate) {
      setFormError('Start date and end date are required.');
      return;
    }
    if (form.startDate > form.endDate) {
      setFormError('Start date must be on or before end date.');
      return;
    }
    if (form.workingWeekdays.length === 0) {
      setFormError('Select at least one working weekday.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        academicYearId: form.academicYearId,
        semesterId: form.semesterId,
        departmentId: form.departmentId || null,
        name: form.name,
        startDate: form.startDate,
        endDate: form.endDate,
        workingWeekdays: form.workingWeekdays,
        holidays: form.holidays,
        vacations: form.vacations,
        noTeachingRanges: form.noTeachingRanges,
        dayOverrides: form.dayOverrides,
      };
      const saved = form._id
        ? await calendarApi.update(form._id, payload)
        : await calendarApi.create(payload);
      toast.success(form._id ? 'Calendar updated' : 'Calendar created');
      setShowForm(false);
      await loadAll();
      if (saved?._id) {
        setSelectedId(saved._id);
        if (saved.startDate) setViewMonth(saved.startDate.slice(0, 7));
      }
    } catch (err) {
      setFormError(err?.message || 'Failed to save calendar');
    } finally {
      setSaving(false);
    }
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    try {
      const res = await calendarApi.parseHolidaysCsv(csvText);
      const imported = res?.holidays || [];
      if (imported.length === 0) {
        toast.error('No valid holidays found in CSV.');
        return;
      }
      setForm((prev) => {
        const existing = new Map((prev.holidays || []).map((h) => [h.date, h]));
        for (const item of imported) existing.set(item.date, item);
        return { ...prev, holidays: Array.from(existing.values()) };
      });
      setCsvText('');
      setShowCsvBox(false);
      toast.success(`Added ${imported.length} holiday(s)`);
    } catch (err) {
      setFormError(err?.message || 'Failed to parse CSV holidays');
    }
  };

  const dayMetaMap = useMemo(() => {
    const map = new Map();
    if (!selectedCalendar) return map;
    for (const h of selectedCalendar.holidays || []) {
      map.set(h.date, { kind: 'HOLIDAY', label: h.name });
    }
    for (const td of selectedCalendar.summary?.teachingDates || []) {
      if (td.overridden) {
        map.set(td.date, { kind: 'OVERRIDE', label: `Follows ${td.effectiveWeekday}` });
      } else if (!map.has(td.date)) {
        map.set(td.date, { kind: 'TEACHING', label: td.effectiveWeekday });
      }
    }
    return map;
  }, [selectedCalendar]);

  const classifyCell = (ymd) => {
    if (!selectedCalendar) return { kind: 'OUTSIDE', label: '' };
    if (ymd < selectedCalendar.startDate || ymd > selectedCalendar.endDate) {
      return { kind: 'OUTSIDE', label: '' };
    }
    const holiday = (selectedCalendar.holidays || []).find((h) => h.date === ymd);
    if (holiday) return { kind: 'HOLIDAY', label: holiday.name };
    const vacation = (selectedCalendar.vacations || []).find((v) => ymd >= v.from && ymd <= v.to);
    if (vacation) return { kind: 'VACATION', label: vacation.name };
    const noTeach = (selectedCalendar.noTeachingRanges || []).find((r) => ymd >= r.from && ymd <= r.to);
    if (noTeach) return { kind: 'NOTEACH', label: noTeach.reason };
    const meta = dayMetaMap.get(ymd);
    if (meta) return meta;
    return { kind: 'OFF', label: 'Off' };
  };

  const monthCells = useMemo(() => buildMonthCells(viewMonth), [viewMonth]);

  if (loading) return <LoadingState label="Loading academic calendars..." />;
  if (error) return <ErrorState message={error} onRetry={loadAll} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <CalendarIcon className="w-7 h-7 text-indigo-400" aria-hidden="true" />
            <span>Academic Calendar</span>
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Define semester teaching dates, holidays, vacations, and weekday overrides in college timezone.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-lg shadow-indigo-500/20"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>+ New Calendar</span>
          </button>
        )}
      </div>

      {/* Create / Edit Calendar Form */}
      {isAdmin && showForm && (
        <form onSubmit={handleSave} className="bg-[#0F172A] border border-slate-700 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-white">
              {form._id ? 'Edit Academic Calendar' : 'Create Academic Calendar'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </button>
          </div>

          {formError && (
            <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200 text-sm">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cal-year" className="block text-xs font-semibold text-slate-300 mb-1">
                Academic Year
              </label>
              <select
                id="cal-year"
                value={form.academicYearId}
                onChange={(e) => setForm({ ...form, academicYearId: e.target.value, semesterId: '' })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              >
                <option value="">Select Year</option>
                {years.map((y) => (
                  <option key={y._id} value={y._id}>{y.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cal-sem" className="block text-xs font-semibold text-slate-300 mb-1">
                Semester
              </label>
              <select
                id="cal-sem"
                value={form.semesterId}
                onChange={(e) => setForm({ ...form, semesterId: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              >
                <option value="">Select Semester</option>
                {filteredSemesters.map((s) => (
                  <option key={s._id} value={s._id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cal-dept" className="block text-xs font-semibold text-slate-300 mb-1">
                Department (Optional)
              </label>
              <select
                id="cal-dept"
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              >
                <option value="">All Departments (College-wide)</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="cal-name" className="block text-xs font-semibold text-slate-300 mb-1">
                Calendar Label
              </label>
              <input
                id="cal-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Odd Semester 2026-27"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="cal-start" className="block text-xs font-semibold text-slate-300 mb-1">
                Start Date
              </label>
              <input
                id="cal-start"
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="cal-end" className="block text-xs font-semibold text-slate-300 mb-1">
                End Date
              </label>
              <input
                id="cal-end"
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-300 mb-2">Working Weekdays</span>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS_MON_SAT.map((day) => {
                const checked = form.workingWeekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => handleToggleWeekday(day)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      checked
                        ? 'bg-indigo-600/25 border-indigo-500/60 text-indigo-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Holidays + CSV Import */}
          <div className="border-t border-slate-800 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Holidays ({form.holidays.length})
              </span>
              <button
                type="button"
                onClick={() => setShowCsvBox((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showCsvBox ? 'Hide CSV Import' : 'Bulk CSV Import'}</span>
              </button>
            </div>

            {showCsvBox && (
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                <textarea
                  rows={3}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="2026-08-15,Independence Day&#10;2026-10-02,Gandhi Jayanti"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white font-mono"
                />
                <button
                  type="button"
                  onClick={handleImportCsv}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                >
                  Parse &amp; Add Holidays
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                type="date"
                aria-label="Holiday Date"
                value={holidayInput.date}
                onChange={(e) => setHolidayInput({ ...holidayInput, date: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                aria-label="Holiday Name"
                placeholder="Holiday name"
                value={holidayInput.name}
                onChange={(e) => setHolidayInput({ ...holidayInput, name: e.target.value })}
                className="flex-1 min-w-[180px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!holidayInput.date || !holidayInput.name.trim()) return;
                  setForm((prev) => ({
                    ...prev,
                    holidays: [...prev.holidays, { date: holidayInput.date, name: holidayInput.name.trim() }],
                  }));
                  setHolidayInput({ date: '', name: '' });
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
              >
                Add Holiday
              </button>
            </div>

            {form.holidays.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {form.holidays.map((h, i) => (
                  <span key={`${h.date}-${i}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-200 text-xs">
                    {h.date}: {h.name}
                    <button
                      type="button"
                      aria-label={`Remove ${h.name}`}
                      onClick={() => setForm((p) => ({ ...p, holidays: p.holidays.filter((_, idx) => idx !== i) }))}
                      className="text-red-300 hover:text-white"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Vacations & No-Teaching & Day Overrides */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-800 pt-4">
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Vacations ({form.vacations.length})</span>
              <input type="date" aria-label="Vacation From" value={vacationInput.from} onChange={(e) => setVacationInput({ ...vacationInput, from: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
              <input type="date" aria-label="Vacation To" value={vacationInput.to} onChange={(e) => setVacationInput({ ...vacationInput, to: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
              <div className="flex gap-2">
                <input type="text" placeholder="Name" value={vacationInput.name} onChange={(e) => setVacationInput({ ...vacationInput, name: e.target.value })} className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!vacationInput.from || !vacationInput.to || !vacationInput.name.trim()) return;
                    setForm((p) => ({ ...p, vacations: [...p.vacations, { ...vacationInput, name: vacationInput.name.trim() }] }));
                    setVacationInput({ from: '', to: '', name: '' });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-white"
                >
                  Add
                </button>
              </div>
              {form.vacations.map((v, i) => (
                <div key={i} className="text-xs text-purple-200 flex justify-between bg-purple-950/30 px-2 py-1 rounded">
                  <span>{v.from}..{v.to}: {v.name}</span>
                  <button type="button" onClick={() => setForm((p) => ({ ...p, vacations: p.vacations.filter((_, idx) => idx !== i) }))}>&times;</button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">No-Teaching / Exams ({form.noTeachingRanges.length})</span>
              <input type="date" aria-label="No-Teaching From" value={noTeachInput.from} onChange={(e) => setNoTeachInput({ ...noTeachInput, from: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
              <input type="date" aria-label="No-Teaching To" value={noTeachInput.to} onChange={(e) => setNoTeachInput({ ...noTeachInput, to: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
              <div className="flex gap-2">
                <input type="text" placeholder="Reason (e.g. Unit Test)" value={noTeachInput.reason} onChange={(e) => setNoTeachInput({ ...noTeachInput, reason: e.target.value })} className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!noTeachInput.from || !noTeachInput.to || !noTeachInput.reason.trim()) return;
                    setForm((p) => ({ ...p, noTeachingRanges: [...p.noTeachingRanges, { ...noTeachInput, reason: noTeachInput.reason.trim() }] }));
                    setNoTeachInput({ from: '', to: '', reason: '' });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-white"
                >
                  Add
                </button>
              </div>
              {form.noTeachingRanges.map((r, i) => (
                <div key={i} className="text-xs text-amber-200 flex justify-between bg-amber-950/30 px-2 py-1 rounded">
                  <span>{r.from}..{r.to}: {r.reason}</span>
                  <button type="button" onClick={() => setForm((p) => ({ ...p, noTeachingRanges: p.noTeachingRanges.filter((_, idx) => idx !== i) }))}>&times;</button>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Day Overrides ({form.dayOverrides.length})</span>
              <input type="date" aria-label="Override Date" value={overrideInput.date} onChange={(e) => setOverrideInput({ ...overrideInput, date: e.target.value })} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
              <div className="flex gap-2">
                <select value={overrideInput.followsWeekday} onChange={(e) => setOverrideInput({ ...overrideInput, followsWeekday: e.target.value })} className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white">
                  {WEEKDAYS_MON_SAT.map((wd) => (
                    <option key={wd} value={wd}>{wd}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!overrideInput.date) return;
                    setForm((p) => ({ ...p, dayOverrides: [...p.dayOverrides, { ...overrideInput }] }));
                    setOverrideInput({ date: '', followsWeekday: 'Monday' });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-white"
                >
                  Add
                </button>
              </div>
              {form.dayOverrides.map((ov, i) => (
                <div key={i} className="text-xs text-cyan-200 flex justify-between bg-cyan-950/30 px-2 py-1 rounded">
                  <span>{ov.date} &rarr; {ov.followsWeekday}</span>
                  <button type="button" onClick={() => setForm((p) => ({ ...p, dayOverrides: p.dayOverrides.filter((_, idx) => idx !== i) }))}>&times;</button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? 'Saving...' : 'Save Calendar'}
            </button>
          </div>
        </form>
      )}

      {/* Calendar Selection & Detail */}
      {calendars.length === 0 ? (
        <EmptyState
          title="No Semester Calendars Configured"
          description="Create an academic calendar with semester dates and holidays so the Semester Hours Planner can compute exact effective weeks."
          action={
            isAdmin && (
              <button
                type="button"
                onClick={openNewForm}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
              >
                Create First Calendar
              </button>
            )
          }
        />
      ) : (
        selectedCalendar && (
          <div className="space-y-6">
            {/* Switcher Bar */}
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Select Semester Calendar"
                  value={selectedCalendar._id}
                  onChange={(e) => {
                    const nextCal = calendars.find((c) => c._id === e.target.value);
                    setSelectedId(e.target.value);
                    if (nextCal?.startDate) setViewMonth(nextCal.startDate.slice(0, 7));
                  }}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-semibold"
                >
                  {calendars.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name || `${c.academicYearId?.name || ''} ${c.semesterId?.name || ''}`} ({c.startDate} .. {c.endDate})
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-400">
                  Version v{selectedCalendar.calendarVersion ?? 1} · {selectedCalendar.startDate} to {selectedCalendar.endDate}
                </span>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditForm(selectedCalendar)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(selectedCalendar)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400 uppercase font-semibold">Effective Weeks</p>
                <p className="text-2xl font-bold text-indigo-300 mt-1">
                  {selectedCalendar.summary?.effectiveWeeks ?? 0}
                </p>
              </div>
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400 uppercase font-semibold">Total Teaching Days</p>
                <p className="text-2xl font-bold text-emerald-300 mt-1">
                  {selectedCalendar.summary?.totalTeachingDays ?? 0}
                </p>
              </div>
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400 uppercase font-semibold">Available Teaching Hours</p>
                <p className="text-2xl font-bold text-cyan-300 mt-1">
                  {selectedCalendar.summary?.totalAvailableTeachingHours ?? 0} h
                </p>
              </div>
              <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400 uppercase font-semibold">Holidays / Exclusions</p>
                <p className="text-2xl font-bold text-amber-300 mt-1">
                  {(selectedCalendar.holidays?.length || 0)} / {(selectedCalendar.vacations?.length || 0) + (selectedCalendar.noTeachingRanges?.length || 0)}
                </p>
              </div>
            </div>

            {/* Per-Weekday Teaching Day Counts */}
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
                Teaching Days Per Weekday
              </h3>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {WEEKDAYS_MON_SAT.map((wd) => (
                  <div key={wd} className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 text-center">
                    <div className="text-xs text-slate-400">{wd.slice(0, 3)}</div>
                    <div className="text-lg font-bold text-white mt-0.5">
                      {selectedCalendar.summary?.teachingDaysPerWeekday?.[wd] ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Month Grid View */}
            <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="Previous Month"
                    onClick={() => setViewMonth((m) => shiftMonth(m, -1))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-base font-bold text-white min-w-[90px] text-center">{viewMonth}</span>
                  <button
                    type="button"
                    aria-label="Next Month"
                    onClick={() => setViewMonth((m) => shiftMonth(m, 1))}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Teaching</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Holiday</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-purple-500" /> Vacation</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> No-Teaching</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-cyan-500" /> Override</span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-2 text-center text-xs font-bold text-slate-400">
                {MONTH_HEADERS.map((h) => (
                  <div key={h} className="py-1">{h}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {monthCells.map((cell, idx) => {
                  if (!cell) return <div key={`empty-${idx}`} className="h-16 rounded-xl bg-slate-950/30" />;
                  const info = classifyCell(cell.ymd);
                  const styleMap = {
                    TEACHING: 'bg-emerald-950/40 border-emerald-700/50 text-emerald-200',
                    HOLIDAY: 'bg-red-950/50 border-red-700/60 text-red-200',
                    VACATION: 'bg-purple-950/50 border-purple-700/60 text-purple-200',
                    NOTEACH: 'bg-amber-950/50 border-amber-700/60 text-amber-200',
                    OVERRIDE: 'bg-cyan-950/50 border-cyan-700/60 text-cyan-200',
                    OFF: 'bg-slate-900/60 border-slate-800 text-slate-400',
                    OUTSIDE: 'bg-slate-950/40 border-slate-900 text-slate-600',
                  };
                  return (
                    <div
                      key={cell.ymd}
                      className={`h-16 rounded-xl border p-1.5 flex flex-col justify-between text-left ${styleMap[info.kind] || styleMap.OFF}`}
                    >
                      <span className="text-xs font-bold">{cell.day}</span>
                      {info.label && info.kind !== 'TEACHING' && info.kind !== 'OFF' && (
                        <span className="text-[10px] leading-tight truncate" title={info.label}>
                          {info.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete Semester Calendar"
        message={`Delete "${deleteTarget?.name || deleteTarget?.startDate}"? Plans linked to this calendar will be marked outdated.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          const id = deleteTarget?._id;
          setDeleteTarget(null);
          if (!id) return;
          try {
            await calendarApi.remove(id);
            toast.success('Calendar deleted');
            await loadAll();
          } catch (err) {
            toast.error(err?.message || 'Failed to delete calendar');
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default AcademicCalendar;
