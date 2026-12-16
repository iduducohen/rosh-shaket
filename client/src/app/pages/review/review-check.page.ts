import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ContributionKind, FundKind } from '../../core/review.models';
import { ReviewStore } from '../../core/review.store';
import { ReadingProblemsComponent } from '../../core/reading-problems.component';
import { UpgradeNoticeComponent } from '../../core/upgrade-notice.component';
import { findReadingProblems } from '../../core/reading-problems';
import { verifiedYears } from '../../core/annual-reconcile';
import { summarizeProducts, totalOf } from '../../core/product-summary';
import { ReviewStepNavComponent } from './review-step-nav.component';
import { CheckYear, KIND_LABELS, Verdict, buildCheckYears } from './review-check.logic';

const FUND_LABELS: Record<FundKind, string> = { Pension: 'פנסיה', Severance: 'פיצויים', Study: 'קרן השתלמות', Managers: 'ביטוח מנהלים' };

@Component({
  selector: 'app-review-check',
  standalone: true,
  imports: [RouterLink, ReviewStepNavComponent, ReadingProblemsComponent, UpgradeNoticeComponent],
  styles: [`
    .lead { color: var(--ion-color-primary); font-weight: 700; margin: 0 0 6px; }
    .hint { font-size: 13.5px; color: var(--ion-color-medium); margin: 0 0 14px; line-height: 1.5; }
    .notice {
      border: 1px solid var(--rs-line); border-radius: 12px; background: var(--rs-soft);
      padding: 10px 14px; font-size: 13.5px; line-height: 1.5; margin: 0 0 16px;
    }
    .notice a { color: var(--ion-color-primary); font-weight: 700; }
    h3.section { margin: 24px 0 10px; font-size: 18px; }
    h4 { margin: 16px 0 6px; font-size: 14.5px; }
    h4.funds-title { margin: 22px 0 6px; font-size: 20px; font-weight: 800; color: var(--ion-color-primary); }
    table.funds-table th { font-size: 13.5px; font-weight: 800; color: var(--ion-text-color); border-bottom: 2px solid var(--rs-line); padding-bottom: 8px; }

    .year-list { display: flex; flex-direction: column; gap: 10px; }
    .year-card { box-shadow: var(--rs-card-shadow); border: 1.5px solid var(--rs-line); border-radius: 14px; background: var(--ion-item-background); overflow: hidden; }
    .year-card.ok { border-color: color-mix(in srgb, var(--ion-color-success) 45%, var(--rs-line)); }
    .year-card.bad { border-color: color-mix(in srgb, var(--ion-color-danger) 35%, var(--rs-line)); }
    .year-head {
      width: 100%; border: 0; background: transparent; color: inherit; cursor: pointer; font: inherit;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; text-align: start;
    }
    .year-head b { font-size: 16px; }
    .meta { font-size: 12.5px; color: var(--ion-color-medium); }
    .good { color: var(--ion-color-success-shade, #1a7a3c); font-weight: 700; }
    .bad-t { color: var(--ion-color-danger); font-weight: 700; }
    .warn-t { color: var(--ion-color-warning-shade, #8a6d00); font-weight: 700; }
    .year-body { padding: 4px 16px 16px; border-top: 1px solid var(--rs-line); }

    .totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 12px 0 4px; }
    .totals div { background: var(--rs-soft); border-radius: 10px; padding: 10px 12px; }
    .totals span { display: block; font-size: 12.5px; color: var(--ion-color-medium); margin-bottom: 2px; }
    .totals b { font-size: 15px; }

    .tbl-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th { font-size: 12.5px; font-weight: 600; color: var(--ion-color-medium); text-align: start; padding: 6px; white-space: nowrap; }
    td { padding: 8px 6px; border-top: 1px solid var(--rs-line); white-space: nowrap; }
    td.n { font-weight: 700; font-variant-numeric: tabular-nums; }
    td.unk { color: var(--ion-color-medium); }
    tr.month { cursor: pointer; }
    tr.month:hover td { background: var(--rs-soft); }
    tr.detail td { background: var(--rs-soft); white-space: normal; padding: 10px 12px; }
    .issues { margin: 0; padding: 0; list-style: none; font-size: 12.5px; line-height: 1.45; }
    .issues li.bad { color: var(--ion-color-danger); }
    .issues li.warn { color: var(--ion-color-warning-shade, #8a6d00); }
    .lines { margin-top: 8px; }
    .lines td { border-top-color: color-mix(in srgb, var(--rs-line) 60%, transparent); background: transparent; padding: 5px 6px; }
    .retro { font-size: 12.5px; color: var(--ion-color-medium); }

    .tag { display: inline-block; font-size: 12.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
    .tag.ok { background: rgba(var(--ion-color-success-rgb, 45, 170, 90), .12); color: var(--ion-color-success-shade, #1a7a3c); }
    .tag.low, .tag.none, .tag.missing, .tag.deposit { background: rgba(var(--ion-color-danger-rgb, 235, 68, 90), .1); color: var(--ion-color-danger); }
    .tag.waiting, .tag.final, .tag.partial, .tag.settlement { background: rgba(var(--ion-color-warning-rgb, 255, 196, 9), .16); color: var(--ion-color-warning-shade, #8a6d00); }
    .tag.unread, .tag.waived { background: var(--rs-soft); color: var(--ion-color-medium); }
    .tag a { color: inherit; }

    .compare { margin: 12px 0 0; font-size: 13px; line-height: 1.5; }

    .funds { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
    .fund { box-shadow: var(--rs-card-shadow); border: 1px solid var(--rs-line); border-radius: 12px; padding: 12px 14px; background: var(--ion-item-background); }
    .fund b { display: block; font-size: 14px; }
    .fund .amt { font-size: 18px; font-weight: 800; margin: 4px 0; }
    .fund .small { font-size: 12px; color: var(--ion-color-medium); line-height: 1.4; }
    .funds.sums { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
    .fund.sum.fine { border-color: color-mix(in srgb, var(--ion-color-success) 45%, var(--rs-line)); }
    .fund.sum.alert { border-color: color-mix(in srgb, var(--ion-color-danger) 45%, var(--rs-line)); }
    .fund table.mini { width: 100%; margin: 8px 0 6px; font-size: 12.5px; }
    .fund table.mini th { font-size: 11.5px; padding: 2px 4px; }
    .fund table.mini td { padding: 3px 4px; white-space: nowrap; border-top: 1px solid var(--rs-line); }
    .fund table.mini td:not(:first-child) { font-weight: 700; font-variant-numeric: tabular-nums; }
    .fund .verdict { margin: 4px 0 0; font-size: 12.5px; line-height: 1.45; }
    .fund .verdict.good { color: var(--ion-color-success-shade, #1a7a3c); font-weight: 700; }
    .fund .verdict.small { color: var(--ion-color-medium); }
  `],
  template: `
    <h2>מה הופרש לכם</h2>
    <p class="lead">כמה אתם והמעסיק הפרשתם, לאיזו קופה, והאם זה לפי החוק.</p>
    <p class="hint">
      הכול נקרא מהתלושים. <b>עובד</b> = מה שנוכה מהשכר שלכם. <b>מעסיק</b> = מה שהמעסיק הפריש לתגמולים (כולל אובדן כושר עבודה).
      <b>פיצויים</b> = הפרשת המעסיק לפיצויים. לחצו על חודש לפירוט לפי קופה.
    </p>

    @if (needsReread()) {
      <p class="notice">
        חלק מהתלושים נבדקו לפני שהמערכת קראה את שורות ההפרשה. כדי לראות אותן —
        <a routerLink="/review/documents">בשלב המסמכים</a> לחצו «בדיקה מחדש» על התלושים.
      </p>
    }

    @if (!years().length) {
      <p class="notice">עדיין אין נתונים. <a routerLink="/review/documents">להעלאת מסמכים</a></p>
    } @else {
      <app-upgrade-notice />
      <app-reading-problems [problems]="readingProblems()" />
      <div class="year-list">
        @for (y of years(); track y.year) {
          <div class="year-card" [class.ok]="!y.missing && !y.problems && !y.unread && !y.partial" [class.bad]="y.missing || y.problems">
            <button type="button" class="year-head" (click)="toggleYear(y.year)" [attr.aria-expanded]="openYear() === y.year">
              <span>
                <b>{{ y.year }}</b>
                <div class="meta">
                  @if (y.unread && !y.missing && !y.problems) {
                    <span>{{ monthsText(y.unread) }} עוד לא נקראו מהתלושים</span>
                  } @else if (y.partial && !y.missing && !y.problems) {
                    <span class="warn-t">{{ monthsText(y.partial) }} עם שורה שלא נקראה מהתלוש. בדיקה מחדש של התלוש תבהיר</span>
                  } @else if (!y.missing && !y.problems) {
                    <span class="good">ההפרשות תקינות בכל החודשים</span>
                    @if (y.form106Gap) { <span class="warn-t"> · אבל יש פער בין התלושים לטופס 106</span> }
                    @if (y.finalMonthOpen) { <span class="warn-t"> · חודש הסיום דורש בירור הפרשה</span> }
                  } @else {
                    @if (y.problems) { <span class="bad-t">{{ monthsText(y.problems) }} עם הפרשה חסרה או נמוכה</span> }
                    @if (y.problems && y.missing) { · }
                    @if (y.missing) { <span class="bad-t">{{ y.missing === 1 ? 'תלוש אחד חסר' : y.missing + ' תלושים חסרים' }}</span> }
                  }
                </div>
              </span>
              <span class="meta" aria-hidden="true">{{ openYear() === y.year ? '▾' : '◂' }}</span>
            </button>

            @if (openYear() === y.year) {
              <div class="year-body">
                @if (y.depositNote) { <p class="hint">{{ y.depositNote }}</p> }
                <div class="totals">
                  <div><span>אתם הפרשתם</span><b>{{ store.fmt(y.employeeTotal) }}</b></div>
                  <div><span>המעסיק הפריש (כולל פיצויים)</span><b>{{ store.fmt(y.employerTotal) }}</b></div>
                </div>

                @if (y.funds.length) {
                  <h4 class="funds-title">לאן הלך הכסף</h4>
                  <p class="hint">סיכום ההפרשות של השנה לפי קופה, מתוך שורות ההפרשה בתלושים. התלוש מדפיס שמות קופה חתוכים, ולכן אוחדו לפי החברה.</p>
                  <div class="tbl-wrap">
                    <table class="funds-table">
                      <thead><tr><th>קופה</th><th>סוג</th><th>עובד</th><th>מעסיק</th><th>פיצויים</th></tr></thead>
                      <tbody>
                        @for (f of y.funds; track f.key) {
                          <tr>
                            <td>{{ f.provider }}</td>
                            <td>{{ f.kind }}</td>
                            <td class="n">{{ amount(f.employee) }}</td>
                            <td class="n">{{ amount(f.employer) }}</td>
                            <td class="n">{{ amount(f.severance) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }

                <h4>חודש אחרי חודש</h4>
                <div class="tbl-wrap">
                  <table>
                    <thead>
                      <tr><th>חודש</th><th>ברוטו</th><th>בסיס לפנסיה</th><th>עובד</th><th>מעסיק</th><th>פיצויים</th><th>השתלמות</th><th>בדיקה</th></tr>
                    </thead>
                    <tbody>
                      @for (m of y.months; track m.key) {
                        <tr class="month" (click)="toggleMonth(m.key)" [attr.aria-expanded]="openMonth() === m.key">
                          <td>{{ m.label }}</td>
                          <td class="n" [class.unk]="m.gross == null">{{ cell(m.gross) }}</td>
                          <td class="n" [class.unk]="m.base == null">{{ cell(m.base) }}</td>
                          <td class="n" [class.unk]="m.employee == null">{{ withRate(m.employee, m.base) }}</td>
                          <td class="n" [class.unk]="m.employer == null">{{ withRate(m.employer, m.base) }}</td>
                          <td class="n" [class.unk]="m.severance == null">{{ withRate(m.severance, m.base) }}</td>
                          <td class="n" [class.unk]="m.study == null">{{ cell(m.study) }}</td>
                          <td>
                            <span class="tag" [class]="m.verdict">
                              @if (m.verdict === 'missing') { <a routerLink="/review/documents" (click)="$event.stopPropagation()">חסר תלוש</a> }
                              @else { {{ verdictLabel(m.verdict) }} }
                            </span>
                          </td>
                        </tr>
                        @if (openMonth() === m.key) {
                          <tr class="detail">
                            <td colspan="8">
                              @if (m.issues.length) {
                                <ul class="issues">
                                  @for (i of m.issues; track i.text) { <li [class.bad]="i.bad" [class.warn]="!i.bad">{{ i.text }}</li> }
                                </ul>
                              }
                              @if (m.lines.length) {
                                <table class="lines">
                                  <thead><tr><th>קופה</th><th>רכיב</th><th>מי</th><th>אחוז</th><th>סכום</th></tr></thead>
                                  <tbody>
                                    @for (l of m.lines; track $index) {
                                      <tr>
                                        <td>{{ l.provider || '—' }}</td>
                                        <td>{{ kindLabel(l.kind) }}</td>
                                        <td>{{ l.payer === 'employee' ? 'עובד' : 'מעסיק' }}</td>
                                        <td>{{ l.ratePercent != null ? l.ratePercent + '%' : '—' }}</td>
                                        <td class="n">
                                          {{ store.fmt(l.amount) }}
                                          @if (l.retro) { <span class="retro">· הפרש מתלוש מאוחר יותר</span> }
                                        </td>
                                      </tr>
                                    }
                                  </tbody>
                                </table>
                              } @else if (!m.issues.length) {
                                <span class="meta">אין שורות הפרשה לחודש הזה.</span>
                              }
                            </td>
                          </tr>
                        }
                      }
                    </tbody>
                  </table>
                </div>

                @if (y.basisBelowGross) {
                  <p class="hint basis">
                    <b>למה הברוטו גבוה מהבסיס לפנסיה?</b>
                    ההפרשות מחושבות על המשכורת בלבד («בסיס לפנסיה»), ולא על שעות נוספות, בונוסים או החזרי הוצאות, גם כשהם קבועים כל חודש.
                    ככלל זה תקין כשכך נקבע בחוזה ההעסקה או בהסכם. כדאי לוודא מול החוזה, ואם כתוב בו אחרת, ההפרשות צריכות לחול גם על התוספות.
                  </p>
                }

                @if (y.reconcile; as rc) {
                  <h4>השוואה לטופס 106 לפי קופה</h4>
                  @if (rc.state !== 'ready') {
                    <p class="hint">{{ rc.text }} <a routerLink="/review/documents">לשלב המסמכים</a></p>
                  } @else {
                    <p class="hint">
                      בטופס 106 מופיע, לכל קופה, מה שהופרש לה במשך כל השנה. סכום התלושים של אותה קופה צריך להיות זהה.
                      @if (!rc.complete) { <b>חסרים תלושים בשנה הזו, ולכן ההשוואה חלקית ואפשר לצפות לפער.</b> }
                    </p>
                    <div class="tbl-wrap">
                      <table class="funds-table">
                        <thead>
                          <tr><th>קופה</th><th>סוג</th><th>עובד: תלושים</th><th>עובד: טופס 106</th><th>מעסיק: תלושים</th><th>מעסיק: טופס 106</th><th>בדיקה</th></tr>
                        </thead>
                        <tbody>
                          @for (row of rc.rows; track row.company + row.label) {
                            <tr>
                              <td>{{ row.company }}</td>
                              <td>{{ row.label }}</td>
                              <td class="n">{{ amount(row.payslipEmployee) }}</td>
                              <td class="n">{{ row.formEmployee == null ? '—' : amount(row.formEmployee) }}</td>
                              <td class="n">{{ amount(row.payslipEmployer) }}</td>
                              <td class="n">{{ row.formEmployer == null ? '—' : amount(row.formEmployer) }}</td>
                              <td><span class="tag" [class]="row.match ? 'ok' : (row.formEmployee == null ? 'unread' : 'low')">{{ row.match ? 'תואם' : (row.formEmployee == null ? 'לא בטופס' : 'פער') }}</span></td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                    @if (rc.mismatches) {
                      <p class="hint">
                        <b>{{ rc.mismatches === 1 ? 'יש קופה אחת עם פער' : 'יש ' + rc.mismatches + ' קופות עם פער' }}.</b>
                        ייתכן שתלוש נקרא לא נכון או שורה לא נקראה, ייתכן שחסר תלוש, וייתכן שהטופס נקרא לא נכון.
                        בדקו את התלושים של השנה בשלב המסמכים, ובצעו בדיקה מחדש לתלוש שנראה חשוד.
                        <a routerLink="/review/documents">לשלב המסמכים</a>
                      </p>
                    }
                  }
                }

                @if (y.form106 != null && y.grossSum != null) {
                  <p class="compare">
                    ברוטו לפי טופס 106: <b>{{ store.fmt(y.form106) }}</b> · ברוטו לפי התלושים: <b>{{ store.fmt(y.grossSum) }}</b>
                    @if (y.missing) {
                      <br><span class="meta">חסרים תלושים לשנה הזו, לכן הסכומים לא אמורים להתאים עדיין.</span>
                    } @else if (form106Diff(y) > 0.03) {
                      <br><span class="warn-t">הפרש של {{ store.fmt(y.form106 - y.grossSum) }}. זו בדיקה נפרדת מההפרשות: ייתכן שתלוש נקרא לא נכון או שיש תשלום שאינו בתלושים שהועלו.</span>
                      <br><span class="meta">בטופס 106 מופיעים כמה סכומים (הכנסה חייבת רגילה, שעות נוספות, החזר הוצאות). ההשוואה היא ל«משכורת חייבת במס», הסך של כולם.</span>
                    } @else {
                      <br><span class="good">תואם לטופס 106.</span>
                    }
                  </p>
                }
              </div>
            }
          </div>
        }
      </div>

      <h3 class="section">סיכום ההפקדות לפי תלושים ודוחות</h3>
      @if (summaryCards().length) {
        <p class="hint">
          סכום ההפרשות בכל התלושים והדוחות שהעליתם, לפי סוג קופה. ההשוואה היא רק לקופות ולשנים שיש להן דוח,
          ובלי החודשיים האחרונים, כי הפקדה מגיעה באיחור.
        </p>
        <div class="funds sums">
          @for (c of summaryCards(); track c.title) {
            <div class="fund sum" [class.alert]="c.s.compare && c.s.compare.missing > 5" [class.fine]="c.s.compare && c.s.compare.missing <= 5">
              <b>{{ c.title }}</b>
              <div class="amt">{{ store.fmt(totalOf(c.s.payslip)) }}</div>
              <div class="small">הופרש לפי התלושים</div>
              <table class="mini">
                <thead><tr><th></th><th title="כל מה שנקרא מהתלושים שהעליתם">תלושים</th><th title="מה שנקרא מדוחות הקופות שהעליתם. מקף אומר שאין דוח לסוג הזה">דוחות</th></tr></thead>
                <tbody>
                  <tr><td>עובד</td><td>{{ amount(c.s.payslip.employee) }}</td><td [attr.title]="c.s.report ? null : 'אין דוח לסוג הזה'">{{ c.s.report ? amount(c.s.report.employee) : '—' }}</td></tr>
                  <tr><td>מעסיק</td><td>{{ amount(c.s.payslip.employer) }}</td><td [attr.title]="c.s.report ? null : 'אין דוח לסוג הזה'">{{ c.s.report ? amount(c.s.report.employer) : '—' }}</td></tr>
                  <tr><td>פיצויים</td><td>{{ amount(c.s.payslip.severance) }}</td><td [attr.title]="c.s.report ? null : 'אין דוח לסוג הזה'">{{ c.s.report ? amount(c.s.report.severance) : '—' }}</td></tr>
                </tbody>
              </table>
              @if (c.s.compare; as cmp) {
                @if (cmp.missing > 5) {
                  <p class="verdict bad-t">
                    מול הדוחות: צריך להיות {{ store.fmt(totalOf(cmp.should)) }}, נמצא {{ store.fmt(totalOf(cmp.found)) }}.
                    חסרים {{ store.fmt(cmp.missing) }}.
                  </p>
                } @else {
                  <p class="verdict good">
                    בקופות ובשנים שיש להן דוח: צריך להיות {{ store.fmt(totalOf(cmp.should)) }}, נמצא {{ store.fmt(totalOf(cmp.found)) }}. תואם.
                  </p>
                }
              } @else if (c.s.report) {
                <p class="verdict small">יש דוח, אבל אין חודשים להשוואה מול התלושים.</p>
              } @else {
                <p class="verdict small">
                  אין דוח של הקופה הזו, ולכן אי אפשר לדעת אם הכסף הגיע. זה לא אומר שחסר כסף.
                  <a routerLink="/review/documents">להעלאת דוח</a>
                </p>
              }
            </div>
          }
        </div>
        <p class="hint legend">
          <b>תלושים:</b> כל מה שנקרא מהתלושים שהעליתם. <b>דוחות:</b> מה שנקרא מדוחות הקופות שהעליתם, ולכן הוא יכול להיות קטן יותר
          כשלא העליתם דוח לכל קופה או לכל שנה. מקף אומר שאין דוח לסוג הזה, ולא שחסר כסף.
          ההשוואה (בירוק או באדום) נעשית רק בקופות ובשנים שיש להן דוח.
        </p>
      } @else {
        <p class="notice">
          התלושים מראים מה המעסיק <b>דיווח</b> שהפריש. כדי לוודא שהכסף באמת הגיע לקופה —
          <a routerLink="/review/documents">העלו דוח שנתי או דוח הפקדות מהקופה</a> (פנסיה / ביטוח מנהלים / קרן השתלמות).
        </p>
      }
    }

    <app-review-step-nav nextLabel="לתוצאות" (next)="next()" />
  `
})
export class ReviewCheckPage implements OnInit {
  readonly store = inject(ReviewStore);
  private readonly router = inject(Router);
  readonly openYear = signal<number | null>(null);
  readonly openMonth = signal<string | null>(null);

