// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createBaseThemeDefinition,
  defaultThemePayload,
  type BaseThemeTokenId,
  type ThemePayload
} from '@carlinacms/core/theme';
import { createHuePalette } from '@carlinacms/core/theme-palette';
import AdminTheme from '@carlinacms/sveltekit/components/admin/AdminTheme.svelte';

let view: Record<string, unknown> | undefined;

afterEach(async () => {
  if (view) await unmount(view);
  view = undefined;
  document.body.replaceChildren();
});

function open(editable?: readonly BaseThemeTokenId[]) {
  const definition = createBaseThemeDefinition({
    siteId: 'example',
    editable,
    defaults: createHuePalette(145)
  });
  const payload = defaultThemePayload(definition);
  view = flushSync(() =>
    mount(AdminTheme as never, {
      target: document.body,
      props: {
        data: {
          siteName: 'Northstar',
          revisions: [],
          theme: { lockVersion: 1, payload, definition, issues: [] }
        }
      } as never
    })
  );
  const slider = document.querySelector<HTMLInputElement>('input[type=range]');
  return {
    payload,
    slider,
    move(hue: number) {
      slider!.value = String(hue);
      slider!.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    },
    restoreButton: () =>
      [...document.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('Put the old colours back')
      ),
    toSave: () =>
      JSON.parse(
        document.querySelector<HTMLInputElement>('input[name=payload]')!.value
      ) as ThemePayload
  };
}

describe('one hue for all colours', () => {
  it('starts at the hue of the main colour and changes nothing by itself', () => {
    const { slider, payload, toSave, restoreButton } = open();
    expect(Math.abs(Number(slider!.value) - 145)).toBeLessThanOrEqual(1);
    expect(slider!.getAttribute('aria-valuetext')).toMatch(/^Green, 14\d$/);
    expect(toSave()).toEqual(payload);
    expect(restoreButton()).toBeUndefined();
  });

  it('sets the palette and leaves state colours and other values alone', () => {
    const { payload, move, toSave, slider } = open();
    move(300);
    const palette = createHuePalette(300);
    const { values } = toSave();
    for (const id of [
      'color.background',
      'color.text',
      'color.primary',
      'color.accent',
      'color.focus'
    ] as const) {
      expect(values[id]).toEqual(palette[id]);
    }
    for (const id of ['color.danger', 'typography.scale']) {
      expect(values[id]).toEqual(payload.values[id]);
    }
    expect(slider!.getAttribute('aria-valuetext')).toBe('Purple, 300');
  });

  it('puts back the colours from before the first move', () => {
    const { payload, move, toSave, restoreButton, slider } = open();
    move(20);
    move(200);
    restoreButton()!.click();
    flushSync();
    expect(toSave()).toEqual(payload);
    expect(restoreButton()).toBeUndefined();
    expect(Math.abs(Number(slider!.value) - 145)).toBeLessThanOrEqual(1);
    expect(document.activeElement).toBe(slider);
  });

  it('follows a main colour that is changed by hand', () => {
    const { move, slider } = open();
    move(300);
    const primary = document.querySelector<HTMLInputElement>(
      '[id="theme-color.primary-light"]'
    )!;
    primary.value = createHuePalette(25)['color.primary'].light;
    primary.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(slider!.getAttribute('aria-valuetext')).toMatch(/^Red, 2\d$/);
    expect(Math.abs(Number(slider!.value) - 25)).toBeLessThanOrEqual(1);
  });

  it('is left out where the main colour is locked', () => {
    expect(open(['color.background']).slider).toBeNull();
  });
});
