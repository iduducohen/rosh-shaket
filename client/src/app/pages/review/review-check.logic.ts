import { hebrewMonthName } from '../../core/hebrew-months';
import { finalMonthParts } from '../../core/pay-components';
import { AnnualReconcile, reconcileWithForm106 } from '../../core/annual-reconcile';
import {
  DEPOSIT_LINE_LABELS,
  DepositIndex,
  buildDepositIndex,
  depositCoverage,
  depositGaps,
  depositedTotals,
  isStudyFund,
  suspectedUnread,
  unifyFunds
} from '../../core/pension-deposits';
import { ContributionKind, EmploymentMonth, EmploymentReviewCase, ExtractedContribution, ReviewDocumentMeta } from '../../core/review.models';

/** Legal floor for severance; the rules' 8.33% is full severance coverage. */
const SEVERANCE_MIN_PERCENT = 6;
/** Mandatory pension may start only after a waiting period at a new job. */
const WAITING_MONTHS = 6;
const TOLERANCE = 0.97;

export const KIND_LABELS: Record<ContributionKind, string> = {
  pension: 'קרן פנסיה', managers: 'ביטוח מנהלים', severance: 'פיצויים', disability: 'אובדן כושר עבודה', study: 'קרן השתלמות'
};

export type Verdict = 'ok' | 'low' | 'none' | 'waiting' | 'unread' | 'missing' | 'waived' | 'deposit' | 'final' | 'partial' | 'settlement';

export interface Issue { text: string; bad: boolean; }

export interface MonthLine extends ExtractedContribution { retro: boolean; }

export interface CheckMonth {
  key: string;
  month: number;
  label: string;
  gross: number | null;
  base: number | null;
  employee: number | null;
  employer: number | null;
  severance: number | null;
  study: number | null;
  verdict: Verdict;
  issues: Issue[];
  lines: MonthLine[];
}

export interface FundRow {
  key: string;
  provider: string;
  kind: string;
  employee: number;
  employer: number;
  severance: number;
}

export interface CheckYear {
  year: number;
  months: CheckMonth[];
  funds: FundRow[];
  missing: number;
  problems: number;
  unread: number;
  employeeTotal: number;
  employerTotal: number;
  form106: number | null;
  grossSum: number | null;
  /** Which funds were compared with a fund report this year, and which have none. */
  depositNote: string;
  /** The pension base is lower than the gross in some month: overtime, bonuses or expenses are not part of it. */
  basisBelowGross: boolean;
  /** Every payslip is there, but the year's gross does not match Form 106. Separate from the monthly deposit check. */
  form106Gap: boolean;
  /** The last month of work has no contribution on its payslip and is waiting for a closer look. */
  finalMonthOpen: boolean;
  /** Months whose payslip is there but a line that every month has was not read from it. */
  partial: number;
  /** The year payslips against the per-fund totals printed on Form 106. */
  reconcile: AnnualReconcile | null;
}

export interface CheckDeps {
  format: (value: number | null | undefined) => string;
  payslipWaived: (year: number, month: number) => boolean;
  /** Used for "a deposit can still be on its way". Defaults to the moment of the call. */
  today?: Date;
}

