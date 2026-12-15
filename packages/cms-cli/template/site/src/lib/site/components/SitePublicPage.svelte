<script lang="ts">
  import EditableRichText from '@carlinacms/sveltekit/components/editable/EditableRichText.svelte';
  import EditableText from '@carlinacms/sveltekit/components/editable/EditableText.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import SiteFooter from './SiteFooter.svelte';
  const {
    data,
    brand,
    currentPath
  }: { data: Record<string, any>; brand: any; currentPath: string } = $props();
</script>

<SiteHeader
  locale={data.locale}
  navigation={data.navigation}
  variants={data.variants}
  {currentPath}
  {brand}
  themeStorageKey={data.presentation?.theme?.preference?.storageKey}
/>

<main id="main-content" class="page-main">
  <section class="hero">
    <p class="eyebrow">
      {data.locale === 'pl'
        ? 'Witryna należąca do implementacji'
        : 'Implementation-owned website'}
    </p>
    <h1><EditableText field="heading" value={data.page.h1} /></h1>
    <p class="introduction">
      <EditableText field="introduction" value={data.page.introduction} />
    </p>
  </section>

  <article class="body-copy">
    <EditableRichText field="body" value={data.page.bodyHtml} />
  </article>
</main>

<SiteFooter locale={data.locale} settings={data.settings} />
