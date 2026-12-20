<!--
  Edit-only, so its styles travel with its script: a site that loads its edit
  view on demand would otherwise link this stylesheet on every public page,
  because SvelteKit links the CSS of a page's dynamic imports eagerly.
-->
<svelte:options css="injected" />

<script lang="ts">
  import { TriangleAlert } from '@lucide/svelte';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { draftConflictText } from './draft-conflict.text';

  const t = useInterfaceText(draftConflictText);
  const format = useInterfaceFormat();

  const {
    canOverwrite,
    unpublish = false,
    busy = false,
    onload,
    onoverwrite
  }: {
    /** False when the server did not say which version is current. */
    canOverwrite: boolean;
    /** The refused request was an unpublish, which changed nothing. */
    unpublish?: boolean;
    busy?: boolean;
    onload: () => void;
    onoverwrite: () => void;
  } = $props();
</script>

<section
  class="draft-conflict"
  lang={format.language}
  role="alert"
  aria-labelledby="draft-conflict-heading"
>
  <TriangleAlert aria-hidden="true" />
  <div class="draft-conflict-text">
    <h2 id="draft-conflict-heading">
      {t('heading')}
    </h2>
    {#if unpublish}
      <p>
        {t('stillPublished')}
      </p>
    {:else}
      <p>
        {t('changesKept')}
      </p>
    {/if}
  </div>
  <div class="draft-conflict-actions">
    <button
      type="button"
      class="draft-conflict-load"
      disabled={busy}
      onclick={onload}
    >
      {t('loadNewer')}
    </button>
    {#if canOverwrite}
      <button
        type="button"
        class="draft-conflict-overwrite"
        disabled={busy}
        onclick={onoverwrite}
      >
        {t('overwriteMine')}
      </button>
    {/if}
  </div>
</section>

<style>
  .draft-conflict {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.5rem 0.75rem;
    margin: 1rem 0;
    padding: 1rem;
    border-left: 5px solid var(--cms-admin-danger);
    border-radius: var(--cms-admin-radius);
    background: var(--cms-admin-danger-surface);
    color: var(--cms-admin-ink);
  }

  .draft-conflict > :global(svg) {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
    color: var(--cms-admin-danger);
  }

  .draft-conflict-text h2 {
    margin: 0;
    font-size: 1rem;
  }

  .draft-conflict-text p {
    margin: 0.25rem 0 0;
  }

  .draft-conflict-actions {
    display: flex;
    flex-wrap: wrap;
    grid-column: 2;
    gap: 0.5rem;
  }

  .draft-conflict-actions button {
    min-height: 2.5rem;
    padding: 0.5rem 0.9rem;
    border: var(--cms-admin-border-width) solid var(--cms-admin-primary);
    border-radius: var(--cms-admin-radius-small);
    font: inherit;
    font-weight: 650;
    cursor: pointer;
  }

  .draft-conflict-load {
    background: var(--cms-admin-panel);
    color: var(--cms-admin-primary);
  }

  .draft-conflict-overwrite {
    background: var(--cms-admin-primary);
    color: var(--cms-admin-primary-contrast);
  }

  .draft-conflict-actions button:focus-visible {
    outline: 3px solid var(--cms-admin-focus);
    outline-offset: 2px;
  }

  .draft-conflict-actions button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  @media (max-width: 30rem) {
    .draft-conflict-actions {
      grid-column: 1 / -1;
    }
  }
</style>
