<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { PageContent } from '@carlinacms/core/content-types';
  import { brandMediaForDisplay } from '@carlinacms/core/brand';
  import SeoHead from '@carlinacms/sveltekit/components/SeoHead.svelte';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { siteDefinition } from '../definition';
  import SiteFooter from './SiteFooter.svelte';
  import SiteHeader from './SiteHeader.svelte';

  /** Header, footer and head tags around a collection's list or detail. */
  const {
    data,
    seo,
    children
  }: {
    data: Record<string, any>;
    seo: { page: PageContent; alternates: PageContent[] };
    children: Snippet;
  } = $props();

  const variants = $derived([seo.page, ...seo.alternates]);
  const currentPath = $derived(localizedPath(seo.page));
  const publicLogo = $derived(
    brandMediaForDisplay(
      data.presentation?.brand?.resolved?.media?.['public-logo'],
      { width: 40, density: 3 }
    )
  );
  const brand = $derived({
    name:
      data.presentation?.brand?.resolved?.organization?.name ??
      siteDefinition.name,
    logo: {
      path: publicLogo?.path ?? siteDefinition.organization.logo.path,
      width: publicLogo?.width ?? siteDefinition.organization.logo.width,
      height: publicLogo?.height ?? siteDefinition.organization.logo.height,
      alt: publicLogo?.alt ?? '',
      decorative: publicLogo?.decorative ?? true
    }
  });
</script>

<ThemeHead
  cssText={data.presentation?.theme?.resolved?.cssText}
  storageKey={data.presentation?.theme?.preference?.storageKey}
/>
<SeoHead
  page={seo.page}
  alternates={seo.alternates}
  settings={data.settings}
  site={siteDefinition}
  organization={{ name: siteDefinition.organization.name }}
  locales={data.locales}
  primaryLocale={data.primaryLocale}
  brand={data.presentation?.brand?.resolved}
  siteSeo={data.presentation?.seo?.payload}
  siteUrl={data.siteUrl}
/>

<SiteHeader
  locale={data.locale}
  messages={data.messages}
  navigation={data.navigation}
  {variants}
  locales={data.locales}
  {currentPath}
  {brand}
  themeStorageKey={data.presentation?.theme?.preference?.storageKey}
/>

<main id="main-content" class="page-main collection-main">
  {@render children()}
</main>

<SiteFooter
  locale={data.locale}
  settings={data.settings}
  editorLink={!data.staticTier}
/>

<style>
  .collection-main {
    display: grid;
    gap: 2rem;
    margin-inline: auto;
    max-width: 72rem;
    padding: 2rem 1rem 4rem;
  }
</style>
