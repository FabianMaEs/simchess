import type { ThemePreference } from '../contracts';

export const COLOR_SCHEME_STORAGE_KEY = 'chess-color-scheme';

function getMetaTag(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

function getMediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia('(prefers-color-scheme: dark)');
}

export function getSystemColorScheme(): 'light' | 'dark' {
  const mq = getMediaQuery();
  return mq && mq.matches ? 'dark' : 'light';
}

export function getStoredThemePreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(COLOR_SCHEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // localStorage no disponible
  }
  return 'system';
}

export function getRenderedColorScheme(): 'light' | 'dark' {
  const stored = getStoredThemePreference();
  if (stored === 'light' || stored === 'dark') {
    return stored;
  }
  return getSystemColorScheme();
}

function syncMetaContent(pref: ThemePreference): void {
  const meta = getMetaTag();
  if (!meta) return;
  meta.content = pref === 'system' ? 'light dark' : pref;
}

export function applyThemePreference(pref: ThemePreference): void {
  try {
    if (pref === 'system') {
      window.localStorage.removeItem(COLOR_SCHEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(COLOR_SCHEME_STORAGE_KEY, pref);
    }
  } catch {
    // Ignorar errores de cuota o acceso
  }
  syncMetaContent(pref);
}

/**
 * Alternancia rápida de 2 estados:
 * Apunta al opuesto del esquema actualmente renderizado.
 * Si coincide con la preferencia del sistema, elimina la clave de localStorage
 * para volver a seguir el sistema; de lo contrario guarda el valor literal.
 */
export function toggleQuickColorScheme(): 'light' | 'dark' {
  const current = getRenderedColorScheme();
  const target: 'light' | 'dark' = current === 'dark' ? 'light' : 'dark';
  const system = getSystemColorScheme();

  if (target === system) {
    applyThemePreference('system');
  } else {
    applyThemePreference(target);
  }
  return target;
}

export function initializeThemeFromStorage(): void {
  syncMetaContent(getStoredThemePreference());
}

export function subscribeThemeChanges(onChange: () => void): () => void {
  const mq = getMediaQuery();
  const onMediaChange = (): void => {
    syncMetaContent(getStoredThemePreference());
    onChange();
  };
  const onStorage = (ev: StorageEvent): void => {
    if (ev.key === COLOR_SCHEME_STORAGE_KEY || ev.key === null) {
      syncMetaContent(getStoredThemePreference());
      onChange();
    }
  };

  if (mq) {
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMediaChange);
    }
  }
  window.addEventListener('storage', onStorage);

  return () => {
    if (mq && typeof mq.removeEventListener === 'function') {
      mq.removeEventListener('change', onMediaChange);
    }
    window.removeEventListener('storage', onStorage);
  };
}
