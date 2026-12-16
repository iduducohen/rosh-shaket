import { hebrewMonthName } from '../../core/hebrew-months';
import { productsInYear } from '../../core/product-summary';
import { DocumentWaiver, ReviewDocumentMeta, coverageKeyOf } from '../../core/review.models';

/** Basic yearly coverage — not every document type in the catalog. */
export const CORE_TYPES = [
  {
    key: 'payslip',
    label: 'תלושי שכר',
    where: 'מהמעסיק או מאפליקציית השכר / פורטל העובדים.'
  },
  {
    key: 'form106',
    label: 'טופס 106',
    where: 'מהמעסיק — בדרך כלל בסוף שנת מס או בתחילת השנה שאחריה (סיכום שנתי של שכר וניכויים).'
  },
  {
    key: 'pension_deposits',
    label: 'דוח הפקדות',
    where: 'דוח שמזמינים מהקופה או מחברת הביטוח, עם סכום לכל חודש. הר הכסף והר הביטוח רק מראים מי הקופות.'
  },
  {
    key: 'pension_annual',
    label: 'דוח שנתי מפורט לעמיתים',
    where: 'מהאזור האישי בקופה או בחברת הביטוח. כולל הפקדות לפי חודש, יתרה, דמי ניהול ותשואה.'
  }
] as const;

/** Reports a year needs besides those: only when the payslips of that year show the product. */
export const EXTRA_TYPES = [
  {
    key: 'pension_managers',
    label: 'דוח ביטוח מנהלים',
    where: 'מחברת הביטוח: דוח שנתי או דוח הפקדות של הפוליסה, עם סכום לכל חודש. מופיע כאן כי בתלושים יש הפרשה לביטוח מנהלים.'
  },
  {
    key: 'pension_study',
    label: 'דוח קרן השתלמות',
    where: 'מקרן ההשתלמות: דוח שנתי או דוח הפקדות, עם סכום לכל חודש. מופיע כאן כי בתלושים יש הפרשה לקרן השתלמות.'
  }
] as const;

export type CoverageState = 'have' | 'waived' | 'miss' | 'later';

export interface CoverageRow {
  key: string;
  label: string;
  where: string;
  state: CoverageState;
}

export interface YearGap {
  year: number;
  missing: { key: string; label: string }[];
  have: { key: string; label: string }[];
  waived: { key: string; label: string }[];
  /** Year-end documents that are not issued yet: not missing, just not available. */
  later: { key: string; label: string }[];
  ok: boolean;
  hasWaivers: boolean;
}

export interface CoverageFacts {
  documents: readonly ReviewDocumentMeta[];
  period: { startDate: string; endDate: string } | null | undefined;
  waivers: readonly DocumentWaiver[];
  today: Date;
}

export interface ExportRow {
  year: string;
  kind: string;
  month: string;
  status: string;
}

const PENSION_SHORT_LABELS: Record<string, string> = {
  pension_annual: 'דוח שנתי מפורט',
  pension_deposits: 'דוח הפקדות',
  pension_managers: 'דוח ביטוח מנהלים',
  pension_study: 'דוח קרן השתלמות'
};

const GROUP_ORDER = ['payslip', 'form106', 'pension_deposits', 'pension_annual', 'pension_managers', 'pension_study'];

const GROUP_TITLES: Record<string, string> = {
  payslip: 'תלושי שכר',
  form106: 'טופס 106',
  pension_annual: 'דוח שנתי מפורט לעמיתים',
  pension_deposits: 'דוחות הפקדות',
  pension_managers: 'דוח ביטוח מנהלים',
  pension_study: 'דוח קרן השתלמות'
};

export function catalogEntry(key: string): { key: string; label: string; where: string } | undefined {
  return [...CORE_TYPES, ...EXTRA_TYPES].find(t => t.key === key);
}

/** Calendar years touched by the employment period. Empty when the dates are missing or reversed. */
export function employmentYears(period: { startDate: string; endDate: string } | null | undefined): number[] {
  if (!period?.startDate || !period?.endDate) return [];
  const a = Number(String(period.startDate).slice(0, 4));
  const b = Number(String(period.endDate).slice(0, 4));
  if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) return [];
  const years: number[] = [];
  for (let y = a; y <= b; y++) years.push(y);
  return years;
}