/** One row per year of the employment, with a verdict for every month. */
export function buildCheckYears(review: EmploymentReviewCase, deps: CheckDeps): CheckYear[] {
  const period = review.period;
  if (!period) return [];
  const format = deps.format;
  const today = deps.today ?? new Date();
  const start = new Date(period.startDate + 'T00:00:00');

  const linesByMonth = new Map<string, MonthLine[]>();
  for (const d of review.documents) {
    if (d.documentType !== 'payslip' || d.year == null || d.month == null) continue;
    for (const c of d.extractedContributions ?? []) {
      const key = `${c.forYear ?? d.year}-${c.forMonth ?? d.month}`;
      const retro = c.forMonth != null && (c.forMonth !== d.month || (c.forYear ?? d.year) !== d.year);
      linesByMonth.set(key, [...(linesByMonth.get(key) ?? []), { ...c, retro }]);
    }
  }

  const depositIndex = buildDepositIndex(review.documents);
  const resolveFund = unifyFunds([...linesByMonth.values()].flat().map(l => l.provider));
  const monthBefore = (y: number, m: number, back: number) => {
    const index = y * 12 + (m - 1) - back;
    return `${Math.floor(index / 12)}-${(index % 12) + 1}`;
  };
  const endYear = Number(period.endDate.slice(0, 4));
  const endMonth = Number(period.endDate.slice(5, 7));
  // Someone still working has no "final month": the period only ends at the latest payslip.
  const ongoing = period.exitReason === 'Ongoing';

  const byYear = new Map<number, EmploymentMonth[]>();
  for (const m of review.months) byYear.set(m.year, [...(byYear.get(m.year) ?? []), m]);

  return [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([year, rows]) => {
    const months = [...rows].sort((a, b) => a.month - b.month).map(m => {
      const key = `${year}-${m.month}`;
      const hasPayslip = review.documents.some(d => d.documentType === 'payslip' && d.year === year && d.month === m.month);
      const monthIndex = (year - start.getFullYear()) * 12 + (m.month - 1 - start.getMonth());
      return checkMonth(
        m, key, hasPayslip, monthIndex, linesByMonth.get(key) ?? [],
        depositIssues(depositIndex, year, m.month, format, today),
        depositedTotals(depositIndex, year, m.month),
        suspectedUnread(
          linesByMonth.get(key) ?? [],
          linesByMonth.get(monthBefore(year, m.month, 1)) ?? [],
          linesByMonth.get(monthBefore(year, m.month, 2)) ?? [],
          resolveFund,
          linesByMonth.get(monthBefore(year, m.month, -1))
        ).map(l => `${l.company}: ${unreadLabel(l)} ${format(l.amount)}`),
        finalMonthInfo(review.documents, year, m.month, !ongoing && year === endYear && m.month === endMonth),
        deps.payslipWaived,
        format
      );
    });
    const yearLines = months.flatMap(m => m.lines);
    const grosses = months.map(m => m.gross).filter((v): v is number => v != null);
    const form106 = review.documents.find(d => d.documentType === 'form106' && d.year === year)?.extractedAnnualGross ?? null;
    const grossSum = grosses.length ? sum(grosses) : null;
    const missingMonths = months.filter(m => m.verdict === 'missing').length;
    return {
      year,
      months,
      funds: fundRows(months.map(m => m.lines)),
      missing: months.filter(m => m.verdict === 'missing').length,
      problems: months.filter(m => m.verdict === 'low' || m.verdict === 'none' || m.verdict === 'deposit').length,
      unread: months.filter(m => m.verdict === 'unread').length,
      employeeTotal: sum(yearLines.filter(l => l.payer === 'employee').map(l => l.amount)),
      employerTotal: sum(yearLines.filter(l => l.payer === 'employer').map(l => l.amount)),
      form106,
      grossSum,
      finalMonthOpen: months.some(m => m.verdict === 'final' || m.verdict === 'settlement'),
      reconcile: reconcileWithForm106(review.documents, year, { allPayslipsPresent: missingMonths === 0 }),
      partial: months.filter(m => m.verdict === 'partial').length,
      form106Gap: missingMonths === 0 && form106 != null && grossSum != null && Math.abs(form106 - grossSum) / form106 > 0.03,
      depositNote: depositNote(depositIndex, year),
      basisBelowGross: months.some(m => m.gross != null && m.base != null && m.gross - m.base > 1)
    };
  });
}

