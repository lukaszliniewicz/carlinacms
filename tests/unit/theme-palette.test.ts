import { describe, expect, it } from 'vitest';
import {
  colorContrastRatio,
  createBaseThemeDefinition,
  defaultThemePayload,
  resolveTheme,
  validateThemePayload
} from '@carlinacms/core/theme';
import {
  colorHue,
  createHuePalette,
  huePaletteValues
} from '@carlinacms/core/theme-palette';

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

  it('changes only the colours an editor may change', () => {
    const values = huePaletteValues(
      createBaseThemeDefinition({
        siteId: 'example',
        include: [
          'color.background',
          'color.primary',
          'color.danger',
          'shape.radius-medium'
        ],
        editable: ['color.primary', 'color.danger', 'shape.radius-medium']
      }),
      145
    );
    expect(values).toEqual({
      'color.primary': createHuePalette(145)['color.primary']
    });
  });

  it('gives a theme with one colour mode values it accepts', () => {
    const definition = createBaseThemeDefinition({
      siteId: 'example',
      colorModes: ['light']
    });
    const payload = defaultThemePayload(definition);
    expect(
      validateThemePayload(definition, {
        ...payload,
        values: { ...payload.values, ...huePaletteValues(definition, 20) }
      }).issues
    ).toEqual([]);
  });

  it('finds the hue a palette was made from', () => {
    for (let hue = 0; hue < 360; hue += 1) {
      const found = colorHue(createHuePalette(hue)['color.primary'].light)!;
      const distance = Math.abs(((found - hue + 540) % 360) - 180);
      expect(distance, `hue ${hue}`).toBeLessThan(1.5);
    }
  });

  it('finds no hue in a grey or in something else', () => {
    for (const color of ['#000000', '#ffffff', '#7b7c7e', 'red', '']) {
      expect(colorHue(color)).toBeUndefined();
    }
  });
});
