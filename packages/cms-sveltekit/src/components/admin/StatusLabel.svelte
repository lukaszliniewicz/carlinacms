<script lang="ts">
  import type { Snippet } from 'svelte';

  /** A status in words, with a shape that does not depend on colour. */
  const {
    kind = 'plain',
    children
  }: {
    kind?: 'published' | 'changed' | 'draft' | 'attention' | 'plain';
    children: Snippet;
  } = $props();
</script>

<span class={['status-label', `status-${kind}`]}>
  {#if kind !== 'plain'}
    <svg viewBox="0 0 14 14" aria-hidden="true">
      {#if kind === 'attention'}
        <path d="M7 1.5 13 12.5H1Z" />
      {:else}
        <circle cx="7" cy="7" r="5" />
        {#if kind === 'published'}
          <circle cx="7" cy="7" r="5" class="fill" />
        {:else if kind === 'changed'}
          <path d="M7 2a5 5 0 0 1 0 10Z" class="fill" />
        {/if}
      {/if}
    </svg>
  {/if}
  <span>{@render children()}</span>
</span>

<style>
  .status-label {
    display: inline-flex;
    align-items: baseline;
    gap: 0.5rem;
    color: var(--cms-admin-ink);
  }
  svg {
    width: 0.8125rem;
    height: 0.8125rem;
    flex: none;
    align-self: center;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .fill {
    fill: currentColor;
  }
  .status-attention svg {
    color: var(--cms-admin-warning);
  }
</style>
