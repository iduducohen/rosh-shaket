import { Component, ElementRef, EmbeddedViewRef, HostListener, OnDestroy, TemplateRef, ViewContainerRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { calendarOutline } from 'ionicons/icons';

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const WEEKDAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];

interface DayCell {
  iso: string;
  day: number;
  inMonth: boolean;
  disabled: boolean;
}

let fieldUid = 0;

@Component({
  selector: 'app-date-field',
  standalone: true,
  imports: [IonIcon],
  host: { '[class.filled]': 'filled()' },
  styles: [`
    :host { display: block; position: relative; margin-bottom: 10px; }
    :host(.in-row) { margin-bottom: 0; }
    .date-box {
      width: 100%; display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto auto;
      align-items: center; column-gap: 12px; text-align: start; color: inherit;
      background: var(--rs-field, #F1EEE7); border: 1px solid var(--rs-line); border-radius: 12px;
      padding: 10px 14px 11px;
    }
    :host(.filled) .date-box {
      background: var(--rs-soft);
      border-color: color-mix(in srgb, var(--ion-color-primary) 30%, var(--rs-line));
    }
    :host(.filled) .date-label::after {
      content: " · מהתלוש";
      font-size: 12px; color: var(--ion-color-primary); font-weight: 650;
    }
    .date-box:focus-within { border-color: var(--ion-color-primary); box-shadow: 0 0 0 3px rgba(var(--ion-color-primary-rgb), .12); }
    .date-box.field-invalid { border-color: var(--ion-color-danger); }
    .date-box.field-valid { border-color: var(--ion-color-primary); }
    .date-box.field-invalid:focus-within { box-shadow: 0 0 0 3px rgba(190, 46, 66, .18); }
    .date-label { grid-column: 1; grid-row: 1; font-size: 12.5px; color: var(--ion-color-medium); }
    .date-input {
      grid-column: 1; grid-row: 2; margin-top: 2px; padding: 0; border: 0; background: transparent;
      font: inherit; font-size: 16px; font-weight: 650; color: inherit; width: 100%; min-width: 0;
    }
    .date-input::placeholder { color: var(--ion-color-medium); font-weight: 500; opacity: 1; }
    .date-input:focus { outline: none; }
    .cal-open {
      grid-column: 2; grid-row: 1 / span 2; border: 0; background: none; padding: 4px; cursor: pointer;
      color: var(--ion-color-medium); display: grid; place-items: center; border-radius: 8px;
    }
    :host(.filled) .cal-open { color: var(--ion-color-primary); }
    .cal-open:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    .cal-open ion-icon { font-size: 20px; }
    .date-error { margin: 6px 4px 0; color: var(--ion-color-danger); font-size: 13px; font-weight: 650; }
    .cal-backdrop { position: fixed; inset: 0; z-index: 40; background: transparent; }
    .cal {
      position: fixed; z-index: 41; box-sizing: border-box;
      background: var(--ion-item-background); color: var(--ion-text-color);
      border: 1px solid var(--rs-line); border-radius: 18px; padding: 14px 12px 10px;
      box-shadow: 0 18px 40px rgba(11, 31, 38, .16);
    }
    .cal-head { display: flex; align-items: center; gap: 4px; margin-bottom: 10px; }
    .cal-title { flex: 1; text-align: center; font-family: var(--rs-serif); font-size: 20px; font-weight: 700; line-height: 1.2; }
    .nav {
      width: 32px; height: 32px; border: 0; border-radius: 10px; padding: 0; cursor: pointer;
      background: var(--rs-soft); color: var(--ion-color-primary); display: grid; place-items: center;
    }
    .nav:hover:not(:disabled) { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); }
    .nav:disabled { opacity: .35; cursor: default; }
    .nav:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    .chev { width: 14px; height: 14px; display: block; }
    .chevs { display: flex; }
    .chevs .chev { width: 12px; height: 12px; margin-inline: -4px; }
    .weekdays, .days { display: grid; grid-template-columns: repeat(7, 1fr); }
    .weekdays { margin-bottom: 4px; padding-bottom: 6px; border-bottom: 1px solid var(--rs-soft); }
    .weekdays span { text-align: center; font-size: 12px; font-weight: 700; color: var(--ion-color-medium); }
    .day {
      width: 36px; height: 36px; margin: 1px auto; border: 0; border-radius: 50%; padding: 0;
      background: transparent; color: inherit; font: inherit; font-weight: 650; cursor: pointer;
    }
    .day.outside { color: var(--ion-color-medium); font-weight: 500; }
    .day.today { box-shadow: inset 0 0 0 1.5px var(--ion-color-primary); }
    .day.selected { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); box-shadow: none; }
    .day:hover:not(:disabled):not(.selected) { background: var(--rs-soft); }
    .day:disabled { opacity: .28; cursor: default; }
    .day:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 1px; }
    .today-btn {
      display: block; width: 100%; margin-top: 6px; border: 0; background: none; cursor: pointer;
      color: var(--ion-color-primary); font: inherit; font-weight: 700; padding: 8px;
    }
    .today-btn:hover { background: var(--rs-soft); border-radius: 10px; }
    .today-btn:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    @media (min-width: 992px) { :host { margin-bottom: 0; } }
  `],
  template: `
    <div class="date-box" [class.field-invalid]="invalid()" [class.field-valid]="state() === 'valid' && !invalid()">
      <label class="date-label" [attr.for]="inputId">{{ label() }}</label>
      <input #field [id]="inputId" class="date-input" type="text" inputmode="numeric" autocomplete="off"
             spellcheck="false" [attr.name]="name() || null" placeholder="יום/חודש/שנה"
             [attr.aria-invalid]="invalid() ? 'true' : null"
             [attr.aria-describedby]="shownError() ? errorId : null"
             [value]="text()"
             (input)="onType($event)" (change)="onType($event)" (blur)="onBlur()" (keydown)="onInputKey($event)">
      <button type="button" class="cal-open" [attr.aria-expanded]="open()" aria-haspopup="dialog"
              [attr.aria-controls]="open() ? dialogId : null"
              [attr.aria-label]="'פתיחת לוח שנה, ' + label()" (click)="toggle()">
        <ion-icon name="calendar-outline" aria-hidden="true"></ion-icon>
      </button>
    </div>
    @if (shownError()) { <p class="date-error" [id]="errorId">{{ shownError() }}</p> }
    <ng-template #pop>
      <div class="cal-backdrop" (click)="close(true)"></div>
      <div class="cal" role="dialog" aria-modal="true" [id]="dialogId" aria-label="בחירת תאריך"
           [style.top.px]="pos().top" [style.left.px]="pos().left" [style.width.px]="pos().width"
           (click)="$event.stopPropagation()" (keydown)="onCalKey($event)">
        <div class="cal-head">
          <button type="button" class="nav" aria-label="שנה קודמת" [disabled]="!canShift(-12)" (click)="shift(-12)">
            <span class="chevs" aria-hidden="true"><svg class="chev" viewBox="0 0 16 16"><path d="M5 3l6 5-6 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><svg class="chev" viewBox="0 0 16 16"><path d="M5 3l6 5-6 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          </button>
          <button type="button" class="nav" aria-label="חודש קודם" [disabled]="!canShift(-1)" (click)="shift(-1)">
            <svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div class="cal-title">{{ monthTitle() }}</div>
          <button type="button" class="nav" aria-label="חודש הבא" [disabled]="!canShift(1)" (click)="shift(1)">
            <svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="nav" aria-label="שנה הבאה" [disabled]="!canShift(12)" (click)="shift(12)">
            <span class="chevs" aria-hidden="true"><svg class="chev" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><svg class="chev" viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          </button>
        </div>
        <div class="weekdays" aria-hidden="true">
          @for (name of weekdays; track name) { <span>{{ name }}</span> }
        </div>
        <div class="days" role="grid" aria-label="ימים">
          @for (cell of cells(); track cell.iso) {
            <button type="button" class="day" role="gridcell" [attr.data-iso]="cell.iso"
                    [class.outside]="!cell.inMonth" [class.today]="cell.iso === today" [class.selected]="cell.iso === value()"
                    [disabled]="cell.disabled" [attr.aria-label]="hebrew(cell.iso)"
                    [attr.aria-selected]="cell.iso === value()"
                    (click)="pick(cell)">{{ cell.day }}</button>
          }
        </div>
        @if ((!max() || today <= max()!) && (!min() || today >= min()!)) {
          <button type="button" class="today-btn" (click)="pickToday()">היום</button>
        }
      </div>
    </ng-template>
  `
})
export class DateFieldComponent implements OnDestroy {
  readonly label = input.required<string>();
  readonly name = input('');
  readonly value = input('');
  readonly max = input<string | null>(null);
  /** Earliest selectable day (yyyy-MM-dd), e.g. an end date at least 3 months after the start. */
  readonly min = input<string | null>(null);
  readonly filled = input(false);
  readonly state = input<'valid' | 'invalid' | ''>('');
  readonly error = input('');
  readonly valueChange = output<string>();

