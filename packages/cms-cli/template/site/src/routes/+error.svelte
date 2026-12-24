<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import SiteNotice from '#lib/site/components/SiteNotice.svelte';
</script>

<svelte:head>
  <title>{page.status} | __SITE_NAME__</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<SiteNotice>
  <h1>{page.error?.message ?? 'Something went wrong.'}</h1>
  <p>Error {page.status}. <a href={resolve('/')}>Go to the home page</a></p>
</SiteNotice>

<style>
  h1,
  p {
    margin: 0;
  }
</style>
