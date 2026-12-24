<script lang="ts">
  import { untrack } from 'svelte';
  import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from '@lucide/svelte';
  import {
    validateDataBlockValues,
    type DataBlockDefinition
  } from '@carlinacms/core/data-blocks';
  import type {
    EditableCollectionFieldDefinition,
    EditableCollectionItemFieldDefinition,
    EditableFieldDefinition,
    EditableRichTextFieldDefinition,
    StructuredContentValidationIssue
  } from '@carlinacms/core/editable-surfaces';
  import { createEditorId } from '@carlinacms/sveltekit/editor/id';
  import { cloneValue } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    serverCode,
    serverTextParts
  } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    currentInterfaceLanguage,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import EditorDialog from './EditorDialog.svelte';
  import StructuredValueControl from './StructuredValueControl.svelte';
  import { dataBlockText } from './data-block.text';
  import { structuredContentText } from './structured-content.text';

  type ValueField = Exclude<
    EditableCollectionItemFieldDefinition,
    EditableRichTextFieldDefinition
  >;

  const t = useInterfaceText(dataBlockText);
  const ts = useInterfaceText(structuredContentText);
  const serverText = useServerText();

  const {
    definition,
    values: initialValues,
    editing = false,
    locale = 'en',
    onsave,
    onclose
  }: {
    definition: DataBlockDefinition;
    values: Record<string, unknown>;
    /** Editing a placed block rather than placing a new one. */
    editing?: boolean;
    locale?: string;
    onsave: (values: Record<string, unknown>) => void;
    onclose: () => void;
  } = $props();

  // The form edits its own copy; nothing reaches the page until Save.
  let values = $state<Record<string, unknown>>(
    untrack(() => cloneValue(initialValues))
  );
  let issues = $state<readonly StructuredContentValidationIssue[]>([]);
  const idPrefix = createEditorId();

  const label = $derived(
    definition.labels?.[currentInterfaceLanguage()] || definition.label
  );
  const valueField = (field: EditableFieldDefinition): ValueField | null =>
    field.kind === 'collection' || field.kind === 'rich-text' ? null : field;
  const fieldIssues = (path: string) =>
    issues.filter(
      (issue) =>
        issue.path === path ||
        issue.path.startsWith(`${path}.`) ||
        issue.path.startsWith(`${path}[`)
    );
  const issueText = (issue: StructuredContentValidationIssue) =>
    serverText({
      message: issue.message,
      code: serverCode('content', issue.code),
      params: serverTextParts(issue).params
    });
  // An unset value is left out of the block's data, not stored as empty.
  const withValue = (
    record: Record<string, unknown>,
    path: string,
    value: unknown
  ) => {
    const next = { ...record };
    if (value === undefined) delete next[path];
    else next[path] = value;
    return next;
  };
  const items = (field: EditableCollectionFieldDefinition) => {
    const value = values[field.path];
    return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  };
  const setItems = (
    field: EditableCollectionFieldDefinition,
    next: Record<string, unknown>[]
  ) => {
    values = { ...values, [field.path]: next };
  };
  const addItem = (field: EditableCollectionFieldDefinition) => {
    const item: Record<string, unknown> = { id: createEditorId() };
    for (const itemField of field.fields) {
      // Fields an editor cannot set stay absent, as for a new block.
      if (
        itemField.localization === 'code-owned' ||
        !itemField.capabilities.value
      )
        continue;
      if (itemField.kind === 'text') item[itemField.path] = '';
      if (itemField.kind === 'boolean') item[itemField.path] = false;
      if (itemField.kind === 'enum' && itemField.options[0]) {
        item[itemField.path] = itemField.options[0].value;
      }
    }
    setItems(field, [...items(field), item]);
  };
  const removeItem = (field: EditableCollectionFieldDefinition, id: unknown) =>
    setItems(
      field,
      items(field).filter((item) => item.id !== id)
    );
  const moveItem = (
    field: EditableCollectionFieldDefinition,
    index: number,
    direction: -1 | 1
  ) => {
    const next = [...items(field)];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setItems(field, next);
  };
  const updateItem = (
    field: EditableCollectionFieldDefinition,
    index: number,
    path: string,
    value: unknown
  ) =>
    setItems(
      field,
      items(field).map((item, itemIndex) =>
        itemIndex === index ? withValue(item, path, value) : item
      )
    );
  const errorCount = $derived(
    new Set(
      issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.path.split(/[.[]/)[0])
    ).size
  );
  const save = () => {
    // A placed block must be ready to publish, so its fields are checked
    // as publication checks them; the server repeats the same check.
    issues = validateDataBlockValues(definition, values, {
      mode: 'publish'
    }).issues;
    if (issues.some((issue) => issue.severity === 'error')) return;
    onsave(cloneValue(values));
  };
</script>

