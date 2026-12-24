<script lang="ts">
  import type {
    EditableCollectionItemFieldDefinition,
    StructuredContentValidationIssue
  } from '@carlinacms/core/editable-surfaces';
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import RichTextEditor from './RichTextEditor.svelte';
  import StructuredValueControl from './StructuredValueControl.svelte';

  const {
    definition,
    value,
    disabled = false,
    locale = 'en',
    sourceLocale = locale,
    locales = [],
    compact = false,
    issues = [],
    describedBy,
    onchange
  }: {
    definition: EditableCollectionItemFieldDefinition;
    value: unknown;
    disabled?: boolean;
    locale?: string;
    sourceLocale?: string;
    locales?: SiteLocale[];
    compact?: boolean;
    /** Validation issues reported for this field. */
    issues?: readonly StructuredContentValidationIssue[];
    /** Id of the message that explains the issues. */
    describedBy?: string;
    onchange: (value: unknown) => void;
  } = $props();

  const textValue = $derived(typeof value === 'string' ? value : '');
</script>

{#if definition.kind === 'rich-text'}
  {#if disabled}
    <div class="structured-readonly-richtext">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- Caller supplies CMS-sanitized rich-text field content. -->
      {@html textValue}
    </div>
  {:else}
    <RichTextEditor
      value={textValue}
      ariaLabel={definition.label}
      ariaDescribedBy={describedBy}
      {locale}
      variant={compact ? 'compact' : 'page'}
      allowedBlocks={definition.allowedBlocks}
      submitValue={false}
      onchange={(html) => onchange(html)}
    />
  {/if}
{:else}
  <StructuredValueControl
    {definition}
    {value}
    {disabled}
    {locale}
    {sourceLocale}
    {locales}
    {compact}
    {issues}
    {describedBy}
    {onchange}
  />
{/if}

<style>
  .structured-readonly-richtext {
    border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
    border-radius: var(--cms-admin-radius-small);
    padding: 0.75rem;
  }
</style>
