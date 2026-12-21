<script lang="ts">
  import FrontendEditorLauncher from '@carlinacms/sveltekit/components/FrontendEditorLauncher.svelte';
  import SeoHead from '@carlinacms/sveltekit/components/SeoHead.svelte';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';
  import { setDataBlockRendering } from '@carlinacms/sveltekit/content/data-block-rendering';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { northstarCallToActionBlock } from '../blocks';
  import { northstarSiteDefinition } from '../definition';
  import CallToActionBlock from './CallToActionBlock.svelte';

  const { data }: { data: Record<string, any> } = $props();

  // Data blocks in the body render with these components, publicly and as
  // previews in the editor.
  setDataBlockRendering({
    blocks: [northstarCallToActionBlock],
    components: { 'northstar.call-to-action': CallToActionBlock },
    media: () => data.page?.blockMedia,
    references: () => data.page?.references
  });

  // The public view and the edit view are loaded separately, so anonymous
  // visitors never download the editor.
  const View = $derived(data.View);
  const currentPath = $derived(localizedPath(data.page));
  const publicLogo = $derived(
    data.presentation?.brand?.resolved?.media?.['public-logo']
  );
  const brand = $derived({
    name:
      data.presentation?.brand?.resolved?.organization?.name ??
      northstarSiteDefinition.name,
    logo: {
      path: publicLogo?.path ?? northstarSiteDefinition.organization.logo.path,
      width:
        publicLogo?.width ?? northstarSiteDefinition.organization.logo.width,
      height:
        publicLogo?.height ?? northstarSiteDefinition.organization.logo.height,
      alt: publicLogo?.alt ?? '',
      decorative: publicLogo?.decorative ?? true
    }
  });
</script>

<ThemeHead
  cssText={data.editMode
    ? data.presentation?.editorTheme?.cssText
    : data.presentation?.theme?.resolved?.cssText}
  storageKey={data.presentation?.theme?.preference?.storageKey}
/>
<SeoHead
  page={data.page}
  alternates={data.variants}
  settings={data.settings}
  site={northstarSiteDefinition}
  organization={{ name: northstarSiteDefinition.organization.name }}
  locales={data.locales}
  primaryLocale={data.primaryLocale}
  brand={data.presentation?.brand?.resolved}
  siteSeo={data.presentation?.seo?.payload}
  siteUrl={data.siteUrl}
/>

<View {data} {brand} {currentPath} />

<FrontendEditorLauncher
  user={data.user}
  {currentPath}
  editMode={data.editMode}
/>
