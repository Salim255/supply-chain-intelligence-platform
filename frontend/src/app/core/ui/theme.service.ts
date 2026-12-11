import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';
import { ThemePreference } from '../auth/auth.models';

const STORAGE_KEY = 'scip.theme';

/** Light/dark theme. Only the (non-sensitive) theme choice is stored locally. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly media = this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');

  readonly preference = signal<ThemePreference>(this.readStored());
  readonly effective = signal<'light' | 'dark'>('light');

  constructor() {
    this.apply();
    this.media?.addEventListener?.('change', () => this.apply());
  }

  set(preference: ThemePreference): void {
    this.preference.set(preference);
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      /* storage unavailable: theme still applies for this page */
    }
    this.apply();
  }

  toggle(): void {
    this.set(this.effective() === 'dark' ? 'light' : 'dark');
  }

  private readStored(): ThemePreference {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
    } catch {
      return 'system';
    }
  }

  private apply(): void {
    const pref = this.preference();
    const dark = pref === 'dark' || (pref === 'system' && !!this.media?.matches);
    // Attribute first: listeners of `effective` (e.g. charts) read the resulting CSS variables.
    this.document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    this.effective.set(dark ? 'dark' : 'light');
  }
}
