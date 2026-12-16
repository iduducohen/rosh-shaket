import { ExtractedContribution, ReviewDocumentMeta } from '../../core/review.models';
import {
  CoverageFacts,
  buildExportRows,
  buildShareText,
  buildYearGaps,
  coverageState,
  documentFixHint,
  employmentMonthsInYear,
  employmentYears,
  groupYearDocuments,
  laterReason,
  manualPayslipMonthIssue,
  requiredTypes,
  statusBoxTitle,
  yearCubeLabel
} from './document-coverage';
import { fundSitesFor } from './pension-guide';
import { partitionUploads, rejectedUploadMessage, uploadAccepted, uploadRejection } from './document-upload';

function doc(partial: Partial<ReviewDocumentMeta> & Pick<ReviewDocumentMeta, 'documentType'>): ReviewDocumentMeta {
  return {
    id: partial.id ?? `${partial.documentType}-${partial.year ?? 'x'}-${partial.month ?? 'x'}`,
    year: null,
    month: null,
    source: 'upload',
    parsedOk: true,
    extractedSummary: null,
    needsManualReview: false,
    validationStatus: 'ok',
    ...partial
  };
}

function line(kind: ExtractedContribution['kind'], amount = 10): ExtractedContribution {
  return { kind, payer: 'employee', provider: 'מגדל', ratePercent: null, amount, forYear: null, forMonth: null };
}

function facts(partial: Partial<CoverageFacts> = {}): CoverageFacts {
  return {
    documents: [],
    period: { startDate: '2024-03-01', endDate: '2024-06-30' },
    waivers: [],
    today: new Date(2024, 5, 15),
    ...partial
  };
}

