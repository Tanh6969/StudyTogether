import { useSyncExternalStore } from 'react';

export type AppearancePreference = 'light' | 'dark' | 'system';
export const THEME_STORAGE_KEY = 'studytogether:appearance';
const DARK_QUERY = '(prefers-color-scheme: dark)';
const CHANGE = 'studytogether:appearance-change';
let currentPreference: AppearancePreference | undefined;
const isPreference = (value: unknown): value is AppearancePreference => value === 'light' || value === 'dark' || value === 'system';

export function readThemePreference(): AppearancePreference {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(value) ? value : 'system';
  } catch { return 'system'; }
}

export function applyTheme(preference = readThemePreference()): 'light' | 'dark' {
  const resolved = preference === 'system' ? (window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = resolved;
  return resolved;
}

export function setThemePreference(preference: AppearancePreference) {
  currentPreference = preference;
  try { window.localStorage.setItem(THEME_STORAGE_KEY, preference); } catch { /* still applies in this tab */ }
  applyTheme(preference);
  window.dispatchEvent(new Event(CHANGE));
}

/** Install once for the application, including screens that have no theme switch mounted. */
export function startTheme() {
  const media = window.matchMedia?.(DARK_QUERY);
  currentPreference = readThemePreference();
  applyTheme(currentPreference);
  const sync = () => {
    applyTheme(currentPreference ?? readThemePreference());
    window.dispatchEvent(new Event(CHANGE));
  };
  const syncStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    currentPreference = readThemePreference();
    sync();
  };
  media?.addEventListener?.('change', sync);
  window.addEventListener('storage', syncStorage);
  return () => {
    media?.removeEventListener?.('change', sync);
    window.removeEventListener('storage', syncStorage);
  };
}

const subscribe = (callback: () => void) => {
  window.addEventListener(CHANGE, callback);
  return () => window.removeEventListener(CHANGE, callback);
};
const getTheme = (): Exclude<AppearancePreference, 'system'> => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
const getPreference = () => currentPreference ?? readThemePreference();

export function useTheme() {
  const resolved = useSyncExternalStore(subscribe, getTheme, (): 'light' => 'light');
  const preference = useSyncExternalStore(subscribe, getPreference, () => 'system');
  return { resolved, preference, setPreference: setThemePreference };
}
