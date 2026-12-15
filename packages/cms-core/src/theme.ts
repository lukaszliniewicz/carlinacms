import type { SiteDefinition } from './site-definition';

export const BASE_THEME_TOKEN_IDS = [
  'color.background',
  'color.surface',
  'color.text',
  'color.muted-text',
  'color.border',
  'color.primary',
  'color.primary-contrast',
  'color.accent',
  'color.accent-contrast',
  'color.focus',
  'color.success',
  'color.warning',
  'color.danger',
  'typography.body-font',
  'typography.heading-font',
  'typography.base-size',
  'typography.line-height',
  'typography.heading-weight',
  'typography.scale',
  'shape.border-width',
  'shape.radius-small',
  'shape.radius-medium',
  'shape.radius-large'
] as const;

export type BaseThemeTokenId = (typeof BASE_THEME_TOKEN_IDS)[number];
export type ThemeColorMode = 'light' | 'dark';
export type ThemeTokenMode = 'shared' | 'light' | 'dark';
export type ThemeTokenValue = string | number;
export type ThemeTokenValues = Partial<
  Readonly<Record<ThemeTokenMode, ThemeTokenValue>>
>;

interface ThemeTokenBase {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly cssVariable: string;
  readonly editable: boolean;
  readonly modes: readonly ThemeTokenMode[];
  readonly defaultValue: ThemeTokenValues;
}

export interface ThemeColorTokenDefinition extends ThemeTokenBase {
  readonly kind: 'color';
  readonly contrastWith?: string;
  readonly minimumContrast?: number;
}

export interface ThemeFontStackDefinition {
  readonly id: string;
  readonly label: string;
  /**
   * A code-owned, locally installed CSS font-family stack. Stored values
   * contain only the option ID, never this CSS fragment.
   */
  readonly stack: string;
}

export interface ThemeFontTokenDefinition extends ThemeTokenBase {
  readonly kind: 'font';
  readonly options: readonly ThemeFontStackDefinition[];
}

export interface ThemeNumberTokenDefinition extends ThemeTokenBase {
  readonly kind: 'number';
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
  readonly unit: '' | 'px' | 'rem';
}

export type ThemeTokenDefinition =
  | ThemeColorTokenDefinition
  | ThemeFontTokenDefinition
  | ThemeNumberTokenDefinition;

export interface ThemeDefinition {
  readonly schemaVersion: 1;
  /**
   * Colour presentations the implementation actually supports. Omitting the
   * field preserves the historical adaptive light/dark contract.
   */
  readonly colorModes?: readonly ThemeColorMode[];
  readonly tokens: readonly ThemeTokenDefinition[];
}

export interface ThemePayload {
  readonly schemaVersion: 1;
  readonly values: Readonly<Record<string, ThemeTokenValues>>;
}

export interface ThemeValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly path: string;
  readonly code: string;
  readonly message: string;
  /** Values for the translated message's `{name}` placeholders. */
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface ResolvedTheme {
  readonly payload: ThemePayload;
  readonly colorModes?: readonly ThemeColorMode[];
  readonly variables: {
    readonly light: Readonly<Record<string, string>>;
    readonly dark: Readonly<Record<string, string>>;
  };
  readonly cssText: string;
  readonly contrast: readonly ThemeValidationIssue[];
}

const identifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const cssVariablePattern = /^--[a-z][a-z0-9-]*$/;
const colorPattern = /^#[0-9a-fA-F]{6}$/;
const defaultThemeColorModes = Object.freeze([
  'light',
  'dark'
] as const satisfies readonly ThemeColorMode[]);

export function themeColorModes(
  definition: ThemeDefinition
): readonly ThemeColorMode[] {
  return definition.colorModes ?? defaultThemeColorModes;
}

const colorDefaults: Readonly<
  Record<
    Extract<BaseThemeTokenId, `color.${string}`>,
    {
      label: string;
      light: string;
      dark: string;
      contrastWith?: string;
      minimumContrast?: number;
    }
  >
