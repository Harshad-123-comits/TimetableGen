import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckSquare, Square } from 'lucide-react';
import { academicApi } from '../../services/entityApi';
import { LoadingState, ErrorState } from '../common/PageState';

const unwrapList = (res) => (Array.isArray(res) ? res : res?.data || []);

/**
 * Reusable cascading context selector:
 * Academic Year + Semester -> Department -> Year -> Divisions (multi-select or single).
 */
const ContextSelector = ({
  value = {},
  onChange,
  divisionMode = 'multi',
  yearMode = 'single',
  showDivisions = true,
}) => {
  const [years, setYears] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingDivisions, setLoadingDivisions] = useState(false);
  const [error, setError] = useState('');

  const academicYearId = value.academicYearId || '';
  const semesterId = value.semesterId || '';
  const departmentId = value.departmentId || '';
  const selectedYear = value.year || '';
  const selectedYears = useMemo(() => (Array.isArray(value.years) ? value.years : []), [value.years]);
  const divisionIds = useMemo(() => (Array.isArray(value.divisionIds) ? value.divisionIds : []), [value.divisionIds]);

  const loadBase = async () => {
    setLoadingInit(true);
    setError('');
    try {
      const [yrRes, semRes, deptRes] = await Promise.all([
        academicApi.getYears(),
        academicApi.getSemesters(),
        academicApi.getDepartments(),
      ]);
      setYears(unwrapList(yrRes));
      setSemesters(unwrapList(semRes));
      setDepartments(unwrapList(deptRes));
    } catch (err) {
      setError(err?.message || 'Failed to load academic hierarchy');
    } finally {
      setLoadingInit(false);
    }
  };

  useEffect(() => {
    loadBase();
  }, []);

  const filteredSemesters = useMemo(() => {
    if (!academicYearId) return [];
    return semesters.filter((s) => {
      const yId = s.academicYearId?._id || s.academicYearId;
      return yId === academicYearId;
    });
  }, [semesters, academicYearId]);

  useEffect(() => {
    if (!departmentId || !semesterId) {
      setDivisions([]);
      return;
    }
    let active = true;
    const loadDivs = async () => {
      setLoadingDivisions(true);
      try {
        const res = await academicApi.getDivisions(departmentId, semesterId);
        if (active) setDivisions(unwrapList(res));
      } catch (err) {
        if (active) setError(err?.message || 'Failed to load divisions');
      } finally {
        if (active) setLoadingDivisions(false);
      }
    };
    loadDivs();
    return () => {
      active = false;
    };
  }, [departmentId, semesterId]);

  const availableStudyYears = useMemo(() => {
    const set = new Set();
    divisions.forEach((d) => {
      if (d.year && d.year.trim()) set.add(d.year.trim());
    });
    return Array.from(set);
  }, [divisions]);

  const filteredDivisions = useMemo(() => {
    if (yearMode === 'multi') {
      if (selectedYears.length === 0) return divisions;
      return divisions.filter((d) => !d.year || selectedYears.includes(d.year));
    }
    if (!selectedYear || selectedYear === '__ALL__') return divisions;
    return divisions.filter((d) => d.year === selectedYear);
  }, [divisions, selectedYear, selectedYears, yearMode]);

  const update = (patch) => {
    onChange?.({
      ...value,
      ...patch,
    });
  };

  const toggleDivision = (divId) => {
    if (divisionMode === 'single') {
      update({ divisionIds: [divId] });
      return;
    }
    const exists = divisionIds.includes(divId);
    const next = exists ? divisionIds.filter((id) => id !== divId) : [...divisionIds, divId];
    update({ divisionIds: next });
  };

  const toggleStudyYear = (yr) => {
    const exists = selectedYears.includes(yr);
    const next = exists ? selectedYears.filter((y) => y !== yr) : [...selectedYears, yr];
    update({ years: next, divisionIds: [] });
  };

  if (loadingInit) return <LoadingState label="Loading academic context..." />;
  if (error) return <ErrorState message={error} onRetry={loadBase} />;

  if (years.length === 0) {
    return (
      <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-center space-y-3">
        <p className="text-sm text-slate-300">No academic years yet — go to Master Data to configure one.</p>
        <Link
          to="/master-data"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          <span>Go to Master Data</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  if (departments.length === 0) {
    return (
      <div className="p-6 rounded-xl bg-slate-900/60 border border-slate-800 text-center space-y-3">
        <p className="text-sm text-slate-300">No departments yet — go to Master Data to add one.</p>
        <Link
          to="/master-data"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          <span>Go to Master Data</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  const studyYearChoices =
    availableStudyYears.length > 0 ? availableStudyYears : ['1st Year', '2nd Year', '3rd Year', '4th Year'];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Academic Year */}
        <div>
          <label htmlFor="ctx-academic-year" className="block text-xs font-semibold text-slate-300 mb-1.5">
            Academic Year
          </label>
          <select
            id="ctx-academic-year"
            value={academicYearId}
            onChange={(e) =>
              update({
                academicYearId: e.target.value,
                semesterId: '',
                year: '',
                years: [],
                divisionIds: [],
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">Select Academic Year</option>
            {years.map((y) => (
              <option key={y._id} value={y._id}>
                {y.name}
              </option>
            ))}
          </select>
        </div>

        {/* Semester */}
        <div>
          <label htmlFor="ctx-semester" className="block text-xs font-semibold text-slate-300 mb-1.5">
            Semester
          </label>
          <select
            id="ctx-semester"
            value={semesterId}
            disabled={!academicYearId}
            onChange={(e) =>
              update({
                semesterId: e.target.value,
                year: '',
                years: [],
                divisionIds: [],
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white disabled:opacity-50 focus:outline-none focus:border-indigo-500"
          >
            <option value="">Select Semester</option>
            {filteredSemesters.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
          {academicYearId && filteredSemesters.length === 0 && (
            <p className="text-xs text-amber-300 mt-1">
              No semesters yet —{' '}
              <Link to="/master-data" className="underline hover:text-amber-200">
                go to Master Data
              </Link>
            </p>
          )}
        </div>

        {/* Department */}
        <div>
          <label htmlFor="ctx-department" className="block text-xs font-semibold text-slate-300 mb-1.5">
            Department
          </label>
          <select
            id="ctx-department"
            value={departmentId}
            onChange={(e) =>
              update({
                departmentId: e.target.value,
                year: '',
                years: [],
                divisionIds: [],
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">Select Department</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name} {d.code ? `(${d.code})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Program Year */}
        {yearMode === 'single' && (
          <div>
            <label htmlFor="ctx-year" className="block text-xs font-semibold text-slate-300 mb-1.5">
              Year
            </label>
            <select
              id="ctx-year"
              value={selectedYear}
              disabled={!departmentId || !semesterId}
              onChange={(e) => update({ year: e.target.value, divisionIds: [] })}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white disabled:opacity-50 focus:outline-none focus:border-indigo-500"
            >
              <option value="">All Years</option>
              {availableStudyYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Multi-year selection (e.g., Exam Wizard) */}
      {yearMode === 'multi' && departmentId && semesterId && (
        <div>
          <span className="block text-xs font-semibold text-slate-300 mb-2">Select Years</span>
          <div className="flex flex-wrap gap-2">
            {studyYearChoices.map((yr) => {
              const checked = selectedYears.includes(yr);
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => toggleStudyYear(yr)}
                  aria-pressed={checked}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    checked
                      ? 'bg-indigo-600/20 text-indigo-200 border-indigo-500/50'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-indigo-400" aria-hidden="true" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  )}
                  <span>{yr}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Divisions */}
      {showDivisions && departmentId && semesterId && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              Divisions {divisionMode === 'multi' ? '(select one or more)' : ''}
            </span>
            {divisionMode === 'multi' && filteredDivisions.length > 0 && (
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => update({ divisionIds: filteredDivisions.map((d) => d._id) })}
                  className="text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  Select All
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => update({ divisionIds: [] })}
                  className="text-slate-400 hover:text-slate-200 font-medium"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {loadingDivisions ? (
            <p className="text-xs text-slate-400">Loading divisions...</p>
          ) : filteredDivisions.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-300">
                No divisions yet — go to Master Data to create divisions for this department and semester.
              </span>
              <Link
                to="/master-data"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
              >
                <span>Go to Master Data</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredDivisions.map((div) => {
                const selected = divisionIds.includes(div._id);
                return (
                  <label
                    key={div._id}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-indigo-600/15 border-indigo-500/50 text-white'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type={divisionMode === 'single' ? 'radio' : 'checkbox'}
                      name="ctx-division"
                      checked={selected}
                      onChange={() => toggleDivision(div._id)}
                      className="rounded border-slate-600 text-indigo-500 focus:ring-indigo-500"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{div.name}</div>
                      {div.year && <div className="text-xs text-slate-400">{div.year}</div>}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ContextSelector;
