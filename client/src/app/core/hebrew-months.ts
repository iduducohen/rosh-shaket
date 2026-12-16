/** Hebrew month names, January first. Date pickers index this from 0. */
export const HEBREW_MONTH_NAMES = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'
] as const;

/** Index 1–12 is the calendar month. Index 0 is empty so `HEBREW_MONTHS[month]` is the name. */
export const HEBREW_MONTHS = ['', ...HEBREW_MONTH_NAMES] as const;

export function hebrewMonthName(month: number): string {
  return HEBREW_MONTHS[month] ?? String(month);
}
