<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { LocaleCode } from '@carlinacms/core/content-types';
  import { useInterfaceFormat } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import ContentRenderer from '../ContentRenderer.svelte';
  import type { EditableAddress } from './context';
  import { insideFieldPanel, useEditDraft } from './edit-draft.svelte';
  import FieldIssues from './FieldIssues.svelte';

  const {
    address,
    value,
    placeholder,
    children
  }: {
    address: EditableAddress;
    value: string;
    /** Shown while the field is empty; the editor supplies its own if absent. */
    placeholder?: string;
    children?: Snippet<[string]>;
  } = $props();

  const draft = useEditDraft();
  const format = useInterfaceFormat();
  const field = $derived.by(() => {
    const resolved = draft.resolve(address);
    return resolved?.kind === 'page' || resolved?.kind === 'surface'
      ? resolved
      : undefined;
  });
  const body = $derived(field?.kind === 'page' && field.field === 'body');
  // A field of another kind is left for the field panel.
  const fits = $derived(
    body || (field?.kind === 'surface' && field.definition.kind === 'rich-text')
  );
  const editable = $derived(Boolean(field?.writable && fits));
  const current = $derived.by(() => {
    if (!field) return value;
    const stored = draft.read(field);
    return typeof stored === 'string' ? stored : value;
  });
  const issues = $derived(field ? draft.issues(field) : []);
  const uid = $props.id();
  const issueId = `${uid}-issues`;
  const editorComponent = import('../admin/RichTextEditor.svelte').then(
    (module) => module.default
  );

  const listed = !insideFieldPanel();
  $effect(() => {
    if (!field || !fits || !listed) return;
    return draft.place(field.key);
  });
</script>

{#snippet readOnly(html: string)}
  {#if children}{@render children(html)}{:else}<ContentRenderer {html} />{/if}
{/snippet}

{#if field && editable}
  <div
    class={['cms-edit-rich', { 'cms-edit-invalid': issues.length > 0 }]}
    data-editor-field={field.anchor}
    lang={format.language}
  >
    <FieldIssues id={issueId} {issues} />
    {#await editorComponent}
      {@render readOnly(current)}
    {:then RichTextEditor}
      {#if body}
        <RichTextEditor
          value={current}
          locale={draft.locale as LocaleCode}
          variant="inline"
          dynamicBlock={draft.managedBlock}
          managedBlockRenderer={draft.managedBlockRenderer}
          dataBlocks={draft.dataBlocks}
          allowedBlocks={draft.allowedBlocks}
          ariaLabel={field.label}
          ariaDescribedBy={issues.length ? issueId : undefined}
          {placeholder}
          bind:paletteOpen={draft.paletteOpen}
          readonly={draft.previewing}
          onblockremove={(message, undo) => draft.offerUndo(message, undo)}
          onchange={(html) => draft.write(field, html)}
        />
      {:else}
        <!-- Toolbars appear where the editor works, so the text keeps the
             site's measure and position. -->
        <RichTextEditor
          value={current}
          locale={draft.locale as LocaleCode}
          variant="inline"
          textOnly
          submitValue={false}
          readonly={draft.previewing}
          ariaLabel={field.label}
          ariaDescribedBy={issues.length ? issueId : undefined}
          {placeholder}
          onchange={(html) => draft.write(field, html)}
        />
      {/if}
    {/await}
  </div>
{:else}
  {@render readOnly(current)}
{/if}
