import { describe, expect, it } from 'vitest';
import {
  colorContrastRatio,
  createBaseThemeDefinition,
  resolveTheme
} from '@carlinacms/core/theme';
import { createHuePalette } from '@carlinacms/core/theme-palette';

const text = [
  ['color.text', 'color.background'],
  ['color.text', 'color.surface'],
  ['color.muted-text', 'color.background'],
  ['color.muted-text', 'color.surface'],
  ['color.primary', 'color.background'],
  ['color.primary', 'color.surface'],
  ['color.primary-contrast', 'color.primary'],
  ['color.accent-contrast', 'color.accent'],
  ['color.success', 'color.background'],
  ['color.warning', 'color.background'],
  ['color.danger', 'color.background']
] as const;

describe('one-hue palette', () => {
  it('keeps text readable at every hue in both modes', () => {
    for (let hue = 0; hue < 360; hue += 1) {
      const palette = createHuePalette(hue);
      for (const mode of ['light', 'dark'] as const) {
        for (const [foreground, background] of text) {
          expect(
            colorContrastRatio(
              palette[foreground][mode],
              palette[background][mode]
            ),
            `${mode} ${foreground} on ${background} at hue ${hue}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('fills a theme definition without contrast warnings', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'example',
      defaults: createHuePalette(20)
    });
    expect(resolveTheme(definition).contrast).toEqual([]);
  });

  it('refuses a hue that is not a number', () => {
    expect(() => createHuePalette(Number.NaN)).toThrow('degrees');
  });
});
