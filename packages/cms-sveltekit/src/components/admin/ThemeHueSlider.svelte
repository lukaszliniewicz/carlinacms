<script lang="ts">
  import { Undo2 } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import {
    DEFAULT_THEME_HUE,
    type ThemeDefinition,
    type ThemeTokenValues
  } from '@carlinacms/core/theme';
  import { colorHue, huePaletteValues } from '@carlinacms/core/theme-palette';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { themeText } from './theme.text';

  const t = useInterfaceText(themeText);

  const {
    definition,
    values,
    onchange
  }: {
    definition: ThemeDefinition;
    values: Record<string, ThemeTokenValues>;
    /** Receives the colours to set, by token. */
    onchange: (colors: Record<string, ThemeTokenValues>) => void;
  } = $props();

  /** Each name covers the hues below its number; red also covers the last ones. */
  const hueNames: ReadonlyArray<[number, InterfaceTextKey<typeof themeText>]> =
    [
      [8, 'huePink'],
      [42, 'hueRed'],
      [78, 'hueOrange'],
      [112, 'hueYellow'],
      [170, 'hueGreen'],
      [220, 'hueTurquoise'],
      [282, 'hueBlue'],
      [328, 'huePurple'],
      [360, 'huePink']
    ];

  /** Where the main colour is on the slider now. */
  function currentHue() {
    const primary = values['color.primary'];
    const found = colorHue(String(primary?.light ?? primary?.dark));
    return Math.round(found ?? DEFAULT_THEME_HUE) % 360;
  }

  let hue = $state(untrack(currentHue));
  let previous = $state.raw<Record<string, ThemeTokenValues>>();
  let slider: HTMLInputElement;

  const name = $derived(t(hueNames.find(([end]) => hue < end)![1]));

  function choose(next: number) {
    hue = next;
    const colors = huePaletteValues(definition, next);
    previous ??= Object.fromEntries(
      Object.keys(colors).map((id) => [id, $state.snapshot(values[id])])
    );
    onchange(colors);
  }

  function restore() {
    if (previous) onchange(previous);
    previous = undefined;
    hue = currentHue();
    slider.focus();
  }
</script>

<div class="theme-hue">
  <label for="theme-palette-hue">{t('paletteHue')}</label>
  <p id="theme-palette-hue-help">{t('paletteHueHelp')}</p>
  <input
    bind:this={slider}
    id="theme-palette-hue"
    type="range"
    min="0"
    max="359"
    value={hue}
    aria-describedby="theme-palette-hue-help"
    aria-valuetext={`${name}, ${hue}`}
    oninput={(event) => choose(event.currentTarget.valueAsNumber)}
  />
  <div class="theme-hue-choice">
    <output for="theme-palette-hue">{name} <code>{hue}</code></output>
    {#if previous}
      <button class="button-secondary" type="button" onclick={restore}>
        <Undo2 aria-hidden="true" />{t('restoreColours')}
      </button>
    {/if}
  </div>
</div>
