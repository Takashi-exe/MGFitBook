import { describe, expect, it } from 'vitest';
import {
  isIsoTimestamp,
  localDateString,
  takenAtFromDate,
} from './time';

describe('localDateString', () => {
  it('formats the local calendar date as YYYY-MM-DD', () => {
    expect(localDateString(new Date(2026, 0, 5, 9, 30))).toBe('2026-01-05');
    expect(localDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('takenAtFromDate', () => {
  it('keeps the current time when the date is today', () => {
    const now = new Date(2026, 5, 10, 14, 45, 0, 0);
    expect(takenAtFromDate('2026-06-10', now)).toBe(now.toISOString());
  });

  it('stores other dates at local noon so the day does not shift', () => {
    const now = new Date(2026, 5, 10, 14, 45, 0, 0);
    const result = new Date(takenAtFromDate('2026-06-08', now));

    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(5);
    expect(result.getDate()).toBe(8);
    expect(result.getHours()).toBe(12);
  });

  it('rejects malformed or impossible dates', () => {
    expect(() => takenAtFromDate('10/06/2026')).toThrow('Enter a valid date.');
    expect(() => takenAtFromDate('2026-02-30')).toThrow('Enter a valid date.');
  });
});

describe('isIsoTimestamp', () => {
  it('accepts UTC ISO timestamps produced by the app', () => {
    expect(isIsoTimestamp('2026-01-05T10:00:00.000Z')).toBe(true);
    expect(isIsoTimestamp('2026-01-05T10:00:00Z')).toBe(true);
  });

  it('rejects other strings', () => {
    expect(isIsoTimestamp('2026-01-05')).toBe(false);
    expect(isIsoTimestamp('2026-01-05T10:00:00+01:00')).toBe(false);
    expect(isIsoTimestamp('not a date')).toBe(false);
    expect(isIsoTimestamp(42)).toBe(false);
  });
});
