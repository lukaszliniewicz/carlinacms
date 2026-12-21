<script lang="ts">
  import SitePage from '#lib/site/components/SitePage.svelte';

  const { data } = $props();
</script>

<SitePage {data} />
