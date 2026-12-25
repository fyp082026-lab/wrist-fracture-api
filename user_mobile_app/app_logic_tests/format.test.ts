import { describe, expect, it } from '@jest/globals';
import { formatFullScanDate, formatShortScanDate, initialsFromName } from '@/app_logic/format';

// Local-time timestamps, so the tests pass in any time zone.
const morning = new Date(2026, 11, 23, 9, 20).getTime();
const afternoon = new Date(2026, 11, 22, 16, 5).getTime();
const midnight = new Date(2026, 0, 3, 0, 7).getTime();

describe('formatShortScanDate (list rows, new design)', () => {
  it('shows day, month and 12-hour time', () => {
    expect(formatShortScanDate(morning)).toBe('23 Dec · 9:20 AM');
    expect(formatShortScanDate(afternoon)).toBe('22 Dec · 4:05 PM');
  });
  it('shows midnight as 12 AM', () => {
    expect(formatShortScanDate(midnight)).toBe('3 Jan · 12:07 AM');
  });
});

describe('formatFullScanDate (result header)', () => {
  it('keeps the year', () => {
    expect(formatFullScanDate(morning)).toBe('Dec 23, 2026 · 9:20 AM');
  });
});

describe('initialsFromName', () => {
  it('takes first and last initials and ignores titles', () => {
    expect(initialsFromName('Umaima Shamim')).toBe('US');
    expect(initialsFromName('Dr. Sarah Lin, MD')).toBe('SL');
    expect(initialsFromName('')).toBe('?');
  });
});