  readonly inputId = `rs-date-${++fieldUid}`;
  readonly errorId = `${this.inputId}-error`;
  readonly dialogId = `${this.inputId}-dialog`;
  readonly open = signal(false);
  readonly text = signal('');
  readonly typedError = signal('');
  readonly pos = signal({ top: 0, left: 0, width: 320 });
  readonly weekdays = WEEKDAYS;
  readonly today = localToday();
  viewYear = new Date().getFullYear();
  viewMonth = new Date().getMonth();

  private editing = false;
  private focusedIso = '';
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly pop = viewChild.required<TemplateRef<unknown>>('pop');
  private embedded: EmbeddedViewRef<unknown> | null = null;
  private readonly onScroll = () => {
    if (this.open()) this.place();
  };

  constructor() {
    addIcons({ calendarOutline });
    document.addEventListener('scroll', this.onScroll, true);
    effect(() => {
      const value = this.value();
      if (this.editing) return;
      this.text.set(value ? formatTypedDate(value) : '');
    }, { allowSignalWrites: true });
  }

  ngOnDestroy(): void {
    document.removeEventListener('scroll', this.onScroll, true);
    this.close(false);
  }

  shownError(): string {
    return this.typedError() || this.error();
  }

  invalid(): boolean {
    return this.state() === 'invalid' || !!this.typedError();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.close(true);
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.open()) this.place();
  }

  monthTitle(): string {
    return `${MONTHS[this.viewMonth]} ${this.viewYear}`;
  }

  hebrew(iso: string): string {
    return hebrewDate(iso);
  }

  onType(ev: Event): void {
    const raw = (ev.target as HTMLInputElement).value;
    this.editing = true;
    this.typedError.set('');
    this.text.set(raw);
    const parsed = parseTypedDate(raw);
    // A finished date is committed immediately so keyboard entry and form-fill tools both work.
    if (parsed) this.valueChange.emit(parsed);
  }

  onBlur(): void {
    this.editing = false;
    const raw = this.text().trim();
    if (!raw) {
      this.typedError.set('');
      this.valueChange.emit('');
      return;
    }
    const parsed = parseTypedDate(raw);
    if (!parsed) {
      this.typedError.set('הקלידו תאריך כיום/חודש/שנה, למשל 01/03/2020.');
      this.valueChange.emit('');
      return;
    }
    this.typedError.set('');
    this.text.set(formatTypedDate(parsed));
    this.valueChange.emit(parsed);
  }

  onInputKey(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowDown' && !ev.shiftKey) {
      ev.preventDefault();
      if (!this.open()) this.toggle();
    }
  }

  toggle(): void {
    if (this.open()) {
      this.close(true);
      return;
    }
    const typed = parseTypedDate(this.text());
    const base = (typed || this.value() || clampIso(this.today, this.min(), this.max()));
    this.showMonth(base);
    this.focusedIso = base;
    this.place();
    this.open.set(true);
    this.mount();
    this.focusDay(base);
  }

  close(restoreFocus = false): void {
    const wasOpen = this.open();
    this.open.set(false);
    this.embedded?.destroy();
    this.embedded = null;
    if (restoreFocus && wasOpen) this.field()?.nativeElement.focus();
  }

  private mount(): void {
    this.embedded?.destroy();
    const view = this.viewContainer.createEmbeddedView(this.pop());
    this.embedded = view;
    for (const node of view.rootNodes) {
      if (node instanceof Node) document.body.appendChild(node);
    }
  }

  private place(): void {
    const el = this.field()?.nativeElement.parentElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 300), window.innerWidth - 24);
    const height = 400;
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
    let left = rect.left;
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
    if (left < 12) left = 12;
    this.pos.set({ top, left, width });
  }

  /**
   * The calendar can be browsed freely: days outside the allowed range are shown disabled,
   * so the person always sees where they are instead of meeting a locked button.
   */
  canShift(offset: number): boolean {
    const year = new Date(this.viewYear, this.viewMonth + offset, 1).getFullYear();
    return year >= 1970 && year <= 2100;
  }

  shift(offset: number): void {
    if (!this.canShift(offset)) return;
    const date = new Date(this.viewYear, this.viewMonth + offset, 1);
    this.viewYear = date.getFullYear();
    this.viewMonth = date.getMonth();
  }

  cells(): DayCell[] {
    const first = new Date(this.viewYear, this.viewMonth, 1);
    const start = new Date(this.viewYear, this.viewMonth, 1 - first.getDay());
    const cells: DayCell[] = [];
    for (let i = 0; i < 42; i++) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const iso = isoDate(date);
      cells.push({
        iso,
        day: date.getDate(),
        inMonth: date.getMonth() === this.viewMonth,
        disabled: this.isDisabled(iso)
      });
    }
    return cells;
  }

  pick(cell: DayCell): void {
    if (cell.disabled) return;
    this.typedError.set('');
    this.editing = false;
    this.text.set(formatTypedDate(cell.iso));
    this.valueChange.emit(cell.iso);
    this.close(true);
  }

  pickToday(): void {
    if (this.isDisabled(this.today)) return;
    this.pick({ iso: this.today, day: 0, inMonth: true, disabled: false });
  }

  /** Arrow keys follow the Hebrew grid (left is the next day). Tab stays inside the dialog. */
  onCalKey(ev: KeyboardEvent): void {
    if (ev.key === 'Tab') {
      this.trapTab(ev);
      return;
    }
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      this.close(true);
      return;
    }
    const step: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 };
    if (ev.key in step) {
      ev.preventDefault();
      this.moveDay(step[ev.key]);
      return;
    }
    if (ev.key === 'PageUp' || ev.key === 'PageDown') {
      ev.preventDefault();
      this.shift(ev.key === 'PageUp' ? -1 : 1);
      this.focusDay(this.focusedIso || this.value() || this.today);
      return;
    }
    if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      const base = this.focusedIso || this.value() || this.today;
      const [year, month, day] = base.split('-').map(Number);
      const date = new Date(year, month - 1, day);
      const delta = ev.key === 'Home' ? -date.getDay() : 6 - date.getDay();
      this.moveDay(delta || (ev.key === 'Home' ? -7 : 7));
    }
  }

  private moveDay(delta: number): void {
    if (!delta) return;
    const step = delta > 0 ? 1 : -1;
    let iso = addDays(this.focusedIso || this.value() || this.today, delta);
    for (let i = 0; i < 40 && this.isDisabled(iso); i++) iso = addDays(iso, step);
    if (this.isDisabled(iso)) return;
    this.showMonth(iso);
    this.focusedIso = iso;
    this.focusDay(iso);
  }

  private showMonth(iso: string): void {
    const [year, month] = iso.split('-').map(Number);
    if (!year || !month) return;
    this.viewYear = year;
    this.viewMonth = month - 1;
  }

  private focusDay(iso: string): void {
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`.cal button.day[data-iso="${iso}"]:not(:disabled)`)?.focus();
    });
  }

  private trapTab(ev: KeyboardEvent): void {
    const root = ev.currentTarget as HTMLElement;
    const items = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled)'));
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (ev.shiftKey && index <= 0) {
      ev.preventDefault();
      items[items.length - 1].focus();
    } else if (!ev.shiftKey && index === items.length - 1) {
      ev.preventDefault();
      items[0].focus();
    }
  }

  private isDisabled(iso: string): boolean {
    const limit = this.max();
    const floor = this.min();
    return (!!limit && iso > limit) || (!!floor && iso < floor);
  }
}

function hebrewDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return '';
  return `${day} ב${MONTHS[month - 1]} ${year}`;
}

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function localToday(): string {
  return isoDate(new Date());
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  return isoDate(new Date(year, month - 1, day + days));
}

/** dd/mm/yyyy, the shape people type and assistive tools fill. */
export function formatTypedDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return '';
  return `${day}/${month}/${year}`;
}

/**
 * A typed or pasted date. Returns yyyy-MM-dd, '' when the field was cleared,
 * and null when the text is not a real calendar day (including a half-typed value).
 * Accepts 01/03/2020, 1.3.2020, 01032020 and 2020-03-01.
 */
export function parseTypedDate(raw: string): string | null {
  const text = raw.trim();
  if (!text) return '';
  let day: number, month: number, year: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (iso) { year = +iso[1]; month = +iso[2]; day = +iso[3]; }
  else if (dmy) { day = +dmy[1]; month = +dmy[2]; year = +dmy[3]; }
  else if (compact) { day = +compact[1]; month = +compact[2]; year = +compact[3]; }
  else return null;
  if (year < 1900 || year > 2100) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return isoDate(date);
}

/** Message for an end date past {@link latestEndDate}. */
export const END_TOO_FAR = 'תאריך הסיום יכול להיות עד חודש מהיום.';

