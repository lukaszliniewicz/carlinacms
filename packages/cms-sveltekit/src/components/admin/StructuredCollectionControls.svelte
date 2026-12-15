<script lang="ts">
  import { tick } from 'svelte';
  import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/svelte';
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
    onchange
  }: {
    surface: EditableSurfaceDefinition;
    collection: EditableCollectionFieldDefinition;
    value?: StructuredContentPayload;
    role?: StructuredEditorRole;
    itemId?: string;
    label?: string;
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
          aria-label={`Move ${collection.itemLabel} up`}
          onclick={() => move(itemId, -1)}
        >
          <ArrowUp aria-hidden="true" />
        </button>
        <button
          bind:this={down}
          type="button"
          disabled={index < 0 || index >= items.length - 1}
          aria-label={`Move ${collection.itemLabel} down`}
          onclick={() => move(itemId, 1)}
        >
          <ArrowDown aria-hidden="true" />
        </button>
      {/if}
      {#if collection.capabilities.count}
        <button
          class="danger"
          type="button"
          disabled={collection.minItems !== undefined &&
            items.length <= collection.minItems}
          aria-label={`Remove ${collection.itemLabel}`}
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
        {label ?? `Add ${collection.itemLabel}`}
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
    border-radius: 0.45rem;
    color: inherit;
    display: inline-flex;
    font: inherit;
    font-size: 0.75rem;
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