export function checkMonth(
  m: EmploymentMonth,
  key: string,
  hasPayslip: boolean,
  monthIndex: number,
  lines: MonthLine[],
  deposits: Issue[],
  received: { employee: number; employer: number; severance: number } | null,
  suspected: string[],
  finalMonth: { notice: number; vacation: number; base: number | null; settlement: boolean } | null,
  payslipWaived: (year: number, month: number) => boolean,
  format: (value: number | null | undefined) => string
): CheckMonth {
  const base = m.pensionableSalary ?? m.grossSalary;
  const employee = m.employeePension.reported;
  const employer = m.employerPension.reported;
  const severance = m.employerCompensation.reported;
  const studyEmp = m.trainingFundEmployee.reported;
  const studyEr = m.trainingFundEmployer.reported;
  const study = studyEmp == null && studyEr == null ? null : (studyEmp ?? 0) + (studyEr ?? 0);
  const row = { key, month: m.month, label: hebrewMonthName(m.month), gross: m.grossSalary, base, employee, employer, severance, study, lines };

  if (!hasPayslip && m.grossSalary == null) {
    const waived = payslipWaived(m.year, m.month);
    return { ...row, verdict: waived ? 'waived' : 'missing', issues: [] };
  }
  // A final settlement is not a month of work: it pays notice and a vacation redemption, with no regular contribution
  // table. It is shown for what it is, and not compared with the months of salary.
  if (finalMonth?.settlement) {
    const arrived = received ? received.employee + received.employer + received.severance : 0;
    if (arrived > 0) {
      return { ...row, verdict: 'ok', issues: [{
        text: `זה תלוש גמר חשבון. בדוח הקופה הופקדו ${format(arrived)} לחודש הזה.`, bad: false }] };
    }
    const parts: string[] = [];
    if (finalMonth.notice > 0) parts.push(`חלף הודעה מוקדמת ${format(finalMonth.notice)}`);
    if (finalMonth.vacation > 0) parts.push(`פדיון חופשה ${format(finalMonth.vacation)}`);
    const what = parts.length ? `הוא כולל ${parts.join(' ו')}. ` : 'הוא כולל תשלומי סיום. ';
    return { ...row, verdict: 'settlement', issues: [{
      text: `זה תלוש גמר חשבון, לא תלוש שכר של חודש רגיל. ${what}` +
        'בתלוש לא מופיעה הפרשה על רכיבים אלה. על הודעה מוקדמת ועל פדיון חופשה בדרך כלל חלה חובת הפרשה, אבל זה תלוי בחוזה ובהסכם. ' +
        'כדאי לבדוק מול המעסיק ובדוח הקופה כשיגיע, כי הפקדה על חודש אחרון מגיעה לפעמים באיחור.',
      bad: false }] };
  }
  if (employee == null && employer == null && severance == null) {
    return { ...row, verdict: 'unread', issues: [{ text: 'שורות ההפרשה בתלוש עדיין לא נקראו — לחצו «בדיקה מחדש» על התלוש בשלב המסמכים.', bad: false }] };
  }

  if (!employee && !employer && !severance) {
    if (monthIndex < WAITING_MONTHS) {
      return {
        ...row,
        verdict: 'waiting',
        issues: [{
          text: 'אין הפרשה לפנסיה בחודש הזה. בתחילת עבודה מותרת תקופת המתנה (עד 6 חודשים, או 3 אם הייתה לכם קופה). ' +
            'אם בסוף התקופה לא הופרש רטרואקטיבית לחודשים האלה — זה חוב של המעסיק.',
          bad: false
        }]
      };
    }
    // The last month: notice pay, vacation redemption and recuperation are paid, and the contributions on them
    // often come separately or later. It is a question to ask, not a verdict.
    if (finalMonth) {
      const arrived = received ? received.employee + received.employer + received.severance : 0;
      if (arrived > 0) {
        return { ...row, verdict: 'ok', issues: [{
          text: `בחודש הסיום לא נקראה הפרשה בתלוש, אבל בדוח הקופה הופקדו ${format(arrived)}.`, bad: false }] };
      }
      const parts: string[] = [];
      if (finalMonth.notice > 0) parts.push(`חלף הודעה מוקדמת ${format(finalMonth.notice)}`);
      if (finalMonth.vacation > 0) parts.push(`פדיון חופשה ${format(finalMonth.vacation)}`);
      const text = parts.length
        ? `חודש הסיום: התשלום כולל ${parts.join(' ו')}. על רכיבים אלה בדרך כלל חלה חובת הפרשה לפנסיה (בבסיס של ${format(finalMonth.base ?? 0)}), ובתלוש לא נקראה הפרשה. ` +
          'הפקדה על חודש אחרון מגיעה לפעמים באיחור, ולכן כדאי לבדוק בדוח הקופה. אם אין שם הפקדה, כדאי לפנות למעסיק.'
        : 'חודש הסיום: לא נקראה הפרשה בתלוש. הפקדה על חודש אחרון מגיעה לפעמים באיחור, ולכן כדאי לבדוק בדוח הקופה. אם אין שם הפקדה, כדאי לפנות למעסיק.';
      return { ...row, verdict: 'final', issues: [{ text, bad: false }] };
    }
    return { ...row, verdict: 'none', issues: [{ text: 'לא הופרש כלום לפנסיה ולפיצויים בחודש הזה.', bad: true }] };
  }

  const issues: Issue[] = [];
  const short = (reported: number | null, expected: number | null) =>
    expected != null && expected > 0 && (reported ?? 0) < expected * TOLERANCE;
  // The fund's own report is the proof: money that reached the fund meets the minimum even when the payslip
  // of that month does not show it (a deduction can come as a retroactive line on the next month's payslip).
  const arrived = (got: number | undefined, expected: number | null) =>
    received != null && got != null && expected != null && expected > 0 && got >= expected * TOLERANCE;
  const notRead = (what: string, got: number) =>
    `${what}: לא נקרא בתלוש של החודש הזה, אבל בדוח הקופה הופקדו ${format(got)}. כנראה הוא מופיע בתלוש אחר כהפרשים.`;
  if (short(employee, m.employeePension.expected)) {
    if (arrived(received?.employee, m.employeePension.expected)) {
      issues.push({ text: notRead('ניכוי העובד לפנסיה', received!.employee), bad: false });
    } else {
      issues.push({ text: `ניכוי העובד לפנסיה נמוך מהחובה: ${format(employee ?? 0)} במקום ${format(m.employeePension.expected)}.`, bad: true });
    }
  }
  if (short(employer, m.employerPension.expected)) {
    if (arrived(received?.employer, m.employerPension.expected)) {
      issues.push({ text: notRead('הפרשת המעסיק לתגמולים', received!.employer), bad: false });
    } else {
      issues.push({ text: `הפרשת המעסיק לתגמולים נמוכה מהחובה: ${format(employer ?? 0)} במקום ${format(m.employerPension.expected)}.`, bad: true });
    }
  }
  if (base) {
    const sevPct = (severance ?? 0) / base * 100;
    if (sevPct < SEVERANCE_MIN_PERCENT * TOLERANCE) {
      if (arrived(received?.severance, base * SEVERANCE_MIN_PERCENT / 100)) {
        issues.push({ text: notRead('הפרשה לפיצויים', received!.severance), bad: false });
      } else {
        issues.push({ text: `הפרשה לפיצויים ${sevPct.toFixed(2)}% — נמוך מהמינימום (${SEVERANCE_MIN_PERCENT}%).`, bad: true });
      }
    } else if (sevPct < 8.33 * TOLERANCE) {
      issues.push({ text: `פיצויים ${sevPct.toFixed(2)}% (לא 8.33%). אם פוטרתם — המעסיק צריך להשלים את ההפרש בסיום.`, bad: false });
    }
  }
  const lawBad = issues.some(i => i.bad);
  // A line the months before always had, and this month lacks: first suspect the reading, not the employer.
  if (lawBad && suspected.length) {
    return {
      ...row,
      verdict: 'partial',
      issues: [
        {
          text: `בחודשים הקודמים הופיעו שורות שלא נקראו בחודש הזה: ${suspected.join(' · ')}. כנראה הן בתלוש ולא נקראו, ולכן המסקנה לא סופית. ` +
            'לחצו «בדיקה מחדש» על התלוש בשלב המסמכים, ובדקו מול הקובץ.',
          bad: false
        },
        ...issues.map(i => ({ ...i, bad: false }))
      ]
    };
  }
  issues.push(...deposits);
  const verdict: Verdict = lawBad ? 'low' : deposits.some(i => i.bad) ? 'deposit' : 'ok';
  return { ...row, verdict, issues };
}

