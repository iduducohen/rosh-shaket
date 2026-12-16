import { effect, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { WizardStore } from './wizard.store';

const KEY = 'rs-wizard-draft';

/** Browser copy of the quick-check wizard, so a refresh keeps the step's answers (guests included). */
export interface WizardDraft {
  savedAt: string;
  route: string;
  snapshot: ReturnType<WizardStore['snapshot']>;
}

export function readWizardDraft(): WizardDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WizardDraft;
    if (!parsed?.snapshot || typeof parsed.savedAt !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeWizardDraft(draft: WizardDraft): void {
  try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* private mode / quota */ }
}

export function clearWizardDraft(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/**
 * Keep the browser copy when it was written after the account's last save.
 * A guest has no server time, so a draft always wins there (caller passes null).
 */
export function preferLocalDraft(localSavedAt: string | null | undefined, serverUpdatedAt: string | null | undefined): boolean {
  if (!localSavedAt) return false;
  const local = Date.parse(localSavedAt);
  if (Number.isNaN(local)) return false;
  if (!serverUpdatedAt) return true;
  const server = Date.parse(serverUpdatedAt);
  if (Number.isNaN(server)) return true;
  return local > server;
}

/**
 * Load the saved wizard before the first navigation, then keep it current.
 * Must run in an injection context (the effect is tied to the app lifetime).
 */
export function installWizardDraft(store: WizardStore, router: Router): void {
  const existing = readWizardDraft();
  let savedAt = existing?.savedAt ?? null;
  if (existing?.snapshot) store.hydrate(existing.snapshot);

  const route = signal(pathOf(router.url));
  router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe(e => {
    route.set(pathOf(e.urlAfterRedirects));
  });

  let ready = false;
  let lastSnap = '';
  effect(() => {
    const snapshot = store.snapshot();
    const snap = JSON.stringify(snapshot);
    const here = route();
    if (!ready) {
      ready = true;
      lastSnap = snap;
      return;
    }
    if (snap === lastSnap) {
      // Route-only: remember where they are without pretending the answers just changed.
      if (savedAt) writeWizardDraft({ savedAt, route: here, snapshot });
      return;
    }
    lastSnap = snap;
    savedAt = new Date().toISOString();
    writeWizardDraft({ savedAt, route: here, snapshot });
  });
}

function pathOf(url: string): string {
  const path = url.split('?')[0];
  return path || '/';
}
