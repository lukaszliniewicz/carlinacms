<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { cloneValue } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import type { Action } from 'svelte/action';
  import { Image as ImageIcon } from '@lucide/svelte';
  import { onMount, tick, untrack, type Snippet } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import type { StructuredMediaValue } from '@carlinacms/core/editable-surfaces';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { EditableAddress, EditableMediaValue } from './context';
  import { editingText } from './editing.text';
  import {
    insideFieldPanel,
    useEditDraft,
    type HeroDraft
  } from './edit-draft.svelte';
  import FieldIssues from './FieldIssues.svelte';
  import type { MediaChoice } from './MediaFieldDialog.svelte';

  const {
    address,
    value,
    children
  }: {
    address: EditableAddress;
    value?: EditableMediaValue | null;
    children: Snippet<[EditableMediaValue, Snippet | undefined]>;
  } = $props();

  const draft = useEditDraft();
  const t = useInterfaceText(editingText);
  const format = useInterfaceFormat();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    if (resolved?.kind === 'page' && resolved.field === 'hero') return resolved;
    if (resolved?.kind === 'surface' && resolved.definition.kind === 'media')
      return resolved;
    return undefined;
  });
  const issues = $derived(field ? draft.issues(field) : []);
  const uid = $props.id();
  const issueId = `${uid}-issues`;

  // Sources for images chosen in this session; the first value keeps the
  // responsive source the server resolved for it.
  const chosen = new SvelteMap<string, string>();
  const initialMediaId = untrack(() => {
    if (!field) return undefined;
    const stored = draft.read(field) as
      HeroDraft | StructuredMediaValue | undefined;
    return stored?.mediaId || undefined;
  });

  const choice = $derived.by((): MediaChoice | undefined => {
    if (!field) return undefined;
    if (field.kind === 'page') {
      const hero = draft.read(field) as HeroDraft;
      return { ...hero };
    }
    const stored = draft.read(field) as StructuredMediaValue | undefined;
    const mediaId = stored?.mediaId || null;
    return {
      mediaId,
      src: mediaId
        ? (chosen.get(mediaId) ??
          (mediaId === initialMediaId ? value?.src : undefined) ??
          `/media/${mediaId}`)
        : undefined,
      alt: stored?.alt ?? '',
      decorative: Boolean(stored?.decorative),
      focalX: stored?.focalX ?? 50,
      focalY: stored?.focalY ?? 50,
      ...(stored?.mediaKind ? { mediaKind: stored.mediaKind } : {})
    };
  });
  const shown = $derived.by((): EditableMediaValue | undefined => {
    if (!field) return value ?? undefined;
    if (!choice?.src) return undefined;
    const unchanged =
      choice.mediaId === initialMediaId && choice.src === value?.src;
    return {
      ...(value ?? {}),
      src: choice.src,
      alt: choice.decorative ? '' : choice.alt,
      decorative: choice.decorative,
      focalX: choice.focalX,
      focalY: choice.focalY,
      ...(choice.mediaId ? { mediaId: choice.mediaId } : {}),
      ...(choice.variant ? { variant: choice.variant } : {}),
      source: unchanged ? value?.source : undefined
    };
  });
  const acceptedMimeTypes = $derived(
    field?.kind === 'surface' && field.definition.kind === 'media'
      ? (field.definition.acceptedKinds?.length
          ? field.definition.acceptedKinds
          : ['image']
        ).flatMap((kind) =>
          kind === 'image'
            ? ['image/jpeg', 'image/png', 'image/webp', 'image/avif']
            : kind === 'video'
              ? ['video/mp4', 'video/webm']
              : kind === 'audio'
                ? ['audio/mpeg', 'audio/ogg', 'audio/wav']
                : ['application/pdf']
        )
      : undefined
  );

  let open = $state(false);
  const dialog = $derived(
    open
      ? import('./MediaFieldDialog.svelte').then((module) => module.default)
      : undefined
  );

  const listed = !insideFieldPanel();
  $effect(() => {
    if (!field || !listed) return;
    return draft.place(field.key);
  });

  const change = (update: Partial<MediaChoice>) => {
    if (!field || !choice) return;
    if (update.mediaId === null && choice.mediaId) {
      // Removing the image can be taken back.
      const removed = field;
      const previous = cloneValue(draft.read(removed));
      write(update);
      draft.offerUndo(t('removed', { label: removed.label }), () =>
        draft.write(removed, previous)
      );
      return;
    }
    write(update);
  };

  const write = (update: Partial<MediaChoice>) => {
    if (!field || !choice) return;
    if (update.mediaId && update.src) chosen.set(update.mediaId, update.src);
    const next = { ...choice, ...update };
    if (field.kind === 'page') {
      draft.write(field, {
        mediaId: next.mediaId,
        src: next.mediaId ? next.src : undefined,
        variant: next.variant ?? 'split',
        alt: next.alt,
        decorative: next.decorative,
        focalX: next.focalX,
        focalY: next.focalY
      } satisfies HeroDraft);
      return;
    }
    const stored = draft.read(field) as StructuredMediaValue | undefined;
    draft.write(field, {
      ...(stored ?? {}),
      mediaId: next.mediaId ?? '',
      ...(next.mediaKind ? { mediaKind: next.mediaKind } : {}),
      alt: next.alt,
      decorative: next.decorative,
      focalX: next.focalX,
      focalY: next.focalY
    } satisfies StructuredMediaValue);
  };

  // A click on the image opens the dialog instead of the site's own action,
  // such as a lightbox.
  const openFromMedia = (event: MouseEvent) => {
    if (draft.previewing) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('.cms-edit-controls, .cms-edit-media-empty')) return;
    event.preventDefault();
    event.stopPropagation();
    open = true;
  };

  // The site places the controls inside the element that frames the image.
  // Where it does not, they follow the image once the page has mounted.
  let controlsPlaced = $state(0);
  let mounted = $state(false);
  onMount(async () => {
    await tick();
    mounted = true;
  });
  // Only the site's own placement counts; the fallback must not switch
  // itself off.
  const placedHere: Action<HTMLElement, boolean> = (_node, counted) => {
    if (!counted) return;
    controlsPlaced += 1;
    return { destroy: () => (controlsPlaced -= 1) };
  };