/** Months of employment inside one year. The whole year when there is no period yet. */
export function employmentMonthsInYear(
  period: { startDate: string; endDate: string } | null | undefined,
  year: number
): number[] {
  if (!period) return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const start = new Date(period.startDate + 'T00:00:00');
  const end = new Date(period.endDate + 'T00:00:00');
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const first = new Date(year, m - 1, 1);
    const last = new Date(year, m, 0);
    if (last >= start && first <= end) months.push(m);
  }
  return months;
}

/** A type-level waiver (month null) covers every month. A month waiver covers only that month. */
export function slotWaived(
  waivers: readonly DocumentWaiver[],
  documentType: string,
  year: number,
  month: number | null
): boolean {
  if (waivers.some(w => w.documentType === documentType && w.year === year && w.month == null)) return true;
  if (month != null) return waivers.some(w => w.documentType === documentType && w.year === year && w.month === month);
  return false;
}

export function typesPresentInYear(documents: readonly ReviewDocumentMeta[], year: number): Set<string> {
  return new Set(
    documents
      .filter(d => d.year === year)
      .flatMap(d => (d.documentType === 'pension_report' ? [d.documentType, coverageKeyOf(d)] : [d.documentType]))
  );
}

/** A payslip counts once its check is no longer waiting or running. */
export function hasCountedPayslip(documents: readonly ReviewDocumentMeta[], year: number, month: number): boolean {
  return documents.some(
    d => d.documentType === 'payslip'
      && d.year === year
      && d.month === month
      && d.validationStatus !== 'pending'
      && d.validationStatus !== 'checking'
  );
}

/** The reports a year needs: the core ones, plus managers insurance or a study fund when its payslips show them. */
export function requiredTypes(documents: readonly ReviewDocumentMeta[], year: number): Array<{ key: string; label: string; where: string }> {
  const found = productsInYear(documents, year);
  return [
    ...CORE_TYPES,
    ...EXTRA_TYPES.filter(t => (t.key === 'pension_managers' ? found.managers : found.study))
  ];
}

/** The pension-side report rows of a year, for the written summary and the table. */
export function pensionShortRows(documents: readonly ReviewDocumentMeta[], year: number): Array<readonly [string, string]> {
  return requiredTypes(documents, year)
    .filter(t => t.key.startsWith('pension_'))
    .map(t => [t.key, PENSION_SHORT_LABELS[t.key] ?? t.label] as const);
}

/** The annual pension report and Form 106 are issued after the year ends: due once March of the next year has passed. */
export function yearEndDocsDue(year: number, today: Date): boolean {
  return today > new Date(year + 1, 2, 31);
}

export function coverageState(facts: CoverageFacts, year: number, key: string): CoverageState {
  if (key === 'payslip') return payslipCoverageState(facts, year);
  if (key.startsWith('pension_')) {
    if (typesPresentInYear(facts.documents, year).has(key)) return 'have';
    // A waiver saved before the two kinds existed covered the whole pension type.
    if (slotWaived(facts.waivers, key, year, null) || slotWaived(facts.waivers, 'pension_report', year, null)) return 'waived';
    return key === 'pension_annual' && !yearEndDocsDue(year, facts.today) ? 'later' : 'miss';
  }
  if (typesPresentInYear(facts.documents, year).has(key)) return 'have';
  if (slotWaived(facts.waivers, key, year, null)) return 'waived';
  return key === 'form106' && !yearEndDocsDue(year, facts.today) ? 'later' : 'miss';
}

function payslipCoverageState(facts: CoverageFacts, year: number): 'have' | 'waived' | 'miss' {
  if (slotWaived(facts.waivers, 'payslip', year, null)) return 'waived';
  const months = employmentMonthsInYear(facts.period, year);
  if (!months.length) {
    return typesPresentInYear(facts.documents, year).has('payslip') ? 'have' : 'miss';
  }
  const allHave = months.every(m => hasCountedPayslip(facts.documents, year, m));
  if (allHave) return 'have';
  const allCovered = months.every(m => hasCountedPayslip(facts.documents, year, m) || slotWaived(facts.waivers, 'payslip', year, m));
  if (allCovered) return 'waived';
  return 'miss';
}

export function coverageRows(facts: CoverageFacts, year: number): CoverageRow[] {
  return requiredTypes(facts.documents, year).map(t => ({
    key: t.key,
    label: t.label,
    where: t.where,
    state: coverageState(facts, year, t.key)
  }));
}

export function coverageMeta(state: CoverageState): string {
  if (state === 'have') return 'יש';
  if (state === 'waived') return 'דולג';
  if (state === 'later') return 'עדיין לא הופק';
  return 'חסר';
}

