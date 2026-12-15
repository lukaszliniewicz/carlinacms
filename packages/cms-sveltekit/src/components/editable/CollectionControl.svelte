<script lang="ts">
  import { onMount, tick, type Snippet } from 'svelte';
  import type { EditableAddress } from './context';
  import {
    collectionAddKey,
    insideFieldPanel,
    useEditDraft
  } from './edit-draft.svelte';
  import CollectionAdd from './CollectionAdd.svelte';
  import CollectionItem from './CollectionItem.svelte';

  const {
    address,
    items = [],
    item
  }: {
    address: EditableAddress;
    items?: readonly { id: string }[];
    item: Snippet<[any, number, Snippet | undefined]>;
  } = $props();

  const draft = useEditDraft();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'collection' ? resolved : undefined;
  });
  // The draft decides which items show and in what order. An item the page
  // already had keeps the value the site derived for it, since the site may
  // have reshaped it (an image's sources, say); primitives inside read the
  // draft. Only an item added while editing gets its stored values.
  const entries = $derived.by(() => {
    if (!field) return items;
    const loaded = new Map(items.map((entry) => [entry.id, entry]));
    return draft.items(field).map((entry) => loaded.get(entry.id) ?? entry);
  });

  const listed = !insideFieldPanel();
  $effect(() => {
    if (!field || !listed) return;
    return draft.place(field.key);
  });

  // The add control follows the last item unless the site placed it with
  // EditableCollectionAdd, which is known once the page has mounted.
  let mounted = $state(false);
  onMount(async () => {
    await tick();
    mounted = true;
  });
</script>

{#if field}
  {#each entries as entry, index (entry.id)}
    <CollectionItem
      surface={field.surface}
      collection={field.definition}
      {entry}
      {index}
      {item}
    />
  {/each}
  {#if mounted && !draft.placed(collectionAddKey(field.key))}
    <CollectionAdd {field} />
  {/if}
{:else}
  {#each items as entry, index (entry.id)}{@render item(
      entry,
      index,
      undefined
    )}{/each}
{/if}
