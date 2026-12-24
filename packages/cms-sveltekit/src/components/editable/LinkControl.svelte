<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { cloneValue } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import type { Action } from 'svelte/action';
  import { Link2 } from '@lucide/svelte';
  import { onMount, tick, type Snippet } from 'svelte';
  import type { StructuredLinkValue } from '@carlinacms/core/editable-surfaces';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { EditableAddress, EditableLinkValue } from './context';
  import { editingText } from './editing.text';
  import { insideFieldPanel, useEditDraft } from './edit-draft.svelte';
  import FieldIssues from './FieldIssues.svelte';

  const {
    address,
    value,
    children
  }: {
    address: EditableAddress;
    value?: EditableLinkValue | null;
    children: Snippet<[EditableLinkValue, Snippet | undefined]>;
  } = $props();

  const draft = useEditDraft();
  const t = useInterfaceText(editingText);
  const format = useInterfaceFormat();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'surface' && resolved.definition.kind === 'link'
      ? resolved
      : undefined;
  });
  const issues = $derived(field ? draft.issues(field) : []);
  const uid = $props.id();
  const issueId = `${uid}-issues`;
  const current = $derived.by((): EditableLinkValue | undefined => {
    if (!field) return value?.href ? value : undefined;
    const stored = draft.read(field) as StructuredLinkValue | undefined;
    return stored?.href ? { ...(value ?? {}), ...stored } : undefined;
  });

  let open = $state(false);
  const dialog = $derived(
    open
      ? import('../admin/LinkDialog.svelte').then((module) => module.default)
      : undefined
  );

  const listed = !insideFieldPanel();
  $effect(() => {
    if (!field || !listed) return;
    return draft.place(field.key);
  });

  // Following the link would leave the page being edited.
  const openFromLink = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.cms-edit-controls')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!draft.previewing) open = true;
  };

  // The site places the controls beside its link; where it does not, they
  // follow the link once the page has mounted.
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
      class="cms-edit-controls cms-edit-link-controls"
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
        <Link2 aria-hidden="true" /><span class="cms-tip">
          {current
            ? t('edit', { label: field.label })
            : t('add', { label: field.label })}
        </span>
      </button>
      <FieldIssues id={issueId} {issues} />
    </span>
  {/if}
{/snippet}

{#snippet controls()}{@render chip(true)}{/snippet}

{#if field?.writable}
  <span
    class={['cms-edit-link', { 'cms-edit-invalid': issues.length > 0 }]}
    onclickcapture={openFromLink}
  >
    {#if current}
      {@render children(current, controls)}
      {#if mounted && controlsPlaced === 0}{@render chip(false)}{/if}
    {:else}
      {@render chip(false)}
    {/if}
  </span>
  {#if dialog}
    {#await dialog then LinkDialog}
      <LinkDialog
        title={field.label}
        value={current}
        text={field.definition.kind === 'link' && field.definition.requireLabel
          ? 'required'
          : 'optional'}
        locale={draft.locale}
        allowedSchemes={field.definition.kind === 'link'
          ? field.definition.allowedSchemes
          : undefined}
        {issues}
        onsave={(link) => draft.write(field, link)}
        onremove={field.definition.required
          ? undefined
          : () => {
              const removed = field;
              const previous = cloneValue(draft.read(removed));
              draft.write(removed, undefined);
              draft.offerUndo(t('removed', { label: removed.label }), () =>
                draft.write(removed, previous)
              );
            }}
        onclose={() => (open = false)}
      />
    {/await}
  {/if}
{:else if current}
  {@render children(current, undefined)}
{/if}
