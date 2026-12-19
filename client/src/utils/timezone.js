const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const COLLEGE_TIMEZONE = import.meta.env?.VITE_COLLEGE_TIMEZONE || 'Asia/Kolkata';

export function formatDateInCollegeTz(dateInput, timeZone = COLLEGE_TIMEZONE) {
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

export function getWeekdayInCollegeTz(dateInput, timeZone = COLLEGE_TIMEZONE) {
  const ymd = formatDateInCollegeTz(dateInput, timeZone);
  if (!ymd) return '';
  const dt = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  return WEEKDAYS[dt.getUTCDay()];
}

export function formatLeaveDate(leaveOrDate, timeZone = COLLEGE_TIMEZONE) {
  if (leaveOrDate && typeof leaveOrDate === 'object' && !(leaveOrDate instanceof Date)) {
    return leaveOrDate.dateYmd || formatDateInCollegeTz(leaveOrDate.date, timeZone);
  }
  return formatDateInCollegeTz(leaveOrDate, timeZone);
}