export function payslipMonthMeta(has: boolean, waived: boolean): string {
  if (has) return 'יש';
  if (waived) return 'דולג';
  return 'לחץ אם אין';
}

/** Why a year-end document is not there yet, and when it normally arrives. */
export function laterReason(year: number, key: string): string {
  return key === 'form106'
    ? `טופס 106 מונפק רק אחרי שמסתיימת שנת המס, ב-31 בדצמבר ${year}. בדרך כלל מקבלים אותו מהמעסיק עד סוף מרץ ${year + 1}. נשלח לכם מייל תזכורת בתחילת מרץ.`
    : `הדוח השנתי מופק רק אחרי שהשנה מסתיימת, ב-31 בדצמבר ${year}. בדרך כלל מקבלים אותו מהקופה עד סוף מרץ ${year + 1}. נשלח לכם מייל תזכורת בתחילת מרץ.`;
}

export function buildYearGaps(facts: CoverageFacts): YearGap[] {
  return employmentYears(facts.period).map(year => {
    const rows = coverageRows(facts, year);
    const missing = rows.filter(r => r.state === 'miss').map(r => ({ key: r.key, label: r.label }));
    const have = rows.filter(r => r.state === 'have').map(r => ({ key: r.key, label: r.label }));
    const waived = rows.filter(r => r.state === 'waived').map(r => ({ key: r.key, label: r.label }));
    const later = rows.filter(r => r.state === 'later').map(r => ({ key: r.key, label: r.label }));
    return {
      year,
      missing,
      have,
      waived,
      later,
      ok: missing.length === 0,
      hasWaivers: waived.length > 0
    };
  });
}

export function yearCubeLabel(gap: YearGap): string {
  if (!gap.ok) return `${gap.missing.length} חסרים`;
  if (gap.hasWaivers) return 'הושלם, עם דילוגים';
  if (gap.later.length) return 'תקין עד כה';
  return 'תקין';
}

export function statusBoxTitle(gap: YearGap): string {
  if (!gap.ok) return 'חסר לשנה הזו';
  if (gap.hasWaivers) return 'הושלם, עם דילוגים: חלק מהמסמכים סומנו «אין לי»';
  if (gap.later.length) return 'יש את כל מה שאפשר לקבל עד עכשיו';
  return 'יש את כל מה שצריך לשנה';
}

/** The year's documents grouped by what they count toward: payslips, Form 106, then the pension reports. */
export function groupYearDocuments(
  documents: readonly ReviewDocumentMeta[],
  year: number,
  labelFor: (key: string) => string
): Array<{ key: string; label: string; docs: ReviewDocumentMeta[] }> {
  const docs = documents.filter(d => d.year === year);
  const keyOf = (d: ReviewDocumentMeta) => coverageKeyOf(d);
  const keys = [
    ...GROUP_ORDER.filter(k => docs.some(d => keyOf(d) === k)),
    ...new Set(docs.map(keyOf).filter(k => !GROUP_ORDER.includes(k)))
  ];
  return keys.map(key => ({
    key,
    label: GROUP_TITLES[key] ?? labelFor(key),
    docs: docs.filter(d => keyOf(d) === key).sort((a, b) => (a.month ?? 0) - (b.month ?? 0))
  }));
}

/** What the person does with a document that is waiting. */
export function documentFixHint(status: string | null | undefined): string {
  switch (status) {
    case 'unavailable': return 'לא נבדק: ללחוץ «לבדוק עכשיו», או «להמשיך בלי בדיקה».';
    case 'mismatch': return 'לא תואם את השנה או הסוג: «התאמה למה שזוהה», או «אישור ידני».';
    case 'unreadable': return 'לא קריא: «בדיקה מחדש», או החלפת קובץ בצילום או PDF חד יותר.';
    case 'checking': return 'הבדיקה לא הסתיימה: ללחוץ «בדיקה מחדש».';
    default: return 'ממתין לבדיקה: ללחוץ «בדיקה מחדש».';
  }
}

