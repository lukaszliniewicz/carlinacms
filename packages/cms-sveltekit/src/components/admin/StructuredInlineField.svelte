<script lang="ts">
  import type {
    EditableCollectionFieldDefinition,
    EditableCollectionItemFieldDefinition,
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import {
    editableFieldWritable,
    structuredEditorValue,
    updateStructuredEditorValue,
    type StructuredEditorRole
  } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import StructuredFieldControl from './StructuredFieldControl.svelte';

  const {
    surface,
    path,
    collectionPath,
    itemId,
    value,
    role = 'editor',
    locale = 'en',
    sourceLocale = locale,
    locales = [],
    label = true,
    compact = true,
    onchange
  }: {
    surface: EditableSurfaceDefinition;
    path: string;
    collectionPath?: string;
    itemId?: string;
    value?: StructuredContentPayload;
    role?: StructuredEditorRole;
    locale?: string;
    sourceLocale?: string;
    locales?: SiteLocale[];
    label?: boolean;
    compact?: boolean;
    onchange: (value: StructuredContentPayload) => void;
  } = $props();

  const collection = $derived(
    collectionPath
      ? surface.fields.find(
          (field): field is EditableCollectionFieldDefinition =>
            field.kind === 'collection' && field.path === collectionPath
        )
      : undefined
  );
  const definition = $derived(
    collection && itemId
      ? collection.fields.find((field) => field.path === path)
      : collection
        ? undefined
        : surface.fields.find(
            (field): field is EditableCollectionItemFieldDefinition =>
              field.kind !== 'collection' && field.path === path
          )
  );
  const currentValue = $derived(
    definition
      ? structuredEditorValue(
          value,
          surface.id,
          definition.path,
          collection && itemId
            ? {
                collectionPath: collection.path,
                itemId
              }
            : undefined
        )
      : undefined
  );
  const change = (nextValue: unknown) => {
    if (!definition) return;
    onchange(
      updateStructuredEditorValue(
        value,
        surface,
        definition,
        nextValue,
        collection && itemId ? { collection, itemId } : undefined
      )
    );
  };
</script>

{#if definition}
  <div
    class="structured-inline-field"
    data-editable-surface={surface.id}
    data-editable-field={collection
      ? `${collection.path}[${itemId}].${definition.path}`
      : definition.path}
  >
    {#if label}
      <span class="structured-inline-label">
        {definition.label}
      </span>
    {/if}
    <StructuredFieldControl
      {definition}
      value={currentValue}
      disabled={!editableFieldWritable(definition, role)}
      {locale}
      {sourceLocale}
      {locales}
      {compact}
      onchange={change}
    />
  </div>
{/if}

<style>
  .structured-inline-field {
    display: grid;
    gap: 0.35rem;
  }
  .structured-inline-label {
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    opacity: 0.72;
    text-transform: uppercase;
  }
</style>