{#snippet issueList(path: string, id: string)}
  {const list = $derived(fieldIssues(path))}
  {#if list.length}
    <ul class="data-block-field-issues" {id}>
      {#each list as issue (`${issue.code}:${issue.path}`)}
        <li>{issueText(issue)}</li>
      {/each}
    </ul>
  {/if}
{/snippet}

<EditorDialog
  title={label}
  description={t('dialogDescription')}
  closeLabel={t('closeDialog')}
  size="medium"
  {onclose}
>
  <form
    class="data-block-form"
    novalidate
    onsubmit={(event) => {
      event.preventDefault();
      save();
    }}
  >
    {#each definition.fields as field (field.path)}
      {const control = $derived(valueField(field))}
      {const issueId = $derived(`${idPrefix}-${field.path}-issues`)}
      {#if field.localization === 'code-owned'}
        <!-- Set by the site; nothing to edit. -->
      {:else if control}
        <div class="data-block-field">
          {#if control.kind !== 'boolean'}
            <span class="data-block-field-label">{control.label}</span>
          {/if}
          {#if control.description}
            <p class="data-block-field-help">{control.description}</p>
          {/if}
          <StructuredValueControl
            definition={control}
            value={values[control.path]}
            {locale}
            issues={fieldIssues(control.path)}
            describedBy={fieldIssues(control.path).length ? issueId : undefined}
            onchange={(value) =>
              (values = withValue(values, control.path, value))}
          />
          {@render issueList(control.path, issueId)}
        </div>
      {:else if field.kind === 'collection'}
        <fieldset class="data-block-collection">
          <legend>{field.label}</legend>
          {#if field.description}
            <p class="data-block-field-help">{field.description}</p>
          {/if}
          {@render issueList(field.path, issueId)}
          {#each items(field) as item, index (item.id)}
            {const itemLabel = $derived(
              ts('collectionItemHeading', {
                label: field.itemLabel,
                number: index + 1
              })
            )}
            <div class="data-block-item">
              <div class="data-block-item-header">
                <strong>{itemLabel}</strong>
                <div class="data-block-item-actions">
                  {#if field.capabilities.order}
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={ts('moveItemUp', { label: itemLabel })}
                      onclick={() => moveItem(field, index, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === items(field).length - 1}
                      aria-label={ts('moveItemDown', { label: itemLabel })}
                      onclick={() => moveItem(field, index, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </button>
                  {/if}
                  {#if field.capabilities.count}
                    <button
                      type="button"
                      disabled={field.minItems !== undefined &&
                        items(field).length <= field.minItems}
                      aria-label={ts('removeItem', { label: itemLabel })}
                      onclick={() => removeItem(field, item.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  {/if}
                </div>
              </div>
              {#each field.fields as itemField (itemField.path)}
                {const itemControl = $derived(valueField(itemField))}
                {const itemPath = $derived(
                  `${field.path}[${index}].${itemField.path}`
                )}
                {const itemIssueId = $derived(`${idPrefix}-${itemPath}-issues`)}
                {#if itemControl && itemField.localization !== 'code-owned'}
                  <div class="data-block-field">
                    {#if itemControl.kind !== 'boolean'}
                      <span class="data-block-field-label">
                        {itemControl.label}
                      </span>
                    {/if}
                    <StructuredValueControl
                      definition={itemControl}
                      value={item[itemControl.path]}
                      {locale}
                      compact
                      issues={fieldIssues(itemPath)}
                      describedBy={fieldIssues(itemPath).length
                        ? itemIssueId
                        : undefined}
                      onchange={(value) =>
                        updateItem(field, index, itemControl.path, value)}
                    />
                    {@render issueList(itemPath, itemIssueId)}
                  </div>
                {/if}
              {/each}
            </div>
          {:else}
            <p class="data-block-field-help">{t('emptyCollection')}</p>
          {/each}
          {#if field.capabilities.count && (field.maxItems === undefined || items(field).length < field.maxItems)}
            <button
              type="button"
              class="button-secondary"
              onclick={() => addItem(field)}
            >
              <Plus aria-hidden="true" />{ts('addItem', {
                label: field.itemLabel
              })}
            </button>
          {/if}
        </fieldset>
      {/if}
    {/each}
    <div class="data-block-actions">
      {#if errorCount}
        <p class="data-block-summary" role="alert">
          {t('fixBeforeSaving', { count: errorCount })}
        </p>
      {/if}
      <button class="button-primary" type="submit">
        <Save aria-hidden="true" />{editing
          ? t('updateBlock')
          : t('placeBlock')}
      </button>
    </div>
  </form>
</EditorDialog>

<style>
  .data-block-form {
    display: grid;
    gap: 1.1rem;
  }
  .data-block-field {
    display: grid;
    gap: 0.4rem;
  }
  .data-block-field-label,
  .data-block-collection legend {
    font-size: 0.85rem;
    font-weight: 600;
  }
  .data-block-field-help {
    font-size: 0.82rem;
    margin: 0;
    opacity: 0.8;
  }
  .data-block-field-issues {
    color: var(--cms-admin-danger, #a32638);
    font-size: 0.82rem;
    margin: 0;
    padding-inline-start: 1.1rem;
  }
  .data-block-collection {
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    border-radius: var(--cms-admin-radius-small);
    display: grid;
    gap: 0.75rem;
    margin: 0;
    padding: 0.75rem 0.9rem 0.9rem;
  }
  .data-block-item {
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    display: grid;
    gap: 0.6rem;
    padding-top: 0.6rem;
  }
  .data-block-item-header {
    align-items: center;
    display: flex;
    gap: 0.5rem;
    justify-content: space-between;
  }
  .data-block-item-actions {
    display: flex;
    gap: 0.25rem;
  }
  .data-block-item-actions :global(svg),
  .data-block-collection > button :global(svg),
  .data-block-actions :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  .data-block-actions {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    justify-content: flex-end;
  }
  .data-block-summary {
    color: var(--cms-admin-danger, #a32638);
    font-size: 0.85rem;
    margin: 0 auto 0 0;
  }
</style>
