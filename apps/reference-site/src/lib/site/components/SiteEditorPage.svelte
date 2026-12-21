<script lang="ts">
  import EditShell from '@carlinacms/sveltekit/components/editable/EditShell.svelte';
  import SiteFooter from './SiteFooter.svelte';
  import SiteHeader from './SiteHeader.svelte';
  import SitePublicPage from './SitePublicPage.svelte';

  const {
    data,
    brand,
    currentPath
  }: { data: Record<string, any>; brand: any; currentPath: string } = $props();

  const featureGrid = $derived(data.modules?.northstar?.featureGrid);
</script>

<!-- The page is edited in its public layout. The header and footer frame the
     side-by-side translation view, which has its own layout. -->
{#snippet header()}
  <SiteHeader
    locale={data.locale}
    messages={data.messages}
    navigation={data.navigation}
    variants={data.variants}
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
<EditShell
  data={data as any}
  {header}
  {footer}
  managedBlock={featureGrid?.legacyMarker ? featureGrid : undefined}
>
  <SitePublicPage {data} {brand} {currentPath} />
</EditShell>
