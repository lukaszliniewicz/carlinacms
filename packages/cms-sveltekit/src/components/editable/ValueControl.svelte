<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { EditableAddress } from './context';
  import { useEditDraft, type HeroDraft } from './edit-draft.svelte';

  const {
    address,
    value,
    children
  }: {
    address: EditableAddress;
    value: unknown;
    children: Snippet<[any]>;
  } = $props();

  const draft = useEditDraft();
  type Entry = Record<string, unknown>;
  const record = (entry: unknown): entry is Entry =>
    typeof entry === 'object' && entry !== null && !Array.isArray(entry);

  /**
   * Media as the site renders it: its own address and responsive sources
   * while the image is the one it loaded, the library address once an
   * editor has chosen another.
   */
  const media = (stored: unknown, shown: unknown) => {
    if (!record(stored)) return shown;
    const site = record(shown) ? shown : {};
    const mediaId =
      typeof stored.mediaId === 'string' && stored.mediaId
        ? stored.mediaId
        : undefined;
    const same = mediaId !== undefined && site.mediaId === mediaId;
    return {
      ...site,
      mediaId,
      src: same ? site.src : mediaId ? `/media/${mediaId}` : undefined,
      source: same ? site.source : undefined,
      alt: stored.alt,
      decorative: stored.decorative,
      focalX: stored.focalX,
      focalY: stored.focalY
    };
  };

  const hero = (stored: HeroDraft, shown: unknown) => {
    const site = record(shown) ? shown : {};
    const same = stored.src === site.src;
    return {
      ...site,
      variant: stored.variant,
      mediaId: stored.mediaId ?? undefined,
      src: stored.src,
      source: same ? site.source : undefined,
      alt: stored.alt,
      decorative: stored.decorative,
      focalX: stored.focalX,
      focalY: stored.focalY
    };
  };

  /** One stored field value in the shape the site gave for it. */
  const field = (kind: string, stored: unknown, shown: unknown) =>
    kind === 'media'
      ? media(stored, shown)
      : stored === undefined
        ? shown
        : stored;

  const draftValue = () => {
    const resolved = draft.resolve(address);
    if (!resolved) return value;
    if (resolved.kind === 'collection') {
      // The draft decides which items show and in what order; each item
      // takes the draft's field values over the site's, so a second
      // rendering of a list follows what an editor changes.
      const loaded = new Map(
        (Array.isArray(value) ? value : [])
          .filter(record)
          .map((entry) => [entry.id, entry])
      );
      return draft.items(resolved).map((entry) => {
        const site = loaded.get(entry.id);
        const next: Entry = { ...(site ?? entry) };
        for (const definition of resolved.definition.fields)
          if (definition.path in entry)
            next[definition.path] = field(
              definition.kind,
              entry[definition.path],
              site?.[definition.path]
            );
        return next;
      });
    }
    const stored = draft.read(resolved);
    if (resolved.kind === 'page')
      return resolved.field === 'hero'
        ? hero(stored as HeroDraft, value)
        : stored;
    return field(resolved.definition.kind, stored, value);
  };

  const shape = (entry: unknown) =>
    Array.isArray(entry) ? 'list' : record(entry) ? 'object' : typeof entry;
  let warned = false;

  const current = $derived.by(() => {
    const next = draftValue();
    // A snippet typed for the public value must not receive another shape,
    // such as the hero's whole draft where the site passed its variant.
    if (value != null && next != null && shape(next) !== shape(value)) {
      if (!warned && typeof window !== 'undefined') {
        warned = true;
        console.warn(
          `CarlinaCMS editing: EditableValue for "${address.field}" got a ${shape(value)} but the field holds a ${shape(next)}, so it shows the public value. Pass the same shape, such as { variant } for the hero.`
        );
      }
      return value;
    }
    return next;
  });
</script>

{@render children(current)}
