import { colorContrastRatio, type ResolvedTheme } from '@carlinacms/core/theme';
import { themePreferenceStorageKey } from '../theme-preference';

export const ADMIN_THEME_ALIAS_IDS = [
  '--cms-admin-canvas',
  '--cms-admin-panel',
  '--cms-admin-ink',
  '--cms-admin-muted',
  '--cms-admin-line',
  '--cms-admin-primary',
  '--cms-admin-primary-contrast',
  '--cms-admin-link',
  '--cms-admin-accent',
  '--cms-admin-accent-contrast',
  '--cms-admin-focus',
  '--cms-admin-success',
  '--cms-admin-warning',
  '--cms-admin-danger',
  '--cms-admin-radius',
  '--cms-admin-font',
  '--cms-admin-heading-font'
] as const;

export const adminThemeAliasCss = [
  ':root{',
  'color-scheme:light dark;',
  '--cms-admin-canvas:var(--cms-color-background,#f5f6f8);',
  '--cms-admin-panel:var(--cms-color-surface,#ffffff);',
  '--cms-admin-ink:var(--cms-color-text,#211f25);',
  '--cms-admin-muted:var(--cms-color-muted-text,#625d69);',
  '--cms-admin-line:var(--cms-color-border,#d9d4de);',
  '--cms-admin-primary:var(--cms-color-primary,#51406b);',
  '--cms-admin-primary-contrast:var(--cms-color-primary-contrast,#ffffff);',
  '--cms-admin-link:var(--cms-color-primary,#51406b);',
  '--cms-admin-accent:var(--cms-color-accent,#d7a62b);',
  '--cms-admin-accent-contrast:var(--cms-color-accent-contrast,#241a03);',
  '--cms-admin-focus:var(--cms-color-focus,#1264a3);',
  '--cms-admin-success:var(--cms-color-success,#167447);',
  '--cms-admin-warning:var(--cms-color-warning,#926200);',
  '--cms-admin-danger:var(--cms-color-danger,#a32638);',
  '--cms-admin-radius:var(--cms-shape-radius-medium,.75rem);',
  '--cms-admin-radius-small:var(--cms-shape-radius-small,.35rem);',
  '--cms-admin-border-width:var(--cms-shape-border-width,1px);',
  '--cms-admin-font:var(--cms-typography-body-font,ui-sans-serif,system-ui,sans-serif);',
  '--cms-admin-heading-font:var(--cms-typography-heading-font,var(--cms-admin-font));',
  '--cms-admin-subtle:var(--cms-admin-panel);',
  '--cms-admin-selected:var(--cms-admin-panel);',
  '--cms-admin-warning-surface:var(--cms-admin-panel);',
  '--cms-admin-danger-surface:var(--cms-admin-panel);',
  '--cms-admin-success-surface:var(--cms-admin-panel);',
  '--cms-admin-overlay:rgb(0 0 0 / 72%);',
  '--cms-admin-shadow:0 1rem 3rem rgb(0 0 0 / 18%);',
  '}',
  '@supports(color:color-mix(in srgb,#000,#fff)){:root{',
  '--cms-admin-subtle:color-mix(in srgb,var(--cms-admin-panel) 88%,var(--cms-admin-ink) 12%);',
  '--cms-admin-selected:color-mix(in srgb,var(--cms-admin-panel) 84%,var(--cms-admin-primary) 16%);',
  '--cms-admin-warning-surface:color-mix(in srgb,var(--cms-admin-panel) 84%,var(--cms-admin-warning) 16%);',
  '--cms-admin-danger-surface:color-mix(in srgb,var(--cms-admin-panel) 84%,var(--cms-admin-danger) 16%);',
  '--cms-admin-success-surface:color-mix(in srgb,var(--cms-admin-panel) 84%,var(--cms-admin-success) 16%);',
  '--cms-admin-overlay:color-mix(in srgb,var(--cms-admin-ink) 78%,transparent);',
  '--cms-admin-shadow:0 1rem 3rem color-mix(in srgb,var(--cms-admin-ink) 18%,transparent);',
  '}}'
].join('');

