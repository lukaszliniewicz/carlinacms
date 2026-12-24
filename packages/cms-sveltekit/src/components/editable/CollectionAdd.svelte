<script lang="ts">
  import StructuredCollectionControls from '../admin/StructuredCollectionControls.svelte';
  import { useInterfaceFormat } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import {
    useEditDraft,
    type CollectionEditableField
  } from './edit-draft.svelte';
  import FieldIssues from './FieldIssues.svelte';

  /** A collection's add control and the issues that belong to the list. */
  const { field }: { field: CollectionEditableField } = $props();

  const draft = useEditDraft();
  const format = useInterfaceFormat();
  const issues = $derived(draft.issues(field));
  const uid = $props.id();
</script>

{#if (field.writable && field.definition.capabilities.count) || issues.length}
  <div
    class="cms-edit-collection-add"
    data-cms-ui
    data-editor-field={field.anchor}
    lang={format.language}
  >
    <StructuredCollectionControls
      surface={field.surface}
      collection={field.definition}
      value={draft.structured}
      role={draft.role}
      onchange={(next, change) => draft.changeCollection(next, change)}
    />
    <FieldIssues id={`${uid}-issues`} {issues} />
  </div>
{/if}