/**
 * The latest end date the forms accept: the same day next month (clamped to that month's last day),
 * so someone who already gave notice can check their rights before the last day.
 */
export function latestEndDate(from = new Date()): string {
  return addMonths(isoDate(from), 1);
}

/** Shortest employment the calculation accepts, in months. */
export const MIN_EMPLOYMENT_MONTHS = 3;

export const END_TOO_SOON = `תאריך הסיום צריך להיות לפחות ${MIN_EMPLOYMENT_MONTHS} חודשים אחרי תחילת העבודה.`;

/** The earliest end date for a start date (null when there is no start yet). */
export function earliestEndDate(start: string | null | undefined): string | null {
  return start ? addMonths(start, MIN_EMPLOYMENT_MONTHS) : null;
}

/** The latest start that still leaves room for the minimum employment before the latest allowed end. */
export function latestStartDate(from = new Date()): string {
  const today = isoDate(from);
  const room = addMonths(latestEndDate(from), -MIN_EMPLOYMENT_MONTHS);
  return room < today ? room : today;
}

/** yyyy-MM-dd plus n months, clamped to the target month's last day (31 Jan + 1 → 28/29 Feb). */
export function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const target = new Date(year, month - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return isoDate(target);
}

function clampIso(iso: string, min: string | null, max: string | null): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}
