<script lang="ts">
  import type { EditableAddress } from './context';
  import { collectionAddKey, useEditDraft } from './edit-draft.svelte';
  import CollectionAdd from './CollectionAdd.svelte';

  const { address }: { address: EditableAddress } = $props();

  const draft = useEditDraft();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'collection' ? resolved : undefined;
  });

  // The collection leaves its own add control out while this one is shown.
  $effect(() => {
    if (!field) return;
    return draft.place(collectionAddKey(field.key));
  });
</script>

{#if field}<CollectionAdd {field} />{/if}