/**
 * The last month of the job, or a payslip that is a final settlement wherever it falls, with what it pays.
 */
export function finalMonthInfo(
  docs: readonly ReviewDocumentMeta[], year: number, month: number, isLastMonth: boolean
): { notice: number; vacation: number; base: number | null; settlement: boolean } | null {
  const doc = docs.find(d => d.documentType === 'payslip' && d.year === year && d.month === month);
  const settlement = doc?.isSettlement === true;
  if (!settlement && !isLastMonth) return null;
  return { ...finalMonthParts(doc?.extractedComponents), settlement };
}

function unreadLabel(l: { kind: string; payer: string; provider?: string | null }): string {
  if (isStudyFund({ kind: l.kind, provider: l.provider ?? null })) return l.payer === 'employee' ? 'קרן השתלמות, עובד' : 'קרן השתלמות, מעסיק';
  switch (l.kind) {
    case 'severance': return 'פיצויים';
    case 'disability': return 'אובדן כושר עבודה';
    case 'managers': return l.payer === 'employee' ? 'ביטוח מנהלים, עובד' : 'ביטוח מנהלים, מעסיק';
    default: return l.payer === 'employee' ? 'ניכוי עובד לפנסיה' : 'הפרשת מעסיק לפנסיה';
  }
}

function depositIssues(index: DepositIndex, year: number, month: number, format: (value: number | null | undefined) => string, now: Date): Issue[] {
  const monthsAgo = now.getFullYear() * 12 + now.getMonth() + 1 - (year * 12 + month);
  return depositGaps(index, year, month).map(g => {
    const label = `${DEPOSIT_LINE_LABELS[g.line]} ל${g.fund}`;
    const text = g.deposited === 0
      ? `${label}: בתלוש ${format(g.reported)}, ובדוח הקופה לא נמצאה הפקדה לחודש הזה.`
      : `${label}: בתלוש ${format(g.reported)}, ובדוח הקופה הופקדו ${format(g.deposited)}. חסרים ${format(g.reported - g.deposited)}.`;
    return monthsAgo <= 2
      ? { text: text + ' החודש עדיין קרוב, וההפקדה יכולה להיקלט עד חודשיים אחרי.', bad: false }
      : { text, bad: true };
  });
}

