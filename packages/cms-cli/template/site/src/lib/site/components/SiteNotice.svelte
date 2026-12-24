<script lang="ts">
  // SvelteKit loads the root error page with every route, the administration
  // included, so the site's styles are linked only while this is shown.
  import stylesheet from '../../../app.css?url';
  import type { Snippet } from 'svelte';
  import { resolveTheme } from '@carlinacms/core/theme';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';
  import { themePreferenceStorageKey } from '@carlinacms/sveltekit/theme-preference';
  import { siteDefinition } from '../definition';

  // A page outside any language: the chooser at /, the static 404 and errors.
  // It has no stored theme to read, so it uses the one in the code.
  const { children }: { children: Snippet } = $props();
</script>

<svelte:head>
  <link rel="stylesheet" href={stylesheet} />
</svelte:head>

<ThemeHead
  cssText={resolveTheme(siteDefinition.theme).cssText}
  storageKey={themePreferenceStorageKey(siteDefinition.id)}
/>

<main id="main-content" class="site-notice">
  <p class="wordmark">{siteDefinition.name}</p>
  {@render children()}
</main>

<style>
  .site-notice {
    display: grid;
    align-content: center;
    gap: clamp(2rem, 5vw, 3rem);
    width: min(36rem, calc(100% - 2 * var(--gutter)));
    min-height: 100vh;
    margin: 0 auto;
    padding-block: 3rem;
  }

  .site-notice .wordmark {
    margin: 0;
  }
</style>