type AdminColorMode = Readonly<{
  canvas: string;
  panel: string;
  ink: string;
  muted: string;
  line: string;
  primary: string;
  primaryContrast: string;
  link: string;
  accent: string;
  accentContrast: string;
  focus: string;
  success: string;
  warning: string;
  danger: string;
}>;

const neutralModes: Readonly<{
  light: AdminColorMode;
  dark: AdminColorMode;
}> = Object.freeze({
  light: Object.freeze({
    canvas: '#f5f6f8',
    panel: '#ffffff',
    ink: '#211f25',
    muted: '#625d69',
    line: '#d9d4de',
    primary: '#51406b',
    primaryContrast: '#ffffff',
    link: '#51406b',
    accent: '#d7a62b',
    accentContrast: '#241a03',
    focus: '#1264a3',
    success: '#167447',
    warning: '#926200',
    danger: '#a32638'
  }),
  dark: Object.freeze({
    canvas: '#16151a',
    panel: '#242128',
    ink: '#f4f1f7',
    muted: '#c3bdc9',
    line: '#4a454f',
    primary: '#bca4dc',
    primaryContrast: '#21182d',
    link: '#bca4dc',
    accent: '#e7c76d',
    accentContrast: '#241a03',
    focus: '#75bdf2',
    success: '#77d4a4',
    warning: '#f0c35b',
    danger: '#f09aa6'
  })
});

const colorPattern = /^#[0-9a-f]{6}$/i;

function colorValue(
  variables: Readonly<Record<string, string>>,
  property: string,
  fallback: string
) {
  const value = variables[property];
  return value && colorPattern.test(value) ? value.toLowerCase() : fallback;
}

const contrasts = (
  foreground: string,
  backgrounds: readonly string[],
  minimum: number
) =>
  backgrounds.every(
    (background) => colorContrastRatio(foreground, background) >= minimum
  );

function guardedMode(
  variables: Readonly<Record<string, string>>,
  fallback: AdminColorMode,
  mode: 'light' | 'dark',
  warnings: string[]
): AdminColorMode {
  let canvas = colorValue(variables, '--cms-color-background', fallback.canvas);
  let panel = colorValue(variables, '--cms-color-surface', fallback.panel);
  let ink = colorValue(variables, '--cms-color-text', fallback.ink);
  if (!contrasts(ink, [canvas, panel], 4.5)) {
    ({ canvas, panel, ink } = fallback);
    warnings.push(
      `${mode}: content colours used neutral admin fallbacks because text must contrast with both canvas and panel.`
    );
  }

  const guardedText = (
    property: string,
    fallbackValue: string,
    minimum: number
  ) => {
    const candidate = colorValue(variables, property, fallbackValue);
    if (contrasts(candidate, [canvas, panel], minimum)) {
      return candidate;
    }
    if (contrasts(fallbackValue, [canvas, panel], minimum)) {
      warnings.push(
        `${mode}: ${property} used its neutral admin fallback for contrast.`
      );
      return fallbackValue;
    }
    warnings.push(
      `${mode}: ${property} used the primary admin ink for contrast.`
    );
    return ink;
  };

  const guardedLink = () => {
    const primaryCandidate = colorValue(
      variables,
      '--cms-color-primary',
      fallback.link
    );
    if (contrasts(primaryCandidate, [canvas, panel], 4.5)) {
      return primaryCandidate;
    }
    const accentCandidate = colorValue(
      variables,
      '--cms-color-accent',
      fallback.link
    );
    if (contrasts(accentCandidate, [canvas, panel], 4.5)) {
      warnings.push(
        `${mode}: --cms-color-primary used the implementation accent for accessible admin links.`
      );
      return accentCandidate;
    }
    return guardedText('--cms-color-primary', fallback.link, 4.5);
  };

  const guardedPair = (
    foregroundProperty: string,
    backgroundProperty: string,
    fallbackForeground: string,
    fallbackBackground: string
  ) => {
    const foreground = colorValue(
      variables,
      foregroundProperty,
      fallbackForeground
    );
    const background = colorValue(
      variables,
      backgroundProperty,
      fallbackBackground
    );
    if (colorContrastRatio(foreground, background) >= 4.5) {
      return { foreground, background };
    }
    warnings.push(
      `${mode}: ${backgroundProperty}/${foregroundProperty} used a neutral accessible admin pair.`
    );
    return {
      foreground: fallbackForeground,
      background: fallbackBackground
    };
  };

  const primary = guardedPair(
    '--cms-color-primary-contrast',
    '--cms-color-primary',
    fallback.primaryContrast,
    fallback.primary
  );
  const accent = guardedPair(
    '--cms-color-accent-contrast',
    '--cms-color-accent',
    fallback.accentContrast,
    fallback.accent
  );

  return Object.freeze({
    canvas,
    panel,
    ink,
    muted: guardedText('--cms-color-muted-text', fallback.muted, 4.5),
    line: colorValue(variables, '--cms-color-border', fallback.line),
    primary: primary.background,
    primaryContrast: primary.foreground,
    link: guardedLink(),
    accent: accent.background,
    accentContrast: accent.foreground,
    focus: guardedText('--cms-color-focus', fallback.focus, 3),
    success: guardedText('--cms-color-success', fallback.success, 3),
    warning: guardedText('--cms-color-warning', fallback.warning, 3),
    danger: guardedText('--cms-color-danger', fallback.danger, 3)
  });
}

