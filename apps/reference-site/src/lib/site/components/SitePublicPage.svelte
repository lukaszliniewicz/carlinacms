<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import ContentRenderer from '@carlinacms/sveltekit/components/ContentRenderer.svelte';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import EditableLink from '@carlinacms/sveltekit/components/editable/EditableLink.svelte';
  import EditableMedia from '@carlinacms/sveltekit/components/editable/EditableMedia.svelte';
  import EditableRichText from '@carlinacms/sveltekit/components/editable/EditableRichText.svelte';
  import EditableSurface from '@carlinacms/sveltekit/components/editable/EditableSurface.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import { splitAtManagedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';
  import { northstarPageIntroSurfaceId, readPageIntro } from '../page-intro';
  import FeatureGrid from './FeatureGrid.svelte';
  import HomeCollections from './HomeCollections.svelte';
  import SiteFooter from './SiteFooter.svelte';
  import SiteHeader from './SiteHeader.svelte';

  /**
   * The page as visitors see it. The edit view renders this same component
   * inside the engine's edit shell, which makes its fields editable in place.
   */
  const {
    data,
    brand,
    currentPath
  }: { data: Record<string, any>; brand: any; currentPath: string } = $props();

  const featureGrid = $derived(data.modules?.northstar?.featureGrid);
  // A legacy feature-grid marker splits the body publicly; in edit mode the
  // body stays whole so the editor keeps the marker in place.
  const managedContent = $derived(
    featureGrid?.legacyMarker && !data.editMode
      ? splitAtManagedBlock(data.page.bodyHtml, featureGrid.kind)
      : null
  );
  const intro = $derived(readPageIntro(data.page.structuredContent));
  const hero = $derived(
    data.page.hero
      ? {
          src: data.page.hero as string,
          source: data.page.heroMedia,
          alt: data.page.heroDecorative ? '' : (data.page.heroAlt ?? ''),
          decorative: Boolean(data.page.heroDecorative),
          focalX: data.page.heroFocalX ?? 50,
          focalY: data.page.heroFocalY ?? 50,
          variant:
            data.page.heroVariant === 'overlay'
              ? ('overlay' as const)
              : ('split' as const)
        }
      : undefined
  );
  const linkHref = (href: string) =>
    href.startsWith('/') && !href.startsWith('//') ? cmsPath(href) : href;
</script>

<SiteHeader
  locale={data.locale}
  messages={data.messages}
  navigation={data.navigation}
  variants={data.variants}
  {currentPath}
  {brand}
  themeStorageKey={data.presentation?.theme?.preference?.storageKey}
/>

<main id="main-content" class="page-main">
  <section class="hero">
    <div class="hero-copy">
      <EditableSurface id={northstarPageIntroSurfaceId}>
        {#if intro.eyebrow || data.editMode}
          <p class="eyebrow">
            <EditableText field="eyebrow" value={intro.eyebrow} />
          </p>
        {/if}
      </EditableSurface>
      <h1><EditableText field="heading" value={data.page.h1} /></h1>
      <p>
        <EditableText field="introduction" value={data.page.introduction} />
      </p>
      <EditableLink
        surface={northstarPageIntroSurfaceId}
        field="call-to-action"
        value={intro.callToAction}
      >
        {#snippet children(link, controls)}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- Editors may link outside the site; paths within it are resolved. -->
          <a class="hero-cta" href={linkHref(link.href)}>
            {link.label ?? link.href}<span aria-hidden="true">→</span>
          </a>{@render controls?.()}
        {/snippet}
      </EditableLink>
    </div>
    <EditableMedia field="hero" value={hero}>
      {#snippet children(media, controls)}
        <figure
          class={[
            'hero-media',
            { 'hero-media-overlay': media.variant === 'overlay' }
          ]}
        >
          <ResponsiveImage
            src={media.src ?? ''}
            source={media.source as any}
            alt={media.alt ?? ''}
            width={1600}
            height={1000}
            sizes={media.variant === 'overlay'
              ? '100vw'
              : '(min-width: 960px) 40vw, 100vw'}
            loading="eager"
            focalX={media.focalX}
            focalY={media.focalY}
          />
          {@render controls?.()}
        </figure>
      {/snippet}
    </EditableMedia>
  </section>

  <article class="body-copy">
    {#if managedContent}
      {#if managedContent.before.trim()}
        <ContentRenderer html={managedContent.before} />
      {/if}
      <FeatureGrid items={featureGrid.items} label={featureGrid.label} />
      {#if managedContent.after.trim()}
        <ContentRenderer html={managedContent.after} />
      {/if}
    {:else}
      <EditableRichText field="body" value={data.page.bodyHtml} />
      {#if featureGrid}
        <FeatureGrid items={featureGrid.items} label={featureGrid.label} />
      {/if}
    {/if}
  </article>
  {#if data.collections}
    <HomeCollections locale={data.locale} collections={data.collections} />
  {/if}
</main>

<SiteFooter
  locale={data.locale}
  messages={data.messages}
  navigation={data.navigation}
  settings={data.settings}
/>