  readonly totalOf = totalOf;

  /** Files whose lines were read only in part, so the verdicts below may be wrong for them. */
  readonly readingProblems = computed(() => {
    const r = this.store.review();
    return findReadingProblems(r?.documents ?? [], new Date(), verifiedYears(r?.documents ?? [], r?.period));
  });

  /** A total card, then one card per product that appears in the payslips or the reports. */
  readonly summaryCards = computed(() => {
    const { products, total } = summarizeProducts(this.store.review()?.documents ?? []);
    if (!products.length) return [];
    const titles: Record<string, string> = { pension: 'קרן פנסיה', managers: 'ביטוח מנהלים', study: 'קרן השתלמות' };
    return [
      { title: 'סה״כ', s: total },
      ...products.map(p => ({ title: titles[p.product], s: p }))
    ];
  });

  readonly needsReread = computed(() =>
    (this.store.review()?.documents ?? []).some(d =>
      d.documentType === 'payslip' && !Array.isArray(d.extractedContributions))
  );

  readonly years = computed((): CheckYear[] => {
    const r = this.store.review();
    if (!r) return [];
    return buildCheckYears(r, {
      format: value => this.store.fmt(value),
      payslipWaived: (year, month) => this.store.isWaived('payslip', year, month),
      today: new Date()
    });
  });