function adminModeDeclarations(mode: AdminColorMode) {
  return [
    `--cms-admin-canvas:${mode.canvas};`,
    `--cms-admin-panel:${mode.panel};`,
    `--cms-admin-ink:${mode.ink};`,
    `--cms-admin-muted:${mode.muted};`,
    `--cms-admin-line:${mode.line};`,
    `--cms-admin-primary:${mode.primary};`,
    `--cms-admin-primary-contrast:${mode.primaryContrast};`,
    `--cms-admin-link:${mode.link};`,
    `--cms-admin-accent:${mode.accent};`,
    `--cms-admin-accent-contrast:${mode.accentContrast};`,
    `--cms-admin-focus:${mode.focus};`,
    `--cms-admin-success:${mode.success};`,
    `--cms-admin-warning:${mode.warning};`,
    `--cms-admin-danger:${mode.danger};`
  ].join('');
}

export function resolveAdminThemePresentation(
  resolved: ResolvedTheme,
  siteId: string
) {
  const warnings: string[] = [];
  const colorModes = resolved.colorModes ?? ['light', 'dark'];
  const light = colorModes.includes('light')
    ? guardedMode(
        resolved.variables.light,
        neutralModes.light,
        'light',
        warnings
      )
    : neutralModes.light;
  const dark = colorModes.includes('dark')
    ? guardedMode(resolved.variables.dark, neutralModes.dark, 'dark', warnings)
    : neutralModes.dark;
  const lightCss = adminModeDeclarations(light);
  const darkCss = adminModeDeclarations(dark);
  const fixedMode = colorModes.length === 1 ? colorModes[0] : undefined;
  const fixedCss = fixedMode === 'dark' ? darkCss : lightCss;
  const guardedCss = fixedMode
    ? [
        `:root{color-scheme:${fixedMode};${fixedCss}}`,
        `:root[data-theme="light"],:root[data-theme="dark"]{color-scheme:${fixedMode};${fixedCss}}`
      ].join('')
    : [
        `:root{color-scheme:light dark;${lightCss}}`,
        `@media (prefers-color-scheme:dark){:root{${darkCss}}}`,
        `:root[data-theme="light"]{color-scheme:light;${lightCss}}`,
        `:root[data-theme="dark"]{color-scheme:dark;${darkCss}}`
      ].join('');
  return {
    cssText: `${resolved.cssText}${adminThemeAliasCss}${guardedCss}`,
    colorModes,
    fixedMode,
    storageKey: fixedMode ? undefined : themePreferenceStorageKey(siteId),
    contrastFallbacks: Object.freeze(warnings)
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
