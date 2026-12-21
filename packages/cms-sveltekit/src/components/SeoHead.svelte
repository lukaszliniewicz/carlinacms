<script lang="ts">
  import type {
    CoreSiteSettings,
    PageContent,
    SiteLocale
  } from '@carlinacms/core/content-types';
  import type { SiteDefinition } from '@carlinacms/core/site-definition';
  import type { ResolvedBrandProfile } from '@carlinacms/core/brand';
  import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
  import {
    resolveSeoPresentation,
    serializeJsonLd
  } from '@carlinacms/sveltekit/seo';
  import { page as currentPage } from '$app/state';

  const {
    page,
    alternates = [],
    settings,
    site,
    organization = {},
    locales = [],
    primaryLocale = 'en',
    brand,
    siteSeo,
    siteUrl
  }: {
    page: PageContent;
    alternates?: PageContent[];
    settings: CoreSiteSettings;
    site: Pick<SiteDefinition, 'name' | 'organization'>;
    organization?: {
      name?: string;
      siteName?: string;
      street?: string;
      postalCode?: string;
      city?: string;
      phone?: string;
      email?: string;
    };
    locales?: SiteLocale[];
    primaryLocale?: string;
    brand?: ResolvedBrandProfile;
    siteSeo?: SiteSeoPayload;
    /** The site's canonical origin, for absolute URLs. */
    siteUrl?: string;
  } = $props();
  // A site that answers on several hosts keeps one canonical origin by
  // passing siteUrl; otherwise the address of this request is the origin.
  const origin = $derived(siteUrl ?? currentPage.url.origin);
  const presentation = $derived(
    resolveSeoPresentation(page, alternates, {
      site,
      primaryLocale,
      defaultSocialImage: settings.defaultSocialImage,
      organization,
      locales,
      brand,
      siteSeo,
      siteUrl: origin
    })
  );
  const seo = $derived(presentation.metadata);
  const localeDefinition = $derived(
    locales.find((item) => item.code === page.locale)
  );
  const openGraphAlternates = $derived(
    seo.alternates.filter((alternate) => alternate.locale !== page.locale)
  );
  const jsonLdText = $derived(serializeJsonLd(presentation.structuredData));
  const socialImageType = $derived(
    (() => {
      const pathname = new URL(seo.socialImage).pathname.toLowerCase();
      if (/\.png$/.test(pathname)) return 'image/png';
      if (/\.webp$/.test(pathname)) return 'image/webp';
      if (/\.avif$/.test(pathname)) return 'image/avif';
      if (/\.jpe?g$/.test(pathname)) return 'image/jpeg';
      return undefined;
    })()
  );
</script>

<svelte:head>
  <title>{seo.title}</title>
  <meta name="description" content={seo.description} />
  <link rel="canonical" href={seo.canonical} />
  {#each seo.alternates as alternate (alternate.locale)}<link
      rel="alternate"
      hreflang={alternate.locale}
      href={alternate.url}
    />{/each}
  {#if seo.xDefault}<link
      rel="alternate"
      hreflang="x-default"
      href={seo.xDefault}
    />{/if}
  {#if seo.noindex}<meta name="robots" content="noindex, nofollow" />{/if}
  <meta property="og:type" content={page.seo.openGraph?.type ?? 'website'} />
  {#if page.seo.openGraph?.publishedTime}<meta
      property="article:published_time"
      content={page.seo.openGraph.publishedTime}
    />{/if}
  {#if page.seo.openGraph?.modifiedTime}<meta
      property="article:modified_time"
      content={page.seo.openGraph.modifiedTime}
    />{/if}
  {#if page.seo.openGraph?.author}<meta
      property="article:author"
      content={page.seo.openGraph.author}
    />{/if}
  <meta
    property="og:locale"
    content={localeDefinition?.ogLocale ?? page.locale.replace('-', '_')}
  />
  {#each openGraphAlternates as alternate (alternate.locale)}<meta
      property="og:locale:alternate"
      content={locales.find((item) => item.code === alternate.locale)
        ?.ogLocale ?? alternate.locale.replace('-', '_')}
    />{/each}
  <meta property="og:url" content={seo.canonical} />
  <meta property="og:title" content={seo.socialTitle} />
  <meta property="og:description" content={seo.socialDescription} />
  <meta property="og:image" content={seo.socialImage} />
  {#if socialImageType}<meta
      property="og:image:type"
      content={socialImageType}
    />{/if}
  <meta property="og:image:alt" content={seo.socialImageAlt} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={seo.socialTitle} />
  <meta name="twitter:description" content={seo.socialDescription} />
  <meta name="twitter:image" content={seo.socialImage} />
  <meta name="twitter:image:alt" content={seo.socialImageAlt} />
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- serializeJsonLd escapes HTML delimiters in structured data. -->
  {@html `<script type="application/ld+json">${jsonLdText}</${'script'}>`}
</svelte:head>
