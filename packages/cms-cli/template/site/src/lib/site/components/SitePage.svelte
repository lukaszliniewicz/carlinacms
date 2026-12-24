<script lang="ts">
  import FrontendEditorLauncher from '@carlinacms/sveltekit/components/FrontendEditorLauncher.svelte';
  import SeoHead from '@carlinacms/sveltekit/components/SeoHead.svelte';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { headerBrand } from '../brand';
  import { siteDefinition } from '../definition';

  const { data }: { data: Record<string, any> } = $props();

  const View = $derived(data.View);
  const currentPath = $derived(localizedPath(data.page));
  const brand = $derived(headerBrand(data.presentation));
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
  site={siteDefinition}
  organization={{ name: siteDefinition.organization.name }}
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
