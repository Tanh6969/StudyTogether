import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, readThemePreference, THEME_STORAGE_KEY } from './theme';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});
describe('appearance preference', () => {
  it('uses a saved choice instead of the system mode', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readThemePreference()).toBe('dark');
    expect(applyTheme()).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('resolves system mode and ignores an invalid stored option', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    window.localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(readThemePreference()).toBe('system');
    expect(applyTheme()).toBe('dark');
    expect(applyTheme('light')).toBe('light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
});
