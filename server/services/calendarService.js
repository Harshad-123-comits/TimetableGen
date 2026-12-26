const { AppError } = require('../middleware/errorMiddleware');
const { WEEKDAYS, getCollegeTimeZone, formatDateInTimeZone } = require('../utils/timezone');

const WORKING_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULT_WORKING_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/**
 * Parses a strict YYYY-MM-DD string into a UTC Date at 00:00:00Z, returning null if invalid.
 */
function parseStrictYmdUtc(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

/**
 * Normalizes a YYYY-MM-DD string, ISO timestamp, or Date into canonical YYYY-MM-DD
 * inside COLLEGE_TIMEZONE (default Asia/Kolkata), preventing UTC-1 day shifts.
 */
function normalizeCalendarDate(input, timeZone = getCollegeTimeZone()) {
  if (!input) {
    throw new AppError('Calendar date is required.', 400, 'INVALID_DATE');
  }
  const ymd =
    typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())
      ? input.trim()
      : formatDateInTimeZone(input, timeZone);

  const dt = parseStrictYmdUtc(ymd);
  if (!dt) {
    throw new AppError(`Invalid calendar date: ${String(input)}`, 400, 'INVALID_DATE');
  }
  return ymd;
}

/**
 * Iterates inclusive YYYY-MM-DD dates from startYmd to endYmd using pure UTC calendar math (DST-free).
 */