describe('document coverage', () => {
  it('keeps only the months that overlap the employment period', () => {
    expect(employmentMonthsInYear({ startDate: '2024-03-15', endDate: '2024-06-02' }, 2024)).toEqual([3, 4, 5, 6]);
    expect(employmentMonthsInYear(null, 2024)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(employmentYears({ startDate: '2023-11-01', endDate: '2024-02-01' })).toEqual([2023, 2024]);
    expect(employmentYears({ startDate: '2024-01-01', endDate: '2023-01-01' })).toEqual([]);
  });

  it('treats a payslip as present only after its check has finished', () => {
    const documents = [
      doc({ documentType: 'payslip', year: 2024, month: 3, validationStatus: 'pending' }),
      doc({ documentType: 'payslip', year: 2024, month: 4, validationStatus: 'ok' })
    ];
    const state = facts({ documents });
    expect(coverageState(state, 2024, 'payslip')).toBe('miss');
    expect(coverageState(facts({
      documents: [3, 4, 5, 6].map(month => doc({ documentType: 'payslip', year: 2024, month }))
    }), 2024, 'payslip')).toBe('have');
  });

  it('counts a year as waived when every missing payslip month was skipped', () => {
    const documents = [doc({ documentType: 'payslip', year: 2024, month: 3 })];
    const state = facts({
      documents,
      waivers: [4, 5, 6].map(month => ({ documentType: 'payslip', year: 2024, month }))
    });
    expect(coverageState(state, 2024, 'payslip')).toBe('waived');
    expect(coverageState(facts({ waivers: [{ documentType: 'payslip', year: 2024, month: null }] }), 2024, 'payslip')).toBe('waived');
  });

  it('waits for Form 106 and the annual pension report until the end of the following March', () => {
    const before = facts({ today: new Date(2025, 0, 15) });
    expect(coverageState(before, 2024, 'form106')).toBe('later');
    expect(coverageState(before, 2024, 'pension_annual')).toBe('later');
    expect(coverageState(before, 2024, 'pension_deposits')).toBe('miss');
    expect(laterReason(2024, 'form106')).toContain('31 בדצמבר 2024');
    expect(laterReason(2024, 'form106')).toContain('מרץ 2025');

    const after = facts({ today: new Date(2025, 3, 1) });
    expect(coverageState(after, 2024, 'form106')).toBe('miss');
    expect(coverageState(facts({
      documents: [doc({ documentType: 'form106', year: 2024 })],
      today: new Date(2025, 0, 15)
    }), 2024, 'form106')).toBe('have');
  });

  it('honors a pension waiver saved before the report kinds existed', () => {
    const state = facts({ waivers: [{ documentType: 'pension_report', year: 2024, month: null }] });
    expect(coverageState(state, 2024, 'pension_deposits')).toBe('waived');
    expect(coverageState(state, 2024, 'pension_annual')).toBe('waived');
  });

  it('asks for a managers or study-fund report only when the payslips show that product', () => {
    expect(requiredTypes([], 2024).map(t => t.key)).not.toContain('pension_managers');
    const managers = doc({
      documentType: 'payslip', year: 2024, month: 3,
      extractedContributions: [line('managers')]
    });
    expect(requiredTypes([managers], 2024).map(t => t.key)).toContain('pension_managers');
    expect(requiredTypes([managers], 2024).map(t => t.key)).not.toContain('pension_study');
  });

  it('labels a year cube from what is still missing, skipped, or not issued yet', () => {
    const open = buildYearGaps(facts())[0];
    expect(yearCubeLabel(open)).toBe(`${open.missing.length} חסרים`);
    expect(statusBoxTitle(open)).toBe('חסר לשנה הזו');

    const waiting = buildYearGaps(facts({
      documents: [3, 4, 5, 6].map(month => doc({ documentType: 'payslip', year: 2024, month }))
        .concat([
          doc({ documentType: 'form106', year: 2024 }),
          doc({ documentType: 'pension_report', pensionKind: 'deposits', year: 2024 })
        ]),
      today: new Date(2024, 5, 15)
    }))[0];
    expect(waiting.ok).toBeTrue();
    expect(waiting.later.map(r => r.key)).toContain('pension_annual');
    expect(yearCubeLabel(waiting)).toBe('תקין עד כה');
    expect(statusBoxTitle(waiting)).toBe('יש את כל מה שאפשר לקבל עד עכשיו');
  });

  it('writes the share list and the spreadsheet rows from the same coverage', () => {
    const state = facts({ documents: [doc({ documentType: 'payslip', year: 2024, month: 3 })] });
    const text = buildShareText(state);
    expect(text).toContain('חסר: תלוש 4/2024');
    expect(text).toContain('עדיין לא הופק: טופס 106');
    expect(text).not.toContain('הערה:');

    const exported = buildExportRows(state);
    expect(exported?.rows.find(r => r.month === 'מרץ')?.status).toBe('קיים');
    expect(exported?.rows.find(r => r.month === 'אפריל')?.status).toBe('חסר');
    expect(exported?.rows.find(r => r.kind === 'טופס 106')?.status).toBe('עדיין לא הופק');
    expect(exported?.rows.some(r => !r.year)).toBeFalse();
    expect(buildExportRows(facts({ period: null }))).toBeNull();
  });

  it('groups a deposit report separately from payslips and rejects a payslip month outside the job', () => {
    const documents = [
      doc({ documentType: 'payslip', year: 2024, month: 4 }),
      doc({ documentType: 'pension_report', pensionKind: 'deposits', year: 2024 })
    ];
    const groups = groupYearDocuments(documents, 2024, key => key);
    expect(groups.map(g => g.label)).toEqual(['תלושי שכר', 'דוחות הפקדות']);
    expect(manualPayslipMonthIssue(facts({ documents }), 2024, 1, 'other', 'ינואר'))
      .toContain('לא בתקופת העסקה');
    expect(manualPayslipMonthIssue(facts({ documents }), 2024, 4, 'other', 'אפריל'))
      .toContain('כבר קיים');
    expect(documentFixHint('unreadable')).toContain('בדיקה מחדש');
  });

  it('points a report at the fund site named on that year\'s payslips', () => {
    const documents = [doc({
      documentType: 'payslip', year: 2024, month: 3,
      extractedContributions: [line('pension')]
    })];
    expect(fundSitesFor(documents, 2024, 'pension_deposits')).toEqual([
      { name: 'מגדל', url: 'https://www.migdal.co.il/' }
    ]);
    expect(fundSitesFor(documents, 2024, 'pension_study')).toEqual([]);
  });
});

describe('upload files', () => {
  it('accepts a PDF or an image, including a file whose browser left the type empty', () => {
    expect(uploadAccepted({ name: 'payslip.pdf', type: 'application/pdf' })).toBeTrue();
    expect(uploadAccepted({ name: 'page.HEIC', type: '' })).toBeTrue();
    expect(uploadAccepted({ name: 'scan.jpeg', type: 'image/jpeg' })).toBeTrue();
    expect(uploadRejection({ name: 'notes.txt', type: 'text/plain' })).toBe('לא ניתן להעלות: notes.txt. רק PDF או תמונה.');

    const split = partitionUploads([
      { name: 'ok.pdf', type: 'application/pdf' },
      { name: 'nope.txt', type: 'text/plain' }
    ]);
    expect(split.ok.map(f => f.name)).toEqual(['ok.pdf']);
    expect(rejectedUploadMessage(split.rejected)).toBe('לא ניתן להעלות: nope.txt. רק PDF או תמונה.');
    expect(rejectedUploadMessage([])).toBe('');
  });
});
