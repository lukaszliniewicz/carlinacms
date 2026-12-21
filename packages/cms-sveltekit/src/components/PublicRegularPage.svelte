<script lang="ts">
  import { splitAtManagedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';
  import type {
    CoreSiteSettings,
    LocaleCode,
    NavItem,
    PageContent,
    SiteLocale
  } from '@carlinacms/core/content-types';
  import {
    contentRendererLabels,
    fallbackLocaleMessages,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import ContentRenderer from './ContentRenderer.svelte';
  import ResponsiveImage from './ResponsiveImage.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';

  const {
    page,
    alternates = [],
    locales = [],
    locale,
    messages = fallbackLocaleMessages(locale),
    navigation,
    settings: _settings,
    user,
    brand,
    leadingContent,
    managedBlock,
    children,
    footer
  }: {
    page: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    locale: LocaleCode;
    messages?: LocaleMessages;
    navigation: NavItem[];
    settings: CoreSiteSettings;
    user?: unknown;
    brand?: {
      name: string;
      logo?: { path: string; width: number; height: number };
    };
    leadingContent?: import('svelte').Snippet;
    managedBlock?: { kind: string; label: string };
    children?: import('svelte').Snippet;
    footer?: import('svelte').Snippet;
  } = $props();

  const currentPath = $derived(localizedPath(page));
  const rendererLabels = $derived(contentRendererLabels(messages));
  const heroVariant = $derived(
    page.heroVariant === 'overlay' ? 'overlay' : 'split'
  );
  const managedContent = $derived(
    managedBlock ? splitAtManagedBlock(page.bodyHtml, managedBlock.kind) : null
  );
</script>

<SiteHeader
  {locale}
  {navigation}
  {alternates}
  {locales}
  {messages}
  {currentPath}
  {user}
  {brand}
/>
<main id="main-content" class="regular-main">
  <section
    class={[
      'page-hero',
      {
        'page-hero-overlay': heroVariant === 'overlay',
        'page-hero-split': heroVariant !== 'overlay'
      }
    ]}
  >
    <div class="page-hero-copy">
      {#if page.eyebrow}<p class="eyebrow">{page.eyebrow}</p>{/if}
      <h1>{page.h1}</h1>
      <p>{page.introduction}</p>
    </div>
    {#if page.hero}
      <figure>
        <ResponsiveImage
          src={page.hero}
          source={page.heroMedia}
          alt={page.heroDecorative ? '' : (page.heroAlt ?? '')}
          width={1600}
          height={1000}
          sizes={heroVariant === 'overlay'
            ? '100vw'
            : '(min-width: 960px) 48vw, 100vw'}
          loading="eager"
          focalX={page.heroFocalX ?? 50}
          focalY={page.heroFocalY ?? 50}
        />
      </figure>
    {/if}
  </section>
  <article class="page-content">
    {#if leadingContent}{@render leadingContent()}{/if}
    <div class="inline-body-region">
      {#if managedContent}
        {#if managedContent.before.trim()}<ContentRenderer
            html={managedContent.before}
            {...rendererLabels}
          />{/if}
        {#if children}{@render children()}{:else}<span class="visually-hidden">
            {managedBlock?.label}
          </span>{/if}
        {#if managedContent.after.trim()}<ContentRenderer
            html={managedContent.after}
            {...rendererLabels}
          />{/if}
      {:else}
        <ContentRenderer html={page.bodyHtml} {...rendererLabels} />
      {/if}
    </div>
    {#if !managedContent && children}{@render children()}{/if}
  </article>
</main>
{@render footer?.()}
