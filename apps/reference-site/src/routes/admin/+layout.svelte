<script lang="ts">
  import '@carlinacms/sveltekit/components/admin/admin-profile.css';
  import '@carlinacms/sveltekit/components/admin/editor-profile.css';
  import AdminShell from '@carlinacms/sveltekit/components/admin/AdminShell.svelte';
  import ThemeHead from '@carlinacms/sveltekit/components/ThemeHead.svelte';

  const { data, children } = $props();
</script>

<ThemeHead
  cssText={data.adminTheme?.cssText}
  storageKey={data.adminTheme?.storageKey}
/>

{#if data.authenticationPage}
  {@render children()}
{:else}
  <AdminShell
    user={data.user}
    isAdmin={data.isAdmin ?? false}
    canPublish={data.canPublish ?? data.isAdmin ?? false}
    navigation={data.navigation}
    moduleNavigation={data.moduleNavigation ?? []}
    brand={data.adminBrand}
    themeStorageKey={data.adminTheme?.storageKey}
  >
    {@render children()}
  </AdminShell>
{/if}
