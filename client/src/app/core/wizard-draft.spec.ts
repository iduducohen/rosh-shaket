import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { preferLocalDraft, readWizardDraft, writeWizardDraft } from './wizard-draft';
import { firstInvalid } from '../pages/details.page';
import { WizardStore } from './wizard.store';

describe('wizard draft', () => {
  beforeEach(() => localStorage.removeItem('rs-wizard-draft'));

  it('keeps the browser copy when it is newer than the account save', () => {
    expect(preferLocalDraft('2026-06-02T12:00:00.000Z', '2026-06-02T11:00:00.000Z')).toBeTrue();
    expect(preferLocalDraft('2026-06-02T10:00:00.000Z', '2026-06-02T11:00:00.000Z')).toBeFalse();
    expect(preferLocalDraft(null, '2026-06-02T11:00:00.000Z')).toBeFalse();
    expect(preferLocalDraft('2026-06-02T12:00:00.000Z', null)).toBeTrue();
  });

  it('round-trips a snapshot, and reset drops it', () => {
    const store = TestBed.inject(WizardStore);
    store.choice.set('Fired');
    store.profile.set({ ...store.profile(), startDate: '2020-01-01', monthlySalary: 12000 });
    writeWizardDraft({ savedAt: '2026-06-02T12:00:00.000Z', route: '/details', snapshot: store.snapshot() });

    const again = TestBed.inject(WizardStore);
    again.reset();
    const draft = readWizardDraft();
    // reset clears the key; a fresh read is empty even if this store is the same instance.
    expect(draft).toBeNull();
    expect(again.choice()).toBeNull();

    writeWizardDraft({
      savedAt: '2026-06-02T12:00:00.000Z', route: '/details',
      snapshot: { ...store.snapshot(), choice: 'Fired' }
    });
    expect(readWizardDraft()?.route).toBe('/details');
    expect(readWizardDraft()?.snapshot.choice).toBe('Fired');
  });

  it('names the first details field that failed, in reading order', () => {
    expect(firstInvalid({ monthlySalary: 'חסר שכר.', startDate: 'חסר תאריך התחלה.' })).toBe('startDate');
    expect(firstInvalid({})).toBeNull();
  });
});

describe('wizard draft provider wiring', () => {
  it('imports the router the initializer depends on', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    expect(TestBed.inject(WizardStore)).toBeTruthy();
  });
});
