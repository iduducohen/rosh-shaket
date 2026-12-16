import { earliestEndDate, formatTypedDate, latestEndDate, latestStartDate, parseTypedDate } from './date-field.component';

describe('employment length rules', () => {
  it('the end date is at least 3 months after the start', () => {
    expect(earliestEndDate('2023-10-01')).toBe('2024-01-01');
    expect(earliestEndDate('2023-11-30')).toBe('2024-02-29', 'clamped to the last day of a short month');
    expect(earliestEndDate('')).toBeNull();
  });

  it('the latest start leaves 3 months before the latest allowed end', () => {
    // Latest end is 3 Nov 2026, so a start after 3 Aug 2026 could never reach 3 months.
    expect(latestStartDate(new Date(2026, 9, 3))).toBe('2026-08-03');
  });
});

describe('parseTypedDate', () => {
  it('accepts the shapes a person or a form tool would enter', () => {
    expect(parseTypedDate('01/03/2020')).toBe('2020-03-01');
    expect(parseTypedDate('1.3.2020')).toBe('2020-03-01');
    expect(parseTypedDate('01032020')).toBe('2020-03-01');
    expect(parseTypedDate('2020-03-01')).toBe('2020-03-01');
    expect(formatTypedDate('2020-03-01')).toBe('01/03/2020');
  });

  it('rejects a half-typed or impossible day, and treats a blank as cleared', () => {
    expect(parseTypedDate('')).toBe('');
    expect(parseTypedDate('01/03')).toBeNull();
    expect(parseTypedDate('31/02/2020')).toBeNull();
  });
});

describe('latestEndDate', () => {
  it('is the same day next month', () => {
    expect(latestEndDate(new Date(2026, 9, 3))).toBe('2026-11-03');
  });

  it('clamps to the last day of a shorter month', () => {
    expect(latestEndDate(new Date(2026, 0, 31))).toBe('2026-02-28');
    expect(latestEndDate(new Date(2028, 0, 31))).toBe('2028-02-29');
  });

  it('rolls over the year', () => {
    expect(latestEndDate(new Date(2026, 11, 15))).toBe('2027-01-15');
  });
});
