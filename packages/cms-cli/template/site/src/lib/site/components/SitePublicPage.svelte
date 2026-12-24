<script lang="ts">
  import EditableRichText from '@carlinacms/sveltekit/components/editable/EditableRichText.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import SiteFooter from './SiteFooter.svelte';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  const {
    data,
    brand,
    currentPath
  }: { data: Record<string, any>; brand: any; currentPath: string } = $props();
</script>

<SiteHeader
  locale={data.locale}
  messages={data.messages}
  navigation={data.navigation}
  variants={data.variants}
  locales={data.locales}
  homeLocales={data.homeLocales}
  {currentPath}
  {brand}
  themeStorageKey={data.presentation?.theme?.preference?.storageKey}
/>

<main id="main-content" class="page-main">
  <!-- With a picture, the heading stands on it. -->
  <section class={['hero', { 'hero-pictured': data.page.heroMedia }]}>
    {#if data.page.heroMedia}
      <ResponsiveImage
        src={data.page.hero ?? data.page.heroMedia.original.src}
        source={data.page.heroMedia}
        alt={data.page.heroDecorative ? '' : (data.page.heroAlt ?? '')}
        sizes="100vw"
        loading="eager"
        fetchpriority="high"
        focalX={data.page.heroFocalX ?? 50}
        focalY={data.page.heroFocalY ?? 50}
      />
    {/if}
    <div class="hero-copy">
      <h1><EditableText field="heading" value={data.page.h1} /></h1>
      <p class="introduction">
        <EditableText field="introduction" value={data.page.introduction} />
      </p>
    </div>
  </section>

  <article class="body-copy">
    <EditableRichText field="body" value={data.page.bodyHtml} />
  </article>
</main>

<SiteFooter
  locale={data.locale}
  messages={data.messages}
  navigation={data.navigation}
  settings={data.settings}
  editorLink={!data.staticTier}
/>