> = Object.freeze({
  'color.background': {
    label: 'Page background',
    light: '#ffffff',
    dark: '#16151a'
  },
  'color.surface': {
    label: 'Raised surface',
    light: '#f5f3f7',
    dark: '#242128'
  },
  'color.text': {
    label: 'Body text',
    light: '#211f25',
    dark: '#f4f1f7',
    contrastWith: 'color.background',
    minimumContrast: 4.5
  },
  'color.muted-text': {
    label: 'Muted text',
    light: '#625d69',
    dark: '#c3bdc9',
    contrastWith: 'color.background',
    minimumContrast: 4.5
  },
  'color.border': {
    label: 'Borders',
    light: '#d9d4de',
    dark: '#4a454f'
  },
  'color.primary': {
    label: 'Primary',
    light: '#51406b',
    dark: '#bca4dc'
  },
  'color.primary-contrast': {
    label: 'Primary contrast',
    light: '#ffffff',
    dark: '#21182d',
    contrastWith: 'color.primary',
    minimumContrast: 4.5
  },
  'color.accent': {
    label: 'Accent',
    light: '#d7a62b',
    dark: '#e7c76d'
  },
  'color.accent-contrast': {
    label: 'Accent contrast',
    light: '#241a03',
    dark: '#241a03',
    contrastWith: 'color.accent',
    minimumContrast: 4.5
  },
  'color.focus': {
    label: 'Focus indicator',
    light: '#1264a3',
    dark: '#75bdf2',
    contrastWith: 'color.background',
    minimumContrast: 3
  },
  'color.success': {
    label: 'Success',
    light: '#167447',
    dark: '#77d4a4'
  },
  'color.warning': {
    label: 'Warning',
    light: '#926200',
    dark: '#f0c35b'
  },
  'color.danger': {
    label: 'Danger',
    light: '#a32638',
    dark: '#f09aa6'
  }
});

const numberDefaults: Readonly<
  Record<
    Exclude<
      BaseThemeTokenId,
      `color.${string}` | 'typography.body-font' | 'typography.heading-font'
    >,
    {
      label: string;
      value: number;
      minimum: number;
      maximum: number;
      step: number;
      unit: '' | 'px' | 'rem';
    }
  >
> = Object.freeze({
  'typography.base-size': {
    label: 'Base type size',
    value: 1,
    minimum: 0.875,
    maximum: 1.25,
    step: 0.025,
    unit: 'rem'
  },
  'typography.line-height': {
    label: 'Body line height',
    value: 1.6,
    minimum: 1.2,
    maximum: 2,
    step: 0.05,
    unit: ''
  },
  'typography.heading-weight': {
    label: 'Heading weight',
    value: 700,
    minimum: 400,
    maximum: 900,
    step: 50,
    unit: ''
  },
  'typography.scale': {
    label: 'Type scale',
    value: 1.25,
    minimum: 1.1,
    maximum: 1.5,
    step: 0.025,
    unit: ''
  },
  'shape.border-width': {
    label: 'Border width',
    value: 1,
    minimum: 0,
    maximum: 4,
    step: 1,
    unit: 'px'
  },
  'shape.radius-small': {
    label: 'Small radius',
    value: 0.35,
    minimum: 0,
    maximum: 2,
    step: 0.05,
    unit: 'rem'
  },
  'shape.radius-medium': {
    label: 'Medium radius',
    value: 0.75,
    minimum: 0,
    maximum: 3,
    step: 0.05,
    unit: 'rem'
  },
  'shape.radius-large': {
    label: 'Large radius',
    value: 1.5,
    minimum: 0,
    maximum: 5,
    step: 0.1,
    unit: 'rem'
  }
});

const defaultFontStacks = Object.freeze([
  {
    id: 'system-sans',
    label: 'System sans serif',
    stack: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  },
  {
    id: 'system-serif',
    label: 'System serif',
    stack: 'ui-serif, Georgia, "Times New Roman", serif'
  }
] as const satisfies readonly ThemeFontStackDefinition[]);

