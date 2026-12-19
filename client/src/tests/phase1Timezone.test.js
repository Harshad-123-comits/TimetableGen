import { describe, it, expect } from 'vitest';
import { formatDateInCollegeTz, getWeekdayInCollegeTz, formatLeaveDate } from '../utils/timezone';

describe('Client Timezone Leave Date Formatting', () => {
  it('formats IST midnight ISO timestamps (2026-08-16T18:30:00.000Z) as 2026-08-17 Monday without day shift', () => {
    const istMidnightAsUtc = '2026-08-16T18:30:00.000Z';
    expect(formatDateInCollegeTz(istMidnightAsUtc, 'Asia/Kolkata')).toBe('2026-08-17');
    expect(getWeekdayInCollegeTz(istMidnightAsUtc, 'Asia/Kolkata')).toBe('Monday');
    expect(formatLeaveDate({ date: istMidnightAsUtc, dateYmd: '2026-08-17' }, 'Asia/Kolkata')).toBe('2026-08-17');
  });

  it('preserves plain YYYY-MM-DD dates identically across timezones', () => {
    expect(formatDateInCollegeTz('2026-08-17')).toBe('2026-08-17');
    expect(getWeekdayInCollegeTz('2026-08-17')).toBe('Monday');
  });
});
