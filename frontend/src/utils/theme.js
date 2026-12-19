const THEME_STORAGE_KEY = 'blackbook_theme_v1';
const UI_MODE_STORAGE_KEY = 'blackbook_ui_mode_v1';

export function getSavedTheme() {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function getSavedUiMode() {
  if (typeof window === 'undefined') return 'soft';
  try {
    const saved = localStorage.getItem(UI_MODE_STORAGE_KEY);
    return saved === 'classic' ? 'classic' : 'soft';
  } catch {
    return 'soft';
  }
}

function updateMetaThemeColor(theme, uiMode) {
  if (typeof document === 'undefined') return;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (!metaTheme) return;
  if (uiMode === 'soft') {
    metaTheme.setAttribute('content', theme === 'light' ? '#f6f6f4' : '#1e222b');
  } else {
    metaTheme.setAttribute('content', theme === 'light' ? '#f4f6fa' : '#09090b');
  }
}

export function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(next);
    root.dataset.theme = next;
    root.style.colorScheme = next;
    const currentUiMode = root.dataset.uiMode === 'classic' ? 'classic' : 'soft';
    updateMetaThemeColor(next, currentUiMode);
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function applyUiMode(mode) {
  const next = mode === 'classic' ? 'classic' : 'soft';
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.remove('ui-soft', 'ui-classic');
    root.classList.add(next === 'soft' ? 'ui-soft' : 'ui-classic');
    root.dataset.uiMode = next;
    const currentTheme = root.classList.contains('light') ? 'light' : 'dark';
    updateMetaThemeColor(currentTheme, next);
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
