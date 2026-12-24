<script lang="ts">
  // SvelteKit loads the root error page with every route, the administration
  // included, so the site's styles are linked only while this is shown.
  import stylesheet from '../app.css?url';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { resolveTheme } from '@carlinacms/core/theme';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';
  import { themePreferenceStorageKey } from '@carlinacms/sveltekit/theme-preference';
  import { northstarSiteDefinition } from '#lib/site/definition.ts';
</script>

<svelte:head>
  <link rel="stylesheet" href={stylesheet} />
</svelte:head>

<!-- An error may come before any stored theme is read, so this page uses the
     one in the code. -->
<ThemeHead
  cssText={resolveTheme(northstarSiteDefinition.theme).cssText}
  storageKey={themePreferenceStorageKey(northstarSiteDefinition.id)}
/>

<main id="main-content" class="error-page">
  <h1>{page.error?.message ?? 'The requested page could not be found.'}</h1>
  <p>Error {page.status}. <a href={resolve('/')}>Return to Northstar</a></p>
</main>
