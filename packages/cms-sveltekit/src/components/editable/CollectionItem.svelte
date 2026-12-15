<script lang="ts">
  import type { Snippet } from 'svelte';
  import type {
    EditableCollectionFieldDefinition,
    EditableSurfaceDefinition
  } from '@carlinacms/core/editable-surfaces';
  import StructuredCollectionControls from '../admin/StructuredCollectionControls.svelte';
  import { editableFieldRoleWritable } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import { useInterfaceFormat } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { provideEditableScope } from './context';
  import { useEditDraft } from './edit-draft.svelte';

  /** One collection item in edit mode: its scope and its own controls. */
  const {
    surface,
    collection,
    entry,
    index,
    item
  }: {
    surface: EditableSurfaceDefinition;
    collection: EditableCollectionFieldDefinition;
    entry: { id: string };
    index: number;
    item: Snippet<[any, number, Snippet | undefined]>;
  } = $props();

  const draft = useEditDraft();
  const format = useInterfaceFormat();
  const writable = $derived(editableFieldRoleWritable(collection, draft.role));
  const movable = $derived(writable && collection.capabilities.order);
  const removable = $derived(writable && collection.capabilities.count);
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
  <span class="cms-edit-item-controls" lang={format.language}
    ><StructuredCollectionControls
      {surface}
      {collection}
      value={draft.structured}
      role={draft.role}
      itemId={entry.id}
      onchange={(next, change) => draft.changeCollection(next, change)}
    /></span
  >
{/snippet}

<!-- A fixed list, whose items cannot move or go, gets no controls. -->
{@render item(entry, index, movable || removable ? controls : undefined)}
