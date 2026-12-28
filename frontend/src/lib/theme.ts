export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/** Keep in sync with the inline pre-paint script in index.html. */
export const THEME_STORAGE_KEY = 'mgfb.theme';

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

function systemPrefersDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function readStoredPreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

let currentPreference: ThemePreference =
  typeof window === 'undefined' ? 'system' : readStoredPreference();
let initialized = false;
const listeners = new Set<() => void>();

/**
 * Apply the resolved theme to <html> and keep the browser theme-color
 * meta tag in step with the --mg-bg token.
 */
export function applyTheme(preference: ThemePreference = currentPreference): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const resolved = resolveTheme(preference, systemPrefersDark());
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  // Read the colour from theme.css so there is only one source of truth for hexes.
  const background = getComputedStyle(root).getPropertyValue('--mg-bg').trim();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && background) {
    meta.setAttribute('content', background);
  }
}

/** Call once at startup (after CSS is loaded) to wire up system-theme changes. */
export function initTheme(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  currentPreference = readStoredPreference();
  applyTheme();

  if (typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', () => {
      if (currentPreference === 'system') applyTheme();
    });
  }
}

export function getThemePreference(): ThemePreference {
  return currentPreference;
}

export function setThemePreference(next: ThemePreference): void {
  currentPreference = parseThemePreference(next);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, currentPreference);
  } catch {
    // Storage can be unavailable (private browsing); the choice still applies
    // for the current session.
  }
  applyTheme();
  listeners.forEach((listener) => listener());
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
