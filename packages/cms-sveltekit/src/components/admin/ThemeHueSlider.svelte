<script lang="ts">
  import { Undo2 } from '@lucide/svelte';
  import {
    DEFAULT_THEME_HUE,
    themeColorModes,
    type ThemeDefinition,
    type ThemeTokenValues
  } from '@carlinacms/core/theme';
  import {
    colorHue,
    createHuePalette,
    huePaletteValues
  } from '@carlinacms/core/theme-palette';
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

  /** Each name covers the hues below its number; pink is at both ends. */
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

  const mode = $derived(themeColorModes(definition)[0]);
  let chosen = $state<number>();

  // The slider follows the main colour, also when it is changed by hand. A hue
  // chosen here is kept as it is: its hex colour is a rounded one.
  const hue = $derived.by(() => {
    const primary = String(values['color.primary']?.[mode]);
    if (
      chosen !== undefined &&
      primary === createHuePalette(chosen)['color.primary'][mode]
    )
      return chosen;
    return Math.round(colorHue(primary) ?? DEFAULT_THEME_HUE) % 360;
  });
  let previous = $state.raw<Record<string, ThemeTokenValues>>();
  let slider: HTMLInputElement;

  const name = $derived(t(hueNames.find(([end]) => hue < end)![1]));

  function choose(next: number) {
    chosen = next;
    const colors = huePaletteValues(definition, next);
    previous ??= Object.fromEntries(
      Object.keys(colors).map((id) => [id, $state.snapshot(values[id])])
    );
    onchange(colors);
  }

  function restore() {
    if (previous) onchange(previous);
    previous = undefined;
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
