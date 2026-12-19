const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULT_COLLEGE_TIMEZONE = 'Asia/Kolkata';

function getCollegeTimeZone() {
  const tz = String(process.env.COLLEGE_TIMEZONE || '').trim();
  return tz || DEFAULT_COLLEGE_TIMEZONE;
}

/**
 * Formats a Date or ISO string into YYYY-MM-DD inside the configured college timezone
 * so midnight local dates saved in UTC do not shift backwards by one calendar day.
 */
function formatDateInTimeZone(dateInput, timeZone = getCollegeTimeZone()) {
  if (!dateInput) return '';
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const dt = new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().split('T')[0];
  }
}

/**
 * Maps a YYYY-MM-DD string, ISO timestamp, or Date to weekday name in the college timezone.
 */
function getWeekdayFromDate(dateInput, timeZone = getCollegeTimeZone()) {
  const ymd = formatDateInTimeZone(dateInput, timeZone);
  if (!ymd) return '';
  const dt = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  return WEEKDAYS[dt.getUTCDay()];
}

module.exports = {
  WEEKDAYS,
  DEFAULT_COLLEGE_TIMEZONE,
  getCollegeTimeZone,
  formatDateInTimeZone,
  getWeekdayFromDate,
};
