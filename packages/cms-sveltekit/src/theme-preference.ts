export type ThemeMode = 'light' | 'dark';
export type ThemePreference = ThemeMode | 'system';

export const THEME_PREFERENCE_EVENT = 'carlinacms:theme-preference';

const explicitModes = new Set<ThemeMode>(['light', 'dark']);

export function themePreferenceStorageKey(siteId: string) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(siteId)) {
    throw new Error(
      'Theme preference storage requires a valid CarlinaCMS site ID.'
    );
  }
  return `${siteId}-theme-preference`;
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return explicitModes.has(value as ThemeMode)
    ? (value as ThemeMode)
    : 'system';
}

export function resolveThemeMode(
  preference: ThemePreference,
  systemDark: boolean
): ThemeMode {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
}

export function themePreferenceBootstrapScript(storageKey: string) {
  const key = JSON.stringify(storageKey)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
  return `(()=>{const r=document.documentElement,m=matchMedia('(prefers-color-scheme: dark)');let p='system';try{const v=localStorage.getItem(${key});if(v==='light'||v==='dark')p=v}catch{}r.dataset.themePreference=p;r.dataset.theme=p==='system'?(m.matches?'dark':'light'):p})()`;
}

export interface ThemePreferenceEnvironment {
  readonly root: HTMLElement;
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  readonly media: Pick<MediaQueryList, 'matches'>;
}

export function readThemePreference(
  storageKey: string,
  storage: Pick<Storage, 'getItem'> = localStorage
): ThemePreference {
  try {
    return normalizeThemePreference(storage.getItem(storageKey));
  } catch {
    return 'system';
  }
}

export function applyThemePreference(
  storageKey: string,
  environment: ThemePreferenceEnvironment = {
    root: document.documentElement,
    storage: localStorage,
    media: matchMedia('(prefers-color-scheme: dark)')
  }
) {
  const preference = readThemePreference(storageKey, environment.storage);
  const mode = resolveThemeMode(preference, environment.media.matches);
  environment.root.dataset.themePreference = preference;
  environment.root.dataset.theme = mode;
  return { preference, mode };
}

export function setThemePreference(
  storageKey: string,
  preference: ThemePreference,
  environment: ThemePreferenceEnvironment = {
    root: document.documentElement,
    storage: localStorage,
    media: matchMedia('(prefers-color-scheme: dark)')
  }
) {
  const normalized = normalizeThemePreference(preference);
  try {
    if (normalized === 'system') {
      environment.storage.removeItem(storageKey);
    } else {
      environment.storage.setItem(storageKey, normalized);
    }
  } catch {
    // The preference still applies for this document.
  }
  const mode = resolveThemeMode(normalized, environment.media.matches);
  environment.root.dataset.themePreference = normalized;
  environment.root.dataset.theme = mode;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(THEME_PREFERENCE_EVENT, {
        detail: { storageKey, preference: normalized, mode }
      })
    );
  }
  return { preference: normalized, mode };
}

export function watchThemePreference(
  storageKey: string,
  onchange?: (state: { preference: ThemePreference; mode: ThemeMode }) => void
) {
  const media = matchMedia('(prefers-color-scheme: dark)');
  const update = () => {
    const state = applyThemePreference(storageKey, {
      root: document.documentElement,
      storage: localStorage,
      media
    });
    onchange?.(state);
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === storageKey) update();
  };
  const handlePreference = (event: Event) => {
    const detail = (event as CustomEvent<{ storageKey?: string }>).detail;
    if (!detail?.storageKey || detail.storageKey === storageKey) {
      update();
    }
  };
  media.addEventListener('change', update);
  window.addEventListener('storage', handleStorage);
  window.addEventListener(THEME_PREFERENCE_EVENT, handlePreference);
  update();
  return () => {
    media.removeEventListener('change', update);
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(THEME_PREFERENCE_EVENT, handlePreference);
  };
}
