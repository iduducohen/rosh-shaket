import { Component, inject, input } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkboxOutline, libraryOutline, logInOutline, logOutOutline, statsChartOutline } from 'ionicons/icons';
import { filter, map, startWith } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { WizardStore } from './wizard.store';
import { AuthService } from './auth/auth.service';
import { LayoutService } from './layout.service';
import { LogoComponent } from './logo.component';
import { ReviewStore } from './review.store';
import { WorkspaceService } from './workspace.service';
import { installReturnTracker } from './wizard-nav';

/** Brand bar and wizard steps. Compact on a phone, full width from 992px. */
@Component({
  selector: 'app-desk-header',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, LogoComponent, IonIcon],
  styles: [`
    :host {
      display: block; position: sticky; top: 0; z-index: 20;
      border-bottom: 1px solid var(--rs-line); background: var(--ion-background-color);
    }
    .bar {
      padding: 8px 12px 6px;
      display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; align-items: center;
    }
    .brand {
      font-family: var(--rs-serif); font-weight: 700; color: var(--ion-text-color);
      cursor: pointer; background: none; border: 0; padding: 0; justify-self: start;
    }
    .brand:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; border-radius: 8px; }
    .end { display: flex; align-items: center; justify-content: flex-end; gap: 6px; min-width: 0; }
    .actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
    .action {
      position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      width: 38px; height: 38px; padding: 0; border-radius: 10px;
      border: 1px solid var(--rs-line); background: var(--ion-item-background);
      color: var(--ion-text-color); font: inherit; font-size: 13.5px; font-weight: 700;
      text-decoration: none; cursor: pointer;
    }
    .action ion-icon { font-size: 18px; color: var(--ion-color-primary); flex: none; }
    .action:hover { border-color: var(--ion-color-primary); color: var(--ion-color-primary); }
    .action.active { background: var(--rs-soft); border-color: var(--ion-color-primary); color: var(--ion-color-primary); }
    .action:focus-visible { outline: 3px solid var(--ion-color-primary); outline-offset: 2px; }
    .action-label {
      position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
    }
    .who { gap: 0; }
    .avatar {
      width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
      font-weight: 700; font-size: 13px; background: var(--rs-soft); color: var(--ion-color-primary);
    }
    .steps {
      grid-column: 1 / -1;
      display: flex; align-items: center; gap: 2px; overflow-x: auto;
      padding: 8px 0 2px; border-top: 1px solid var(--rs-line);
      font-size: 12.5px; color: var(--ion-color-medium); font-weight: 600;
      -webkit-overflow-scrolling: touch;
    }
    .steps span {
      display: inline-flex; align-items: center; gap: 6px; padding: 0 6px; white-space: nowrap;
    }
    .steps span + span::before {
      content: ""; width: 14px; height: 1px; background: var(--rs-line);
      margin-inline-end: 4px; flex: none;
    }
    .steps .n {
      width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--rs-line);
      display: grid; place-items: center; font-size: 11px; font-weight: 700; flex: none;
      color: var(--ion-color-medium); background: transparent;
    }
    .steps span.on { color: var(--ion-color-primary); font-weight: 700; }
    .steps span.on .n {
      background: var(--ion-color-primary); border-color: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
    .save-status { font-size: 12px; color: var(--ion-color-medium); white-space: nowrap; }
    .save-status.err { color: var(--ion-color-danger); }

    @media (min-width: 992px) {
      :host { position: static; }
      .bar {
        max-width: 1120px; margin: 0 auto; padding: 14px 32px 12px;
        display: grid;
        grid-template-columns: minmax(0, auto) minmax(0, 1fr);
        grid-template-rows: auto auto;
        column-gap: 28px; row-gap: 12px;
        align-items: center;
      }
      .brand { grid-column: 1; grid-row: 1; font-size: 22px; }

      .end { grid-column: 2; grid-row: 1; gap: 8px; }
      .actions { flex-wrap: wrap; gap: 8px; }
      .action { width: auto; height: 38px; padding: 0 12px; white-space: nowrap; }
      .action ion-icon { font-size: 17px; }
      .action-label { position: static; width: auto; height: auto; margin: 0; overflow: visible; clip: auto; }
      .who { gap: 8px; font-size: 14px; }
      .avatar { width: 30px; height: 30px; font-size: 14px; }

      /* Progress on its own row so it never collides with actions */
      .steps {
        grid-row: 2; justify-content: center; gap: 4px; overflow: visible;
        padding: 12px 0 0; font-size: 13.5px; font-weight: 500;
      }
      .steps span { gap: 7px; padding: 0 8px; }
      .steps span + span::before { width: 22px; margin-inline-end: 8px; }
      .steps .n { width: 24px; height: 24px; font-size: 12px; }

      .save-status { font-size: 12.5px; color: var(--ion-color-medium); white-space: nowrap; }
      .save-status.err { color: var(--ion-color-danger); }
    }
  `],
  template: `
    <div class="bar">
      <button class="brand" (click)="goToStart()" aria-label="יוצאים בראש שקט – לתחילת הבדיקה">
        <app-logo [size]="layout.isDesktop() ? 30 : 28" [wordmark]="layout.isDesktop()"></app-logo>
      </button>

      <div class="end">
        @if (auth.isSignedIn() && workspaces.saveStatus() !== 'idle') {
          <span class="save-status" [class.err]="workspaces.saveStatus() === 'error'" aria-live="polite">
            @switch (workspaces.saveStatus()) {
              @case ('saving') { שומרים… }
              @case ('saved') { נשמר }
              @case ('error') { {{ workspaces.saveError() || 'שגיאת שמירה' }} }
            }
          </span>
        }
        <nav class="actions" aria-label="פעולות קבועות">
          @if (tabs() && !isSidePage()) {
            <a class="action" routerLink="/results/reports" routerLinkActive="active" aria-label="דוחות">
              <ion-icon name="stats-chart-outline" aria-hidden="true"></ion-icon>
              <span class="action-label">דוחות</span>
            </a>
          }
          <a class="action" routerLink="/checklist" routerLinkActive="active" aria-label="צ'קליסט">
            <ion-icon name="checkbox-outline" aria-hidden="true"></ion-icon>
            <span class="action-label">צ'קליסט</span>
          </a>
          <a class="action" routerLink="/sources" routerLinkActive="active" aria-label="מקורות">
            <ion-icon name="library-outline" aria-hidden="true"></ion-icon>
            <span class="action-label">מקורות</span>
          </a>
          @if (auth.isSignedIn()) {
            <a class="action who" routerLink="/account" routerLinkActive="active" aria-label="החשבון שלי">
              <span class="avatar" aria-hidden="true">{{ initial() }}</span>
              <span class="action-label">{{ auth.displayName() }}</span>
            </a>
            <button type="button" class="action" (click)="signOut()" aria-label="התנתקות">
              <ion-icon name="log-out-outline" aria-hidden="true"></ion-icon>
              <span class="action-label">התנתקות</span>
            </button>
          } @else {
            <button type="button" class="action" (click)="signIn()" aria-label="התחברות">
              <ion-icon name="log-in-outline" aria-hidden="true"></ion-icon>
              <span class="action-label">התחברות</span>
            </button>
          }
        </nav>
      </div>

      @if (!isSidePage() && !isReviewFlow()) {
        <nav class="steps" aria-label="שלבי התהליך">
          <span [class.on]="step() === 1" [attr.aria-current]="step() === 1 ? 'step' : null"><span class="n" aria-hidden="true">1</span>תלוש שכר</span>
          <span [class.on]="step() === 2" [attr.aria-current]="step() === 2 ? 'step' : null"><span class="n" aria-hidden="true">2</span>סיבת העזיבה</span>
          <span [class.on]="step() === 3" [attr.aria-current]="step() === 3 ? 'step' : null"><span class="n" aria-hidden="true">3</span>פרטים</span>
          <span [class.on]="step() === 4" [attr.aria-current]="step() === 4 ? 'step' : null"><span class="n" aria-hidden="true">4</span>מה מגיע לי</span>
        </nav>
      }
    </div>
  `
})
export class DeskHeaderComponent {
  readonly step = input(1);
  readonly tabs = input(false);
  private readonly router = inject(Router);
  private readonly store = inject(WizardStore);
  private readonly review = inject(ReviewStore);
  readonly auth = inject(AuthService);
  readonly layout = inject(LayoutService);
  readonly workspaces = inject(WorkspaceService);
  private readonly path = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(e => e.urlAfterRedirects.split('?')[0]),
      startWith(this.router.url.split('?')[0])
    ),
    { initialValue: this.router.url.split('?')[0] }
  );

  constructor() {
    addIcons({ checkboxOutline, libraryOutline, logInOutline, logOutOutline, statsChartOutline });
    installReturnTracker(this.router);
  }

  isSidePage(): boolean {
    const u = this.path();
    return u.startsWith('/checklist') || u.startsWith('/sources') || u.startsWith('/account') || u.startsWith('/pricing');
  }

  /** Full employment review has its own step nav — hide the single-payslip wizard. */
  isReviewFlow(): boolean {
    return this.path().startsWith('/review');
  }

  initial(): string {
    return (this.auth.displayName() ?? '?').charAt(0).toUpperCase();
  }

  async signOut(): Promise<void> {
    // Save what is still waiting, so signing in on another device shows exactly this state.
    await Promise.allSettled([this.review.flush(), this.workspaces.flushSave()]);
    this.review.clear();
    this.workspaces.clearLocal();
    this.store.reset();
    this.store.forgetPrefs();
    await this.auth.signOut();
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  async signIn(): Promise<void> {
    await this.auth.signOut();
    this.workspaces.clearLocal();
    void this.router.navigateByUrl('/login');
  }

  /** Back to the first step of the case already open. Nothing is deleted. */
  goToStart(): void {
    const target = this.isReviewFlow() ? '/review/employment' : '/start';
    void this.router.navigateByUrl(target);
  }
}
