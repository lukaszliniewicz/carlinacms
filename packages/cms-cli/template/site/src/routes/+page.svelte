<script lang="ts">
  import '../app.css';
  import LanguageList from '#lib/site/components/LanguageList.svelte';
  import SiteNotice from '#lib/site/components/SiteNotice.svelte';
  import type { PageData } from './$types';

  const { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.siteName}</title>
  <meta name="robots" content="noindex, follow" />
  <script
    src="/choose-language.js"
    data-locales={data.locales.map((locale) => locale.code).join(',')}
    data-default={data.primaryLocale}
    data-cookie={data.cookieName}
  ></script>
  <noscript>
    <meta http-equiv="refresh" content={`0; url=/${data.primaryLocale}`} />
  </noscript>
</svelte:head>

<SiteNotice siteName={data.siteName}>
  <LanguageList locales={data.locales} />
</SiteNotice>
