<!--
  Edit-only, so its styles travel with its script: a site that loads its edit
  view on demand would otherwise link this stylesheet on every public page,
  because SvelteKit links the CSS of a page's dynamic imports eagerly.
-->
<svelte:options css="injected" />

<script lang="ts">
  import { tick } from 'svelte';
  import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Plus,
    Trash2
  } from '@lucide/svelte';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { collectionControlsText } from './collection-controls.text';
  import type { CollectionLayout } from '../editable/collection-layout';
  import type {
    EditableCollectionFieldDefinition,
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import {
    addStructuredCollectionItem,
    editableFieldRoleWritable,
    moveStructuredCollectionItem,
    removeStructuredCollectionItem,
    structuredCollectionItems,
    type StructuredEditorRole
  } from '@carlinacms/sveltekit/editor/structured-surfaces';

  const {
    surface,
    collection,
    value,
    role = 'editor',
    itemId,
    label,
    layout = 'column',
    onchange
  }: {
    surface: EditableSurfaceDefinition;
    collection: EditableCollectionFieldDefinition;
    value?: StructuredContentPayload;
    role?: StructuredEditorRole;
    itemId?: string;
    label?: string;
    /**
     * How the items sit on the page, so the move arrows point the way an item
     * moves: a column moves up and down, a row left and right, and a row the
     * layout reverses (right to left, say) moves the other way.
     */
    layout?: CollectionLayout;
    /** `removed` names the item a removal took away. */
    onchange: (
      value: StructuredContentPayload,
      change?: { removed?: string }
    ) => void;
  } = $props();

  const items = $derived(
    structuredCollectionItems(value, surface.id, collection.path)
  );
  const index = $derived(
    itemId ? items.findIndex((item) => item.id === itemId) : -1
  );
  let up = $state<HTMLButtonElement>();
  let down = $state<HTMLButtonElement>();
  const t = useInterfaceText(collectionControlsText);
  const directions = $derived(
    layout === 'row'
      ? ({ earlier: 'moveLeft', later: 'moveRight' } as const)
      : layout === 'row-reverse'
        ? ({ earlier: 'moveRight', later: 'moveLeft' } as const)
        : ({ earlier: 'moveUp', later: 'moveDown' } as const)
  );
  const arrows = {
    moveUp: ArrowUp,
    moveDown: ArrowDown,
    moveLeft: ArrowLeft,
    moveRight: ArrowRight
  };
  const Earlier = $derived(arrows[directions.earlier]);
  const Later = $derived(arrows[directions.later]);
  const item = $derived({ item: collection.itemLabel });

  async function move(id: string, direction: -1 | 1) {
    onchange(
      moveStructuredCollectionItem(value, surface, collection, id, direction)
    );
    // A keyed list moves this item's markup, and moving it drops focus.
    await tick();
    const [same, other] = direction < 0 ? [up, down] : [down, up];
    (same && !same.disabled ? same : other)?.focus();
  }
  const writable = $derived(editableFieldRoleWritable(collection, role));
</script>

{#if writable}
  <div
    class="structured-collection-controls"
    data-editable-collection={collection.path}
  >
    {#if itemId}
      {#if collection.capabilities.order}
        <button
          bind:this={up}
          type="button"
          disabled={index <= 0}
          aria-label={t(directions.earlier, item)}
          onclick={() => move(itemId, -1)}
        >
          <Earlier aria-hidden="true" />
        </button>
        <button
          bind:this={down}
          type="button"
          disabled={index < 0 || index >= items.length - 1}
          aria-label={t(directions.later, item)}
          onclick={() => move(itemId, 1)}
        >
          <Later aria-hidden="true" />
        </button>
      {/if}
      {#if collection.capabilities.count}
        <button
          class="danger"
          type="button"
          disabled={collection.minItems !== undefined &&
            items.length <= collection.minItems}
          aria-label={t('remove', item)}
          onclick={() =>
            onchange(
              removeStructuredCollectionItem(
                value,
                surface,
                collection,
                itemId
              ),
              { removed: collection.itemLabel }
            )}
        >
          <Trash2 aria-hidden="true" />
        </button>
      {/if}
    {:else if collection.capabilities.count}
      <button
        class="structured-add-control"
        type="button"
        disabled={collection.maxItems !== undefined &&
          items.length >= collection.maxItems}
        onclick={() =>
          onchange(addStructuredCollectionItem(value, surface, collection))}
      >
        <Plus aria-hidden="true" />
        {label ?? t('add', item)}
      </button>
    {/if}
  </div>
{/if}

<style>
  .structured-collection-controls {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  button {
    align-items: center;
    background: color-mix(in srgb, Canvas 92%, currentColor);
    border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
    border-radius: var(--cms-admin-radius-small);
    color: inherit;
    display: inline-flex;
    font: inherit;
    font-size: 0.8125rem;
    gap: 0.35rem;
    justify-content: center;
    min-height: 2rem;
    min-width: 2rem;
    padding: 0.35rem 0.55rem;
  }
  button :global(svg) {
    height: 0.9rem;
    width: 0.9rem;
  }
  button:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
  button.danger {
    color: #a32626;
  }
</style>
