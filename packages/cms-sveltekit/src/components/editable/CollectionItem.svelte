<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import type {
    EditableCollectionFieldDefinition,
    EditableSurfaceDefinition
  } from '@carlinacms/core/editable-surfaces';
  import StructuredCollectionControls from '../admin/StructuredCollectionControls.svelte';
  import { editableFieldRoleWritable } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import { useInterfaceFormat } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { CollectionLayout } from './collection-layout';
  import { provideEditableScope } from './context';
  import { useEditDraft } from './edit-draft.svelte';

  /** One collection item in edit mode: its scope and its own controls. */
  const {
    surface,
    collection,
    entry,
    index,
    item,
    layout = 'column',
    onanchor
  }: {
    surface: EditableSurfaceDefinition;
    collection: EditableCollectionFieldDefinition;
    entry: { id: string };
    index: number;
    item: Snippet<[any, number, Snippet | undefined]>;
    /** How the list's items sit on the page, as the list measured it. */
    layout?: CollectionLayout;
    /** Tells the list where this item's controls landed, to measure. */
    onanchor?: (id: string, element: HTMLElement | undefined) => void;
  } = $props();

  const draft = useEditDraft();
  const format = useInterfaceFormat();
  const writable = $derived(editableFieldRoleWritable(collection, draft.role));
  const movable = $derived(writable && collection.capabilities.order);
  const removable = $derived(writable && collection.capabilities.count);
  let anchor = $state<HTMLElement>();
  $effect(() => {
    const id = entry.id;
    const element = anchor;
    // Only this item's id and element decide when to report; whatever the
    // list reads or writes while recording it stays out of this effect.
    untrack(() => onanchor?.(id, element));
    return () => onanchor?.(id, undefined);
  });
  provideEditableScope({
    get surface() {
      return surface.id;
    },
    get item() {
      return { collection: collection.path, id: entry.id };
    }
  });
</script>

{#snippet controls()}
  <span
    class="cms-edit-item-controls"
    data-cms-ui
    lang={format.language}
    bind:this={anchor}
  >
    <StructuredCollectionControls
      {surface}
      {collection}
      {layout}
      value={draft.structured}
      role={draft.role}
      itemId={entry.id}
      onchange={(next, change) => draft.changeCollection(next, change)}
    />
  </span>
{/snippet}

<!-- A fixed list, whose items cannot move or go, gets no controls. -->
{@render item(entry, index, movable || removable ? controls : undefined)}
