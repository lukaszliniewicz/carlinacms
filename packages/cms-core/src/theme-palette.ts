import type { ThemeColorTokenId } from './theme';

/**
 * A complete light and dark palette from one hue, as plain hex theme values.
 *
 * Lightness is fixed per token in OKLCH, which tracks perceived lightness, so
 * the contrast between two tokens holds at every hue; `theme-palette.test.ts`
 * checks all of them. Editors can still change any single colour afterwards.
 */
export type ThemePalette = Readonly<
  Record<ThemeColorTokenId, { readonly light: string; readonly dark: string }>
>;

/** Lightness, chroma, and the chroma that yellow hues need on top. */
type Tone = readonly [lightness: number, chroma: number, yellow?: number];

const tones = {
  'color.background': { light: [1, 0], dark: [0.19, 0.012] },
  'color.surface': { light: [0.965, 0.018, 0.03], dark: [0.25, 0.025] },
  'color.text': { light: [0.24, 0.025], dark: [0.95, 0.008] },
  'color.muted-text': { light: [0.46, 0.03], dark: [0.78, 0.022] },
  'color.border': { light: [0.84, 0.025], dark: [0.42, 0.03] },
  'color.primary': { light: [0.45, 0.17], dark: [0.8, 0.11] },
  'color.primary-contrast': { light: [1, 0], dark: [0.19, 0.03] },
  'color.accent': { light: [0.88, 0.09, 0.075], dark: [0.36, 0.08] },
  'color.accent-contrast': { light: [0.24, 0.05], dark: [0.95, 0.02] },
  'color.focus': { light: [0.45, 0.17], dark: [0.8, 0.11] }
} as const satisfies Partial<
  Record<ThemeColorTokenId, { light: Tone; dark: Tone }>
>;

/** What the state colours mean does not depend on a site's hue. */
const stateColors = {
  'color.success': { light: '#167447', dark: '#77d4a4' },
  'color.warning': { light: '#8a5a00', dark: '#f0c35b' },
  'color.danger': { light: '#a32638', dark: '#f09aa6' }
} as const;

const yellowHue = 95;

function linearRgb(lightness: number, chroma: number, hue: number) {
  const angle = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ];
}

const displayable = (channels: readonly number[]) =>
  channels.every((channel) => channel >= -0.0001 && channel <= 1.0001);

/** The most colourful sRGB value at this lightness and hue, up to `chroma`. */
function hex(lightness: number, chroma: number, hue: number) {
  let channels = linearRgb(lightness, chroma, hue);
  if (!displayable(channels)) {
    let low = 0;
    let high = chroma;
    for (let step = 0; step < 16; step += 1) {
      const middle = (low + high) / 2;
      if (displayable(linearRgb(lightness, middle, hue))) low = middle;
      else high = middle;
    }
    channels = linearRgb(lightness, low, hue);
  }
  return `#${channels
    .map((channel) => {
      const value = Math.min(1, Math.max(0, channel));
      const encoded =
        value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

/** @param hue An OKLCH hue in degrees: 25 red, 95 yellow, 145 green, 255 blue. */
export function createHuePalette(hue: number): ThemePalette {
  if (!Number.isFinite(hue)) {
    throw new Error('A palette hue must be a number of degrees.');
  }
  const angle = hue % 360;
  // Pale yellow with little chroma is beige, so hues near it get more.
  const yellow = Math.max(0, Math.cos(((angle - yellowHue) * Math.PI) / 180));
  const color = ([lightness, chroma, extra = 0]: Tone) =>
    hex(lightness, chroma + extra * yellow, angle);
  return {
    ...(Object.fromEntries(
      Object.entries(tones).map(([id, tone]) => [
        id,
        { light: color(tone.light), dark: color(tone.dark) }
      ])
    ) as Pick<ThemePalette, keyof typeof tones>),
    ...stateColors
  };
}