function depositNote(index: DepositIndex, year: number): string {
  const { checked, unchecked } = depositCoverage(index, year);
  if (!checked.length) return '';
  const head = `ההפקדות הושוו לדוחות של: ${checked.join(', ')}.`;
  return unchecked.length
    ? `${head} אין דוח עבור: ${unchecked.join(', ')}, ולכן ההפקדות שלה לא נבדקו. אפשר להעלות דוח הפקדות שלה בשלב המסמכים.`
    : head;
}

/**
 * One row per company and product. Payslips print fund names cut short ("מגד", "כלל פנס", "פיצ מגד"), so the
 * spellings are merged into the company, and a severance line with no company goes to the only company of
 * that month that has none.
 */
export function fundRows(perMonth: MonthLine[][]): FundRow[] {
  const resolve = unifyFunds(perMonth.flat().map(l => l.provider));
  const rows = new Map<string, FundRow>();
  // The same amount recurs every month, so a line with no company is the company that has it named elsewhere.
  const amountKey = (l: MonthLine) => `${isStudyFund(l) ? 'study' : l.kind}|${l.payer}|${l.amount.toFixed(2)}`;
  const owners = new Map<string, Set<string>>();
  for (const l of perMonth.flat()) {
    const company = resolve(l.provider);
    if (!company) continue;
    const set = owners.get(amountKey(l)) ?? new Set<string>();
    set.add(company);
    owners.set(amountKey(l), set);
  }
  const add = (company: string, l: MonthLine) => {
    const kind = isStudyFund(l) ? KIND_LABELS.study : l.kind === 'managers' ? KIND_LABELS.managers : KIND_LABELS.pension;
    const key = `${company}|${kind}`;
    const row = rows.get(key) ?? { key, provider: company, kind, employee: 0, employer: 0, severance: 0 };
    if (l.payer === 'employee') row.employee += l.amount;
    else if (l.kind === 'severance' && !isStudyFund(l)) row.severance += l.amount;
    else row.employer += l.amount;
    rows.set(key, row);
  };
  for (const lines of perMonth) {
    const named = lines.map(l => ({ l, company: resolve(l.provider) }));
    const companies = [...new Set(named.filter(x => x.company && !isStudyFund(x.l)).map(x => x.company))];
    for (const x of named) {
      let company = x.company;
      if (!company) {
        const same = owners.get(amountKey(x.l));
        if (same?.size === 1) company = [...same][0];
      }
      if (!company && x.l.kind === 'severance') {
        const free = companies.filter(c => !named.some(y => y.company === c && y.l.kind === 'severance'));
        if (free.length === 1) company = free[0];
      }
      add(company || 'ללא שם קופה בתלוש', x.l);
    }
  }
  return [...rows.values()].sort((p, q) => p.provider.localeCompare(q.provider, 'he') || p.kind.localeCompare(q.kind, 'he'));
}

function sum(values: number[]): number {
  return Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100;
}
