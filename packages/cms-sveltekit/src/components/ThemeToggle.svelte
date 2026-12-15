<script lang="ts">
  import { Monitor, Moon, Sun } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import {
    setThemePreference,
    watchThemePreference,
    type ThemeMode,
    type ThemePreference
  } from '@carlinacms/sveltekit/theme-preference';

  const {
    storageKey,
    labels = {
      system: 'Use light theme',
      light: 'Use dark theme',
      dark: 'Use system theme'
    },
    titles
  }: {
    storageKey: string;
    labels?: Record<ThemePreference, string>;
    titles?: Record<ThemePreference, string>;
  } = $props();

  let preference = $state<ThemePreference>('system');
  let mode = $state<ThemeMode>('light');

  const chooseNext = () => {
    const next: ThemePreference =
      preference === 'system'
        ? 'light'
        : preference === 'light'
          ? 'dark'
          : 'system';
    const state = setThemePreference(storageKey, next);
    preference = state.preference;
    mode = state.mode;
  };

  onMount(() =>
    watchThemePreference(storageKey, (state) => {
      preference = state.preference;
      mode = state.mode;
    })
  );
</script>

<button
  class="cms-theme-toggle"
  type="button"
  data-theme-preference={preference}
  data-theme-mode={mode}
  aria-label={labels[preference]}
  title={titles?.[preference] ??
    `${labels[preference]} (currently ${preference})`}
  onclick={chooseNext}
>
  {#if preference === 'system'}
    <Monitor aria-hidden="true" />
  {:else if preference === 'dark'}
    <Moon aria-hidden="true" />
  {:else}
    <Sun aria-hidden="true" />
  {/if}
  <span class="visually-hidden">{labels[preference]}</span>
</button>

<style>
  .cms-theme-toggle {
    display: grid;
    width: 44px;
    height: 44px;
    flex: 0 0 44px;
    place-items: center;
    padding: 0;
    border: 1px solid
      var(--cms-admin-line, var(--cms-color-border, currentColor));
    border-radius: var(
      --cms-admin-radius-small,
      var(--cms-shape-radius-small, 0.35rem)
    );
    color: var(--cms-admin-ink, var(--cms-color-text, currentColor));
    background: var(--cms-admin-panel, var(--cms-color-surface, transparent));
    cursor: pointer;
  }

  .cms-theme-toggle:hover {
    color: var(
      --cms-admin-accent-contrast,
      var(--cms-color-accent-contrast, currentColor)
    );
    background: var(--cms-admin-accent, var(--cms-color-accent, transparent));
  }

  .cms-theme-toggle:focus-visible {
    outline: 3px solid
      var(--cms-admin-focus, var(--cms-color-focus, currentColor));
    outline-offset: 3px;
  }

  .cms-theme-toggle :global(svg) {
    width: 1.2rem;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
