<script lang="ts">
  import EditShell from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import SitePublicPage from './SitePublicPage.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import SiteFooter from './SiteFooter.svelte';
  const {
    data,
    brand,
    currentPath
  }: { data: Record<string, any>; brand: any; currentPath: string } = $props();
</script>

<!-- The page is edited in its public layout. The header and footer frame the
     side-by-side translation view, which has its own layout. -->
{#snippet header()}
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
{/snippet}
{#snippet footer()}
  <SiteFooter
    locale={data.locale}
    messages={data.messages}
    navigation={data.navigation}
    settings={data.settings}
  />
{/snippet}
<EditShell data={data as any} {header} {footer}>
  <SitePublicPage {data} {brand} {currentPath} />
</EditShell>