export function createBaseThemeDefinition(options: {
  readonly siteId: string;
  readonly colorModes?: readonly ThemeColorMode[];
  readonly include?: readonly BaseThemeTokenId[];
  readonly editable?: readonly BaseThemeTokenId[];
  readonly fontStacks?: readonly ThemeFontStackDefinition[];
  readonly defaults?: Partial<
    Readonly<Record<BaseThemeTokenId, ThemeTokenValues>>
  >;
  readonly additionalTokens?: readonly ThemeTokenDefinition[];
}): ThemeDefinition {
  const include = options.include ?? BASE_THEME_TOKEN_IDS;
  const editable = new Set(options.editable ?? include);
  const fontStacks = options.fontStacks?.length
    ? options.fontStacks
    : defaultFontStacks;
  const tokens: ThemeTokenDefinition[] = [];
  for (const id of include) {
    if (id.startsWith('color.')) {
      const value =
        colorDefaults[id as Extract<BaseThemeTokenId, `color.${string}`>];
      tokens.push({
        id,
        kind: 'color',
        label: value.label,
        description: `${value.label} in light and dark presentation.`,
        cssVariable: `--cms-${id.replaceAll('.', '-')}`,
        editable: editable.has(id),
        modes: ['light', 'dark'],
        defaultValue: {
          light: options.defaults?.[id]?.light ?? value.light,
          dark: options.defaults?.[id]?.dark ?? value.dark
        },
        contrastWith: value.contrastWith,
        minimumContrast: value.minimumContrast
      });
      continue;
    }
    if (id === 'typography.body-font' || id === 'typography.heading-font') {
      tokens.push({
        id,
        kind: 'font',
        label: id === 'typography.body-font' ? 'Body font' : 'Heading font',
        description:
          'A code-declared font stack installed by the implementation.',
        cssVariable: `--cms-${id.replaceAll('.', '-')}`,
        editable: editable.has(id),
        modes: ['shared'],
        defaultValue: {
          shared:
            options.defaults?.[id]?.shared ??
            fontStacks[
              id === 'typography.heading-font' && fontStacks.length > 1 ? 1 : 0
            ].id
        },
        options: fontStacks
      });
      continue;
    }
    const value = numberDefaults[id as keyof typeof numberDefaults];
    tokens.push({
      id,
      kind: 'number',
      label: value.label,
      description: `The ${value.label.toLowerCase()}, within the allowed range.`,
      cssVariable: `--cms-${id.replaceAll('.', '-')}`,
      editable: editable.has(id),
      modes: ['shared'],
      defaultValue: {
        shared: options.defaults?.[id]?.shared ?? value.value
      },
      minimum: value.minimum,
      maximum: value.maximum,
      step: value.step,
      unit: value.unit
    });
  }
  tokens.push(...(options.additionalTokens ?? []));
  const definition = {
    schemaVersion: 1 as const,
    ...(options.colorModes ? { colorModes: options.colorModes } : {}),
    tokens
  };
  validateThemeDefinition(definition, options.siteId);
  return definition;
}

export function siteThemeDefinition(site: SiteDefinition): ThemeDefinition {
  return site.theme ?? createBaseThemeDefinition({ siteId: site.id });
}