  async ngOnInit(): Promise<void> {
    this.store.scrubOrphanSalaries();
    this.store.syncSalariesFromDocuments();
    this.store.syncFundsFromDocuments();
    try {
      await this.store.fillExpectedFromServer();
    } catch {
      // Rules endpoint down — rates still show; legal comparison is skipped.
    }
    void this.store.analyze();
    const ys = this.years();
    this.openYear.set(ys.find(y => y.problems || y.missing)?.year ?? ys[0]?.year ?? null);
  }

  toggleYear(year: number): void {
    this.openYear.set(this.openYear() === year ? null : year);
    this.openMonth.set(null);
  }

  toggleMonth(key: string): void {
    this.openMonth.set(this.openMonth() === key ? null : key);
  }

  cell(v: number | null): string {
    return v == null ? '—' : this.store.fmt(v);
  }

  amount(v: number): string {
    return v ? this.store.fmt(v) : '—';
  }

  withRate(v: number | null, base: number | null): string {
    if (v == null) return '—';
    if (!base || !v) return this.store.fmt(v);
    return `${this.store.fmt(v)} (${(v / base * 100).toFixed(2).replace(/\.?0+$/, '')}%)`;
  }

  form106Diff(y: CheckYear): number {
    return y.form106 && y.grossSum != null ? Math.abs(y.form106 - y.grossSum) / y.form106 : 0;
  }

  /** "חודש אחד" or "3 חודשים". */
  monthsText(n: number): string {
    return n === 1 ? 'חודש אחד' : `${n} חודשים`;
  }

  verdictLabel(v: Verdict): string {
    switch (v) {
      case 'ok': return 'תקין';
      case 'low': return 'נמוך מהחוק';
      case 'deposit': return 'לא הופקד';
      case 'final': return 'חודש סיום';
      case 'settlement': return 'גמר חשבון';
      case 'partial': return 'שורה לא נקראה';
      case 'none': return 'אין הפרשה';
      case 'waiting': return 'תקופת המתנה?';
      case 'unread': return 'לא נקרא';
      case 'waived': return 'דולג';
      default: return 'חסר תלוש';
    }
  }

  kindLabel(k: ContributionKind): string {
    return KIND_LABELS[k] ?? k;
  }

  fundLabel(kind: FundKind): string {
    return FUND_LABELS[kind] ?? kind;
  }

  next(): void {
    void this.router.navigateByUrl('/review/report');
  }
}
