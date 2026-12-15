<script lang="ts">
  import { onMount } from 'svelte';
  import {
    themePreferenceBootstrapScript,
    watchThemePreference
  } from '@carlinacms/sveltekit/theme-preference';

  const {
    cssText = '',
    storageKey
  }: {
    cssText?: string;
    storageKey?: string;
  } = $props();
  const bootstrapScript = $derived(
    storageKey ? themePreferenceBootstrapScript(storageKey) : ''
  );

  onMount(() => (storageKey ? watchThemePreference(storageKey) : undefined));
</script>

<svelte:head>
  {#if cssText}
    <!-- cssText is emitted only by the bounded CarlinaCMS theme resolver. -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- Only bounded theme CSS and the escaped engine bootstrap script are accepted. -->
    {@html `<style id="carlinacms-theme">${cssText}</style>`}
  {/if}
  {#if bootstrapScript}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- Only bounded theme CSS and the escaped engine bootstrap script are accepted. -->
    {@html `<script id="carlinacms-theme-preference">${bootstrapScript}</${'script'}>`}
  {/if}
</svelte:head>