function eachCalendarDate(startYmd, endYmd, fn) {
  const cursor = parseStrictYmdUtc(startYmd);
  const endDt = parseStrictYmdUtc(endYmd);
  if (!cursor || !endDt || cursor > endDt) return;
  while (cursor <= endDt) {
    const ymd = cursor.toISOString().slice(0, 10);
    const weekday = WEEKDAYS[cursor.getUTCDay()];
    fn(ymd, weekday);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
}

function assertNoOverlappingRanges(sortedRanges, label) {
  for (let i = 1; i < sortedRanges.length; i += 1) {
    if (sortedRanges[i].from <= sortedRanges[i - 1].to) {
      throw new AppError(
        `${label} cannot overlap (${sortedRanges[i - 1].from}..${sortedRanges[i - 1].to} overlaps ${sortedRanges[i].from}..${sortedRanges[i].to}).`,
        400,
        'OVERLAPPING_RANGES'
      );
    }
  }
}

/**
 * Validates, deduplicates, and normalizes calendar fields against business rules.
 */
function validateAndNormalizeCalendarInput(rawInput = {}, existing = null, timeZone = getCollegeTimeZone()) {
  const merged = existing ? { ...existing, ...rawInput } : { ...rawInput };

  const startDate = normalizeCalendarDate(merged.startDate, timeZone);
  const endDate = normalizeCalendarDate(merged.endDate, timeZone);
  if (startDate > endDate) {
    throw new AppError('Semester startDate must be on or before endDate.', 400, 'INVALID_DATE_RANGE');
  }

  const rawWeekdays = Array.isArray(merged.workingWeekdays) && merged.workingWeekdays.length > 0
    ? merged.workingWeekdays
    : existing?.workingWeekdays || DEFAULT_WORKING_WEEKDAYS;

  const workingWeekdays = [];
  for (const wd of rawWeekdays) {
    if (!WORKING_WEEKDAYS.includes(wd)) {
      throw new AppError(`Invalid working weekday: ${wd}`, 400, 'INVALID_WEEKDAY');
    }
    if (!workingWeekdays.includes(wd)) {
      workingWeekdays.push(wd);
    }
  }
  if (workingWeekdays.length === 0) {
    throw new AppError('At least one working weekday must be selected.', 400, 'NO_WORKING_WEEKDAYS');
  }

  // Deduplicate holidays by date and ensure they lie inside [startDate, endDate]
  const holidayByDate = new Map();
  for (const h of merged.holidays || []) {
    if (!h || !h.date) continue;
    const ymd = normalizeCalendarDate(h.date, timeZone);
    if (ymd < startDate || ymd > endDate) {
      throw new AppError(
        `Holiday date ${ymd} must fall inside semester dates (${startDate}..${endDate}).`,
        400,
        'DATE_OUTSIDE_SEMESTER'
      );
    }
    if (!holidayByDate.has(ymd)) {
      holidayByDate.set(ymd, { date: ymd, name: String(h.name || 'Holiday').trim() || 'Holiday' });
    }
  }
  const holidays = Array.from(holidayByDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  const vacations = (merged.vacations || [])
    .filter((v) => v && v.from && v.to)
    .map((v) => {
      const from = normalizeCalendarDate(v.from, timeZone);
      const to = normalizeCalendarDate(v.to, timeZone);
      if (from > to) {
        throw new AppError(`Vacation start ${from} must be <= end ${to}.`, 400, 'INVALID_DATE_RANGE');
      }
      if (from < startDate || to > endDate) {
        throw new AppError(
          `Vacation (${from}..${to}) must fall inside semester dates (${startDate}..${endDate}).`,
          400,
          'DATE_OUTSIDE_SEMESTER'
        );
      }
      return { from, to, name: String(v.name || 'Vacation').trim() || 'Vacation' };
    })
    .sort((a, b) => a.from.localeCompare(b.from));
  assertNoOverlappingRanges(vacations, 'Vacation ranges');

  const noTeachingRanges = (merged.noTeachingRanges || [])
    .filter((r) => r && r.from && r.to)
    .map((r) => {
      const from = normalizeCalendarDate(r.from, timeZone);
      const to = normalizeCalendarDate(r.to, timeZone);
      if (from > to) {
        throw new AppError(`No-teaching start ${from} must be <= end ${to}.`, 400, 'INVALID_DATE_RANGE');
      }
      if (from < startDate || to > endDate) {
        throw new AppError(
          `No-teaching range (${from}..${to}) must fall inside semester dates (${startDate}..${endDate}).`,
          400,
          'DATE_OUTSIDE_SEMESTER'
        );
      }
      return { from, to, reason: String(r.reason || 'No teaching').trim() || 'No teaching' };
    })
    .sort((a, b) => a.from.localeCompare(b.from));
  assertNoOverlappingRanges(noTeachingRanges, 'No-teaching ranges');

  // Day overrides cannot fall on excluded dates or outside semester
  const isRangeExcluded = (ymd) =>
    holidayByDate.has(ymd) ||
    vacations.some((v) => ymd >= v.from && ymd <= v.to) ||
    noTeachingRanges.some((r) => ymd >= r.from && ymd <= r.to);

  const overrideMap = new Map();
  for (const ov of merged.dayOverrides || []) {
    if (!ov || !ov.date || !ov.followsWeekday) continue;
    const ymd = normalizeCalendarDate(ov.date, timeZone);
    if (ymd < startDate || ymd > endDate) {
      throw new AppError(
        `Day override date ${ymd} must fall inside semester dates (${startDate}..${endDate}).`,
        400,
        'DATE_OUTSIDE_SEMESTER'
      );
    }
    if (!WORKING_WEEKDAYS.includes(ov.followsWeekday)) {
      throw new AppError(`Invalid followsWeekday: ${ov.followsWeekday}`, 400, 'INVALID_WEEKDAY');
    }
    if (isRangeExcluded(ymd)) {
      throw new AppError(
        `Day override on ${ymd} overlaps a holiday, vacation, or no-teaching range.`,
        400,
        'OVERLAPPING_RANGES'
      );
    }
    overrideMap.set(ymd, { date: ymd, followsWeekday: ov.followsWeekday });
  }
  const dayOverrides = Array.from(overrideMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const normalized = {
    ...(merged.academicYearId !== undefined ? { academicYearId: merged.academicYearId } : {}),
    ...(merged.semesterId !== undefined ? { semesterId: merged.semesterId } : {}),
    ...(merged.departmentId !== undefined ? { departmentId: merged.departmentId || null } : {}),
    name: String(merged.name || '').trim(),
    startDate,
    endDate,
    workingWeekdays,
    holidays,
    vacations,
    noTeachingRanges,
    dayOverrides,
  };

  const resultingDates = teachingDates(normalized);
  if (resultingDates.length === 0) {
    throw new AppError(
      'Calendar has zero teaching days after applying holidays, vacations, and exclusions.',
      400,
      'EMPTY_TEACHING_CALENDAR'
    );
  }

  return normalized;
}

/**
 * Returns every active teaching date inside the semester along with its effective weekday
 * after applying holidays, vacations, no-teaching ranges, workingWeekdays, and dayOverrides.
 */
function teachingDates(calendar) {
  if (!calendar || !calendar.startDate || !calendar.endDate) return [];
  const workingSet = new Set(
    Array.isArray(calendar.workingWeekdays) && calendar.workingWeekdays.length > 0
      ? calendar.workingWeekdays
      : DEFAULT_WORKING_WEEKDAYS
  );
  const holidaySet = new Set((calendar.holidays || []).map((h) => h.date));
  const vacations = calendar.vacations || [];
  const noTeachingRanges = calendar.noTeachingRanges || [];
  const overrideMap = new Map((calendar.dayOverrides || []).map((o) => [o.date, o.followsWeekday]));

  const results = [];
  eachCalendarDate(calendar.startDate, calendar.endDate, (ymd, calendarWeekday) => {
    if (holidaySet.has(ymd)) return;
    if (vacations.some((v) => ymd >= v.from && ymd <= v.to)) return;
    if (noTeachingRanges.some((r) => ymd >= r.from && ymd <= r.to)) return;

    const overriddenWeekday = overrideMap.get(ymd);
    const effectiveWeekday = overriddenWeekday || calendarWeekday;
    if (!workingSet.has(effectiveWeekday)) return;

    results.push({
      date: ymd,
      calendarWeekday,
      effectiveWeekday,
      overridden: Boolean(overriddenWeekday),
    });
  });

  return results;
}

/**
 * Returns counts of teaching dates per weekday (Monday..Saturday) using each date's effectiveWeekday.
 */
function teachingDaysPerWeekday(calendar) {
  const counts = {
    Monday: 0,
    Tuesday: 0,
    Wednesday: 0,
    Thursday: 0,
    Friday: 0,
    Saturday: 0,
  };
  for (const item of teachingDates(calendar)) {
    if (Object.prototype.hasOwnProperty.call(counts, item.effectiveWeekday)) {
      counts[item.effectiveWeekday] += 1;
    }
  }
  return counts;
}

/**
 * Returns enabled TEACHING periods for a given weekday respecting CollegeConfig.daySchedules.
 */
function getEnabledTeachingPeriodsForWeekday(collegeConfig, weekday) {
  if (!collegeConfig || !Array.isArray(collegeConfig.periods)) return [];
  const teachingPeriods = collegeConfig.periods.filter(
    (p) => p.enabled !== false && (p.type || 'TEACHING') === 'TEACHING'
  );
  const daySched = (collegeConfig.daySchedules || []).find((ds) => ds.day === weekday);
  if (!daySched || !Array.isArray(daySched.enabledPeriodIds) || daySched.enabledPeriodIds.length === 0) {
    return teachingPeriods;
  }
  const allowedIds = new Set(daySched.enabledPeriodIds.map(String));
  return teachingPeriods.filter((p) => allowedIds.has(String(p.id || p._id || p.name)));
}

/**
 * Computes fractional effectiveWeeks, per-weekday counts, and total available teaching hours/periods.
 */
function computeCalendarSummary(calendar, collegeConfig = null) {
  if (!calendar) {
    throw new AppError('No active semester calendar found.', 400, 'CALENDAR_MISSING');
  }

  const dates = teachingDates(calendar);
  const perWeekday = {
    Monday: 0,
    Tuesday: 0,
    Wednesday: 0,
    Thursday: 0,
    Friday: 0,
    Saturday: 0,
  };

  for (const item of dates) {
    if (Object.prototype.hasOwnProperty.call(perWeekday, item.effectiveWeekday)) {
      perWeekday[item.effectiveWeekday] += 1;
    }
  }

  const workingDaysPerWeek =
    Array.isArray(calendar.workingWeekdays) && calendar.workingWeekdays.length > 0
      ? calendar.workingWeekdays.length
      : DEFAULT_WORKING_WEEKDAYS.length;

  const totalTeachingDays = dates.length;
  const effectiveWeeks = Number((totalTeachingDays / workingDaysPerWeek).toFixed(4));

  let totalAvailableTeachingHours = 0;
  let totalAvailableTeachingPeriods = 0;
  const hoursPerWeekday = {};

  if (collegeConfig) {
    const weekdayPeriodMeta = {};
    for (const wd of WORKING_WEEKDAYS) {
      const periods = getEnabledTeachingPeriodsForWeekday(collegeConfig, wd);
      const totalMins = periods.reduce((sum, p) => sum + (Number(p.durationMinutes) || 60), 0);
      weekdayPeriodMeta[wd] = {
        periodCount: periods.length,
        hours: totalMins / 60,
      };
      hoursPerWeekday[wd] = Number(((perWeekday[wd] || 0) * (totalMins / 60)).toFixed(2));
    }

    for (const item of dates) {
      const meta = weekdayPeriodMeta[item.effectiveWeekday] || { periodCount: 0, hours: 0 };
      totalAvailableTeachingPeriods += meta.periodCount;
      totalAvailableTeachingHours += meta.hours;
    }
    totalAvailableTeachingHours = Number(totalAvailableTeachingHours.toFixed(2));
  }

  return {
    totalTeachingDays,
    workingDaysPerWeek,
    effectiveWeeks,
    teachingDaysPerWeekday: perWeekday,
    perWeekdayCounts: perWeekday,
    totalAvailableTeachingHours,
    totalAvailableTeachingPeriods,
    hoursPerWeekday,
    teachingDates: dates,
  };
}

/**
 * Parses CSV lines (`YYYY-MM-DD,Holiday Name`) into deduplicated normalized holiday items.
 */
function parseHolidaysCsv(csvText, timeZone = getCollegeTimeZone()) {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const results = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const [rawDate, ...rest] = line.split(',');
    const dateCell = String(rawDate || '').replace(/^"|"$/g, '').trim();
    if (i === 0 && /^date$/i.test(dateCell)) continue;
    const nameCell = rest.join(',').replace(/^"|"$/g, '').trim() || 'Holiday';
    const ymd = normalizeCalendarDate(dateCell, timeZone);
    if (!seen.has(ymd)) {
      seen.add(ymd);
      results.push({ date: ymd, name: nameCell });
    }
  }
  return results;
}

module.exports = {
  WORKING_WEEKDAYS,
  DEFAULT_WORKING_WEEKDAYS,
  parseStrictYmdUtc,
  normalizeCalendarDate,
  validateAndNormalizeCalendarInput,
  teachingDates,
  teachingDaysPerWeekday,
  getEnabledTeachingPeriodsForWeekday,
  computeCalendarSummary,
  parseHolidaysCsv,
};
