<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import { onMount, tick, type Snippet } from 'svelte';
  import type { EditableAddress } from './context';
  import {
    collectionAddKey,
    insideFieldPanel,
    useEditDraft
  } from './edit-draft.svelte';
  import CollectionAdd from './CollectionAdd.svelte';
  import CollectionItem from './CollectionItem.svelte';
  import { collectionLayout, type CollectionLayout } from './collection-layout';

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

  // Where the site lays the items out decides which way the move arrows
  // point. The first two items' controls tell: side by side is a row (in
  // either direction), anything else a column. A resize can turn a grid into
  // a column, so the list measures again then and whenever the order changes.
  const anchors = new SvelteMap<string, HTMLElement>();
  let layout = $state<CollectionLayout>('column');
  let frame = 0;
  function measure() {
    const [first, second] = entries
      .map((entry) => anchors.get(entry.id)?.getBoundingClientRect())
      .filter((box): box is DOMRect => Boolean(box));
    layout = collectionLayout(first, second);
  }
  function schedule() {
    if (typeof window === 'undefined') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  }
  function anchor(id: string, element: HTMLElement | undefined) {
    if (element) anchors.set(id, element);
    else anchors.delete(id);
  }
  $effect(() => {
    // Measure again whenever the items, their order or their controls change.
    void entries.map((entry) => entry.id).join();
    void [...anchors.values()];
    schedule();
  });
  $effect(() => {
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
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
      {layout}
      onanchor={anchor}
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