export function validateThemeDefinition(
  definition: ThemeDefinition,
  siteId: string
) {
  if (definition.schemaVersion !== 1) {
    throw new Error('Theme definitions must use schema version 1.');
  }
  if (!definition.tokens.length) {
    throw new Error('A theme definition must declare at least one token.');
  }
  if (
    definition.colorModes !== undefined &&
    !Array.isArray(definition.colorModes)
  ) {
    throw new Error(
      'Theme colorModes must be ["light"], ["dark"], or ["light", "dark"].'
    );
  }
  const colorModes = themeColorModes(definition);
  const colorModeKey = colorModes.join(',');
  if (
    colorModeKey !== 'light' &&
    colorModeKey !== 'dark' &&
    colorModeKey !== 'light,dark'
  ) {
    throw new Error(
      'Theme colorModes must be ["light"], ["dark"], or ["light", "dark"].'
    );
  }
  const tokens = new Map<string, ThemeTokenDefinition>();
  const cssVariables = new Set<string>();
  for (const token of definition.tokens) {
    const base = BASE_THEME_TOKEN_IDS.includes(token.id as BaseThemeTokenId);
    if (
      !identifierPattern.test(token.id) ||
      (!base && !token.id.startsWith(`${siteId}.`))
    ) {
      throw new Error(
        `Theme token "${token.id}" must use the base vocabulary or the "${siteId}." namespace.`
      );
    }
    if (tokens.has(token.id)) {
      throw new Error(`Theme token "${token.id}" is declared twice.`);
    }
    if (
      !cssVariablePattern.test(token.cssVariable) ||
      (base
        ? !token.cssVariable.startsWith('--cms-')
        : !token.cssVariable.startsWith(`--${siteId}-`)) ||
      cssVariables.has(token.cssVariable)
    ) {
      throw new Error(
        `Theme token "${token.id}" needs a unique, correctly namespaced CSS variable.`
      );
    }
    if (!token.label.trim() || !token.description.trim()) {
      throw new Error(`Theme token "${token.id}" needs guidance.`);
    }
    const expectedModes =
      token.kind === 'color' ? ['light', 'dark'] : ['shared'];
    if (
      token.modes.length !== expectedModes.length ||
      expectedModes.some(
        (mode) => !token.modes.includes(mode as ThemeTokenMode)
      )
    ) {
      throw new Error(
        `Theme token "${token.id}" declares invalid modes for ${token.kind}.`
      );
    }
    if (
      token.kind === 'font' &&
      (!token.options.length ||
        token.options.some(
          (option, index, options) =>
            !identifierPattern.test(option.id) ||
            !option.label.trim() ||
            !option.stack.trim() ||
            /(?:url\s*\(|@import|[{};])/i.test(option.stack) ||
            options.findIndex((candidate) => candidate.id === option.id) !==
              index
        ))
    ) {
      throw new Error(
        `Theme font token "${token.id}" must use unique code-owned local stacks.`
      );
    }
    if (
      token.kind === 'number' &&
      (!Number.isFinite(token.minimum) ||
        !Number.isFinite(token.maximum) ||
        !Number.isFinite(token.step) ||
        token.minimum > token.maximum ||
        token.step <= 0)
    ) {
      throw new Error(`Theme number token "${token.id}" has invalid bounds.`);
    }
    tokens.set(token.id, token);
    cssVariables.add(token.cssVariable);
  }
  for (const token of definition.tokens) {
    if (
      token.kind === 'color' &&
      ((token.contrastWith && !tokens.has(token.contrastWith)) ||
        (token.minimumContrast !== undefined &&
          (token.minimumContrast < 1 || token.minimumContrast > 21)))
    ) {
      throw new Error(
        `Theme colour token "${token.id}" has an invalid contrast relationship.`
      );
    }
  }
  const defaults = defaultThemePayload(definition);
  const validation = validateThemePayload(definition, defaults);
  if (!validation.valid) {
    throw new Error(
      `Theme defaults are invalid: ${validation.issues
        .map((issue) => issue.message)
        .join(' ')}`
    );
  }
}

export function defaultThemePayload(definition: ThemeDefinition): ThemePayload {
  return {
    schemaVersion: 1,
    values: Object.fromEntries(
      definition.tokens.map((token) => [token.id, { ...token.defaultValue }])
    )
  };
}

function validTokenValue(token: ThemeTokenDefinition, value: unknown) {
  if (token.kind === 'color') {
    return typeof value === 'string' && colorPattern.test(value);
  }
  if (token.kind === 'font') {
    return (
      typeof value === 'string' &&
      token.options.some((option) => option.id === value)
    );
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < token.minimum ||
    value > token.maximum
  ) {
    return false;
  }
  const steps = (value - token.minimum) / token.step;
  return Math.abs(steps - Math.round(steps)) < 0.000001;
}

export function normalizeThemePayload(
  definition: ThemeDefinition,
  input?: ThemePayload
): ThemePayload {
  const inputValues =
    input?.values && typeof input.values === 'object' ? input.values : {};
  return {
    schemaVersion: 1,
    values: Object.fromEntries(
      definition.tokens.map((token) => [
        token.id,
        Object.fromEntries(
          token.modes.map((mode) => [
            mode,
            inputValues[token.id]?.[mode] ?? token.defaultValue[mode]
          ])
        )
      ])
    )
  };
}

export function validateThemePayload(
  definition: ThemeDefinition,
  input: ThemePayload
) {
  const issues: ThemeValidationIssue[] = [];
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<ThemePayload>)
      : undefined;
  const inputValues =
    candidate?.values && typeof candidate.values === 'object'
      ? candidate.values
      : {};
  if (candidate?.schemaVersion !== definition.schemaVersion) {
    issues.push({
      severity: 'error',
      path: 'schemaVersion',
      code: 'unsupported_schema',
      message: `Theme values must use schema version ${definition.schemaVersion}.`
    });
  }
  const definitions = new Map(
    definition.tokens.map((token) => [token.id, token])
  );
  for (const id of Object.keys(inputValues)) {
    if (!definitions.has(id)) {
      issues.push({
        severity: 'error',
        path: `values.${id}`,
        code: 'unknown_token',
        message: `Theme token "${id}" is not declared by this implementation.`,
        params: { label: id, tokenId: id }
      });
    }
  }
  for (const token of definition.tokens) {
    const values = inputValues[token.id];
    if (!values) {
      issues.push({
        severity: 'error',
        path: `values.${token.id}`,
        code: 'missing_token',
        message: `${token.label} is required.`,
        params: { label: token.label, tokenId: token.id }
      });
      continue;
    }
    for (const mode of Object.keys(values) as ThemeTokenMode[]) {
      if (!token.modes.includes(mode)) {
        issues.push({
          severity: 'error',
          path: `values.${token.id}.${mode}`,
          code: 'unsupported_mode',
          message: `${token.label} does not support ${mode} values.`,
          params: { label: token.label, tokenId: token.id }
        });
      }
    }
    for (const mode of token.modes) {
      if (!validTokenValue(token, values[mode])) {
        issues.push({
          severity: 'error',
          path: `values.${token.id}.${mode}`,
          code: 'invalid_token_value',
          message: `${token.label} has a value outside its declared ${token.kind} constraints.`,
          params: { label: token.label, tokenId: token.id }
        });
      }
    }
  }
  const normalized = normalizeThemePayload(definition, input);
  if (!issues.some((issue) => issue.severity === 'error')) {
    issues.push(...themeContrastIssues(definition, normalized));
  }
  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    payload: normalized,
    issues
  };
}