/** Why a manually chosen payslip month cannot be saved, or null when it can. */
export function manualPayslipMonthIssue(
  facts: CoverageFacts,
  year: number,
  month: number,
  excludeDocId: string,
  monthLabel: string
): string | null {
  const months = employmentMonthsInYear(facts.period, year);
  if (!months.includes(month)) {
    return `העלית תלוש ל־${monthLabel}, אבל החודש הזה לא בתקופת העסקה לשנת ${year}.`;
  }
  const alreadyHave = facts.documents.some(
    d => d.id !== excludeDocId && d.documentType === 'payslip' && d.year === year && d.month === month
  );
  if (alreadyHave) return `העלית תלוש ל־${monthLabel}, אבל החודש הזה כבר קיים ברשימה.`;
  if (slotWaived(facts.waivers, 'payslip', year, month) || slotWaived(facts.waivers, 'payslip', year, null)) {
    return `העלית תלוש ל־${monthLabel}, אבל החודש הזה מסומן כדולג — בטלו את הדילוג אם רוצים להעלות.`;
  }
  return null;
}

/** A short list for WhatsApp or email to an employer or a fund. */
export function buildShareText(facts: CoverageFacts, onlyYear?: number): string {
  const years = employmentYears(facts.period).filter(y => onlyYear == null || y === onlyYear);
  const gaps = buildYearGaps(facts);
  const parts = ['רשימת מסמכים לבדיקת העסקה', ''];
  for (const year of years) {
    const gap = gaps.find(g => g.year === year);
    const miss: string[] = [];
    const waived: string[] = [];
    const later: string[] = [];
    for (const m of employmentMonthsInYear(facts.period, year)) {
      if (hasCountedPayslip(facts.documents, year, m)) continue;
      if (slotWaived(facts.waivers, 'payslip', year, m)) waived.push(`תלוש ${m}/${year}`);
      else miss.push(`תלוש ${m}/${year}`);
    }
    const form = coverageState(facts, year, 'form106');
    if (form === 'miss') miss.push('טופס 106');
    else if (form === 'waived') waived.push('טופס 106');
    else if (form === 'later') later.push('טופס 106');
    for (const [key, label] of pensionShortRows(facts.documents, year)) {
      const state = coverageState(facts, year, key);
      if (state === 'miss') miss.push(label);
      else if (state === 'waived') waived.push(label);
      else if (state === 'later') later.push(label);
    }

    parts.push(`שנת ${year}`);
    if (!miss.length && !waived.length && gap?.ok) parts.push('  ✓ הכל קיים');
    else {
      for (const m of miss) parts.push(`  • חסר: ${m}`);
      for (const w of waived) parts.push(`  • דולג (אין לי): ${w}`);
    }
    for (const l of later) parts.push(`  • עדיין לא הופק: ${l} (השנה מסתיימת ב-31 בדצמבר, וצפוי לקבל עד סוף מרץ ${year + 1})`);
    parts.push('');
  }
  if (facts.waivers.length > 0) {
    parts.push('הערה: חלק מהמסמכים לא הושגו — החישוב מתבסס על מה שקיים.');
    parts.push('');
  }
  parts.push('תודה');
  return parts.join('\n');
}

export function buildExportRows(facts: CoverageFacts, onlyYear?: number): { rows: ExportRow[]; onlyYear?: number } | null {
  const years = employmentYears(facts.period).filter(y => onlyYear == null || y === onlyYear);
  if (!years.length) return null;

  const rows: ExportRow[] = [];
  for (const year of years) {
    for (const m of employmentMonthsInYear(facts.period, year)) {
      let status = 'חסר';
      if (hasCountedPayslip(facts.documents, year, m)) status = 'קיים';
      else if (slotWaived(facts.waivers, 'payslip', year, m)) status = 'דולג';
      rows.push({
        year: String(year),
        kind: 'תלוש שכר',
        month: hebrewMonthName(m),
        status
      });
    }
    const form = coverageState(facts, year, 'form106');
    rows.push({
      year: String(year),
      kind: 'טופס 106',
      month: '—',
      status: form === 'have' ? 'קיים' : form === 'waived' ? 'דולג' : form === 'later' ? 'עדיין לא הופק' : 'חסר'
    });
    for (const [key, kind] of pensionShortRows(facts.documents, year)) {
      const state = coverageState(facts, year, key);
      rows.push({
        year: String(year),
        kind,
        month: '—',
        status: state === 'have' ? 'קיים' : state === 'waived' ? 'דולג' : state === 'later' ? 'עדיין לא הופק' : 'חסר'
      });
    }
    rows.push({ year: '', kind: '', month: '', status: '' });
  }
  if (rows.length && !rows[rows.length - 1].year) rows.pop();
  return { rows, onlyYear };
}
