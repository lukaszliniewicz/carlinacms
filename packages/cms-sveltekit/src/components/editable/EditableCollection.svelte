<script lang="ts" generics="T extends { id: string }">
  import type { Snippet } from 'svelte';
  import { editableAddress, editableEditor, editableScope } from './context';

  /**
   * A list the site lays out itself. The item snippet receives the item, its
   * index and, in edit mode, a `controls` snippet to place inside the item's
   * own element; primitives inside an item address that item's fields.
   */
  const {
    field,
    surface,
    items = [],
    item,
    empty
  }: {
    /** A collection surface field path. */
    field: string;
    surface?: string;
    /**
     * The public items. In edit mode the draft decides which show and in
     * what order; an item added while editing arrives with its stored
     * values, so the snippet should not depend on a shape the site derived.
     */
    items?: readonly T[];
    item: Snippet<[T, number, Snippet | undefined]>;
    /** Rendered publicly when the list is empty. */
    empty?: Snippet;
  } = $props();

  const editor = editableEditor();
  const scope = editableScope();
  const address = $derived(
    editor ? editableAddress(field, surface, scope) : undefined
  );
</script>

{#if editor && address}<editor.controls.collection
    {address}
    {items}
    {item}
  />{:else}{#each items as entry, index (entry.id)}{@render item(
      entry,
      index,
      undefined
    )}{:else}{@render empty?.()}{/each}{/if}
