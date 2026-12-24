<script lang="ts">
  /** The messages a refused save left for one field, shown beside it. */
  const { id, issues }: { id: string; issues: readonly string[] } = $props();
</script>

{#if issues.length}<span class="cms-edit-issues" data-cms-ui {id} role="alert">
    {#each issues as issue, index (index)}<span>{issue}</span>{/each}
  </span>{/if}
