import type { ResolvedTheme } from '@carlinacms/core/theme';
import { themePreferenceStorageKey } from '../theme-preference';

/**
 * The colours of the administration and the frontend editor, in every site.
 * They do not follow the site's theme, so controls look the same over any
 * design and cannot be mistaken for part of it. A site can set the same
 * `--cms-admin-*` variables in its own admin stylesheet.
 */
export const adminColors = {
  light: {
    canvas: '#ffffff',
    panel: '#ffffff',
    subtle: '#f3f3f4',
    selected: '#dededf',
    ink: '#161618',
    muted: '#5d5f64',
    line: '#dcdde0',
    primary: '#161618',
    'primary-contrast': '#ffffff',
    link: '#0b49c4',
    accent: '#dededf',
    'accent-contrast': '#161618',
    focus: '#0b49c4',
    success: '#167447',
    warning: '#8a5a00',
    danger: '#a32638'
  },
  dark: {
    canvas: '#17181a',
    panel: '#17181a',
    subtle: '#1f2023',
    selected: '#34363a',
    ink: '#ededee',
    muted: '#a8aab0',
    line: '#36383d',
    primary: '#ededee',
    'primary-contrast': '#17181a',
    link: '#9dbcff',
    accent: '#34363a',
    'accent-contrast': '#ededee',
    focus: '#9dbcff',
    success: '#77d4a4',
    warning: '#f0c35b',
    danger: '#f09aa6'
  }
} as const;

const declarations = (mode: 'light' | 'dark') =>
  Object.entries(adminColors[mode])
    .map(([name, value]) => `--cms-admin-${name}:${value};`)
    .join('');

/**
 * The site's theme with the administration's colours beside it, in the site's
 * colour modes. The site's own variables stay for previews of its pages.
 */
export function resolveAdminThemePresentation(
  resolved: ResolvedTheme,
  siteId: string
) {
  const colorModes = resolved.colorModes ?? ['light', 'dark'];
  const fixedMode = colorModes.length === 1 ? colorModes[0] : undefined;
  const lightCss = declarations('light');
  const darkCss = declarations('dark');
  const adminCss = fixedMode
    ? `:root,:root[data-theme]{color-scheme:${fixedMode};${declarations(fixedMode)}}`
    : [
        `:root{color-scheme:light dark;${lightCss}}`,
        `@media (prefers-color-scheme:dark){:root{${darkCss}}}`,
        `:root[data-theme="light"]{color-scheme:light;${lightCss}}`,
        `:root[data-theme="dark"]{color-scheme:dark;${darkCss}}`
      ].join('');
  return {
    cssText: `${resolved.cssText}${adminCss}`,
    colorModes,
    fixedMode,
    storageKey: fixedMode ? undefined : themePreferenceStorageKey(siteId)
  };
}

export function adminSidebarStorageKey(siteId: string) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(siteId)) {
    throw new Error(
      'Admin sidebar storage requires a valid CarlinaCMS site ID.'
    );
  }
  return `${siteId}-admin-sidebar-collapsed`;
}

export function adminSidebarBootstrapScript(storageKey: string) {
  const key = JSON.stringify(storageKey)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
  return `(()=>{try{if(localStorage.getItem(${key})==='true')document.documentElement.dataset.cmsAdminSidebar='collapsed'}catch{}})()`;
}