function linearChannel(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function colorContrastRatio(foreground: string, background: string) {
  const channels = (color: string) => [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16)
  ];
  const luminance = (color: string) => {
    const [red, green, blue] = channels(color).map(linearChannel);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function themeContrastIssues(
  definition: ThemeDefinition,
  payload: ThemePayload
) {
  const issues: ThemeValidationIssue[] = [];
  for (const token of definition.tokens) {
    if (
      token.kind !== 'color' ||
      !token.contrastWith ||
      !token.minimumContrast
    ) {
      continue;
    }
    const background = definition.tokens.find(
      (candidate) => candidate.id === token.contrastWith
    );
    if (!background || background.kind !== 'color') continue;
    for (const mode of ['light', 'dark'] as const) {
      const foregroundValue = payload.values[token.id]?.[mode];
      const backgroundValue = payload.values[background.id]?.[mode];
      if (
        typeof foregroundValue !== 'string' ||
        typeof backgroundValue !== 'string' ||
        !colorPattern.test(foregroundValue) ||
        !colorPattern.test(backgroundValue)
      ) {
        continue;
      }
      const ratio = colorContrastRatio(foregroundValue, backgroundValue);
      if (ratio < token.minimumContrast) {
        issues.push({
          severity: 'warning',
          path: `values.${token.id}.${mode}`,
          code: 'insufficient_contrast',
          message: `${token.label} has ${ratio.toFixed(2)}:1 contrast against ${background.label} in ${mode} mode; ${token.minimumContrast}:1 is recommended.`,
          params: {
            label: token.label,
            tokenId: token.id,
            ratio: Number(ratio.toFixed(2)),
            minimum: token.minimumContrast
          }
        });
      }
    }
  }
  return issues;
}

function cssTokenValue(token: ThemeTokenDefinition, value: ThemeTokenValue) {
  if (token.kind === 'font') {
    return token.options.find((option) => option.id === value)!.stack;
  }
  if (token.kind === 'number') return `${value}${token.unit}`;
  return String(value).toLowerCase();
}

export function resolveTheme(
  definition: ThemeDefinition,
  input?: ThemePayload,
  selector = ':root'
): ResolvedTheme {
  if (!/^:[a-z-]+$|^\.[a-z][a-z0-9_-]*$/.test(selector)) {
    throw new Error(
      'Theme CSS selector must be a simple root or class selector.'
    );
  }
  const validation = validateThemePayload(
    definition,
    input ?? defaultThemePayload(definition)
  );
  if (!validation.valid) {
    throw new Error(
      `Theme values are invalid: ${validation.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.message)
        .join(' ')}`
    );
  }
  const payload = validation.payload;
  const colorModes = themeColorModes(definition);
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const token of definition.tokens) {
    const shared = payload.values[token.id]?.shared;
    const lightValue = payload.values[token.id]?.light ?? shared;
    const darkValue = payload.values[token.id]?.dark ?? lightValue;
    if (lightValue !== undefined) {
      light[token.cssVariable] = cssTokenValue(token, lightValue);
    }
    if (darkValue !== undefined) {
      dark[token.cssVariable] = cssTokenValue(token, darkValue);
    }
  }
  const declarations = (values: Record<string, string>) =>
    Object.entries(values)
      .map(([property, value]) => `${property}:${value};`)
      .join('');
  const defaultMode = colorModes[0];
  const defaultVariables = defaultMode === 'dark' ? dark : light;
  const modeCss =
    colorModes.length === 1
      ? `${selector}{color-scheme:${defaultMode};${declarations(defaultVariables)}}` +
        `${selector}[data-theme="light"],${selector}[data-theme="dark"]{color-scheme:${defaultMode};${declarations(defaultVariables)}}`
      : `${selector}{color-scheme:light dark;${declarations(light)}}` +
        `@media (prefers-color-scheme:dark){${selector}{${declarations(dark)}}}` +
        `${selector}[data-theme="light"]{color-scheme:light;${declarations(light)}}` +
        `${selector}[data-theme="dark"]{color-scheme:dark;${declarations(dark)}}`;
  return {
    payload,
    colorModes,
    variables: { light, dark },
    cssText: modeCss,
    contrast: themeContrastIssues(definition, payload)
  };
}
