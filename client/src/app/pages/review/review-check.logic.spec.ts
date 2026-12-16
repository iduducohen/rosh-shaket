import { EmploymentMonth, EmploymentReviewCase, emptyTriplet, money } from '../../core/review.models';
import { CheckDeps, MonthLine, buildCheckYears, checkMonth, fundRows } from './review-check.logic';

function month(year: number, monthNumber: number, patch: Partial<EmploymentMonth> = {}): EmploymentMonth {
  return {
    id: `${year}-${monthNumber}`,
    periodId: 'p',
    workspaceId: 'w',
    year,
    month: monthNumber,
    grossSalary: 10000,
    pensionableSalary: 10000,
    employeePension: { ...emptyTriplet(), reported: 600, expected: 600 },
    employerPension: { ...emptyTriplet(), reported: 650, expected: 650 },
    employeeCompensation: emptyTriplet(),
    employerCompensation: { ...emptyTriplet(), reported: 833, expected: 833 },
    trainingFundEmployee: emptyTriplet(),
    trainingFundEmployer: emptyTriplet(),
    otherExpected: null,
    otherReported: null,
    otherActual: null,
    contributionDate: null,
    sourceDocumentId: null,
    confidence: 'High',
    flags: null,
    ...patch
  };
}

function line(partial: Partial<MonthLine> & Pick<MonthLine, 'kind' | 'payer' | 'amount'>): MonthLine {
  return {
    provider: null,
    ratePercent: null,
    forYear: null,
    forMonth: null,
    retro: false,
    ...partial
  };
}

const format = money;
const open: CheckDeps = { format, payslipWaived: () => false, today: new Date(2024, 5, 15) };

describe('monthly check verdicts', () => {
  const base = month(2024, 8);

  it('calls a month missing until a payslip is there, and waived when the person skipped it', () => {
    const empty = month(2024, 1, { grossSalary: null, pensionableSalary: null });
    expect(checkMonth(empty, '2024-1', false, 0, [], [], null, [], null, () => false, format).verdict).toBe('missing');
    expect(checkMonth(empty, '2024-1', false, 0, [], [], null, [], null, () => true, format).verdict).toBe('waived');
    expect(checkMonth(empty, '2024-1', false, 0, [], [], null, [], null, () => true, format).label).toBe('ינואר');
  });

  it('treats the first months without a contribution as a possible waiting period', () => {
    const none = { ...emptyTriplet(), reported: 0 };
    const early = month(2024, 1, {
      employeePension: none,
      employerPension: none,
      employerCompensation: none
    });
    const verdict = checkMonth(early, '2024-1', true, 0, [], [], null, [], null, () => false, format);
    expect(verdict.verdict).toBe('waiting');
    expect(verdict.issues[0].bad).toBeFalse();
  });

  it('flags an employee deduction below the required amount', () => {
    const low = month(2024, 8, {
      employeePension: { ...emptyTriplet(), reported: 100, expected: 600 }
    });
    const verdict = checkMonth(low, '2024-8', true, 8, [], [], null, [], null, () => false, format);
    expect(verdict.verdict).toBe('low');
    expect(verdict.issues.some(i => i.bad && i.text.includes('ניכוי העובד לפנסיה'))).toBeTrue();
  });

  it('does not blame the payslip when the fund report shows the money arrived', () => {
    const low = month(2024, 8, {
      employeePension: { ...emptyTriplet(), reported: 100, expected: 600 }
    });
    const verdict = checkMonth(
      low, '2024-8', true, 8, [], [],
      { employee: 600, employer: 650, severance: 833 },
      [], null, () => false, format
    );
    expect(verdict.verdict).toBe('ok');
    expect(verdict.issues.every(i => !i.bad)).toBeTrue();
    expect(verdict.issues[0].text).toContain('בדוח הקופה');
  });

  it('counts a missing payslip on the year, and nothing when there is no employment period', () => {
    const review = {
      period: { startDate: '2024-01-01', endDate: '2024-01-31', exitReason: 'Fired' },
      documents: [],
      months: [month(2024, 1, { grossSalary: null, pensionableSalary: null })]
    } as unknown as EmploymentReviewCase;
    const [year] = buildCheckYears(review, open);
    expect(year.missing).toBe(1);
    expect(year.months[0].verdict).toBe('missing');
    expect(buildCheckYears({ ...review, period: null }, open)).toEqual([]);
  });

  it('puts a severance line with no company on the only other company of that month', () => {
    const rows = fundRows([[
      line({ kind: 'pension', payer: 'employee', provider: 'כלל פנס', amount: 100 }),
      line({ kind: 'severance', payer: 'employer', provider: null, amount: 80 })
    ]]);
    const row = rows.find(r => r.provider === 'כלל');
    expect(row?.employee).toBe(100);
    expect(row?.severance).toBe(80);
  });
});
