<script lang="ts">
  import '../../app.css';
  import LanguageList from '#lib/site/components/LanguageList.svelte';
  import SiteNotice from '#lib/site/components/SiteNotice.svelte';
  import type { PageProps } from './$types';

  const { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Page not found | {data.siteName}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<SiteNotice siteName={data.siteName}>
  <div class="not-found">
    <h1>Page not found.</h1>
    <p>Nothing is published at this address. The home page of each language:</p>
  </div>
  <LanguageList locales={data.locales} />
</SiteNotice>

<style>
  .not-found {
    display: grid;
    gap: 0.75rem;
  }

  .not-found p {
    margin: 0;
    max-width: 34ch;
  }
</style>