</script>

{#snippet chip(counted: boolean)}
  {#if field}
    <span
      class="cms-edit-controls cms-edit-media-controls"
      data-cms-ui
      data-editor-field={field.anchor}
      lang={format.language}
      {@attach fromAction(placedHere, () => counted)}
    >
      <button
        class="cms-edit-chip"
        type="button"
        aria-haspopup="dialog"
        aria-describedby={issues.length ? issueId : undefined}
        onclick={() => (open = true)}
      >
        <ImageIcon aria-hidden="true" /><span class="cms-tip">
          {t('change', {
            label: field.label
          })}
        </span>
      </button>
      <FieldIssues id={issueId} {issues} />
    </span>
  {/if}
{/snippet}

{#snippet controls()}{@render chip(true)}{/snippet}

{#if field?.writable}
  <div
    class={['cms-edit-media', { 'cms-edit-invalid': issues.length > 0 }]}
    onclickcapture={openFromMedia}
  >
    {#if shown}
      {@render children(shown, controls)}
      {#if mounted && controlsPlaced === 0}{@render chip(false)}{/if}
    {:else}
      <button
        class="cms-edit-media-empty"
        data-cms-ui
        type="button"
        aria-haspopup="dialog"
        data-editor-field={field.anchor}
        lang={format.language}
        aria-describedby={issues.length ? issueId : undefined}
        onclick={() => (open = true)}
      >
        <ImageIcon aria-hidden="true" /><span>
          {t('add', { label: field.label })}
        </span>
      </button>
      <FieldIssues id={issueId} {issues} />
    {/if}
  </div>
  {#if dialog && choice}
    {#await dialog then MediaFieldDialog}
      <MediaFieldDialog
        label={field.label}
        value={choice}
        {issues}
        issuesAt={field.kind === 'page'
          ? (key: string) => draft.issuesAt(key)
          : undefined}
        fallbacks={{ h1: draft.h1 }}
        {acceptedMimeTypes}
        locale={draft.locale}
        sourceLocale={draft.sourceLocale}
        locales={draft.locales}
        onchange={change}
        onclose={() => (open = false)}
      />
    {/await}
  {/if}
{:else if shown}
  {@render children(shown, undefined)}
{/if}
