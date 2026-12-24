<script lang="ts">
  import {
    ArrowDown,
    ArrowUp,
    Check,
    Copy,
    Plus,
    Trash2
  } from '@lucide/svelte';
  import {
    listEditableFieldInstances,
    type EditableFieldInstance
  } from '@carlinacms/core/editable-field-paths';
  import type {
    EditableCollectionFieldDefinition,
    EditableSurfaceDefinition,
    StructuredContentPayload
  } from '@carlinacms/core/editable-surfaces';
  import type {
    SiteLocale,
    TranslationFieldState,
    TranslationUnitStatus
  } from '@carlinacms/core/content-types';
  import {
    addStructuredCollectionItem,
    editableFieldRoleWritable,
    editableFieldWritable,
    moveStructuredCollectionItem,
    removeStructuredCollectionItem,
    structuredCollectionItems,
    structuredEditorValue,
    updateStructuredEditorValue,
    type StructuredEditorRole
  } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import { cloneTranslationFieldState } from '@carlinacms/sveltekit/editor/translation-state';
  import { createEditorId } from '@carlinacms/sveltekit/editor/id';
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import StructuredFieldControl from './StructuredFieldControl.svelte';
  import { structuredContentText } from './structured-content.text';

  const t = useInterfaceText(structuredContentText);

  const {
    surfaces,
    sourceValue,
    targetValue,
    fieldState,
    sourceLocale,
    targetLocale,
    locales = [],
    role = 'editor',
    editBoth = false,
    needsAttentionOnly = false,
    onchange
  }: {
    surfaces: readonly EditableSurfaceDefinition[];
    sourceValue: StructuredContentPayload;
    targetValue: StructuredContentPayload;
    fieldState: TranslationFieldState;
    sourceLocale: string;
    targetLocale: string;
    locales?: SiteLocale[];
    role?: StructuredEditorRole;
    editBoth?: boolean;
    needsAttentionOnly?: boolean;
    onchange: (change: {
      sourceValue: StructuredContentPayload;
      targetValue: StructuredContentPayload;
      fieldState: TranslationFieldState;
    }) => void;
  } = $props();

  const instances = $derived(listEditableFieldInstances(surfaces, sourceValue));
  const unitsForSurface = (surfaceId: string) =>
    instances.filter((instance) => instance.surfaceId === surfaceId);
  const unitStatus = (status?: TranslationUnitStatus): TranslationUnitStatus =>
    status ?? 'missing';
  const statusKeys = {
    missing: 'statusMissing',
    copied: 'statusCopied',
    translated: 'statusTranslated',
    outdated: 'statusOutOfDate',
    reviewed: 'statusReviewed'
  } as const;
  const statusLabel = (status?: TranslationUnitStatus) =>
    t(statusKeys[unitStatus(status)]);
  const localizationLabel = (
    localization: EditableFieldInstance['field']['localization']
  ) =>
    localization === 'shared'
      ? t('localizationShared')
      : localization === 'inherited'
        ? t('localizationInherited')
        : t('localizationCodeOwned');
  const localizationHelp = (
    localization: EditableFieldInstance['field']['localization']
  ) =>
    localization === 'shared'
      ? t('localizationHelpShared')
      : localization === 'inherited'
        ? t('localizationHelpInherited')
        : t('localizationHelpCodeOwned');
  const needsAttention = (instance: EditableFieldInstance) =>
    instance.field.localization === 'localized' &&
    unitStatus(fieldState[instance.path]?.status) !== 'reviewed';
  const labelFor = (instance: EditableFieldInstance) =>
    instance.collection
      ? t('itemFieldLabel', {
          label: instance.itemLabel ?? '',
          item: instance.itemId ?? '',
          field: instance.field.label
        })
      : instance.field.label;
  const valueFor = (
    value: StructuredContentPayload,
    instance: EditableFieldInstance
  ) =>
    structuredEditorValue(
      value,
      instance.surfaceId,
      instance.fieldPath,
      instance.collection && instance.itemId
        ? {
            collectionPath: instance.collection.path,
            itemId: instance.itemId
          }
        : undefined
    );
  const surfaceFor = (instance: EditableFieldInstance) =>
    surfaces.find((surface) => surface.id === instance.surfaceId)!;
  const updateValue = (
    value: StructuredContentPayload,
    instance: EditableFieldInstance,
    nextValue: unknown
  ) =>
    updateStructuredEditorValue(
      value,
      surfaceFor(instance),
      instance.field,
      nextValue,
      instance.collection && instance.itemId
        ? {
            collection: instance.collection,
            itemId: instance.itemId
          }
        : undefined
    );
  const emit = (
    nextSource: StructuredContentPayload,
    nextTarget: StructuredContentPayload,
    nextState: TranslationFieldState
  ) =>
    onchange({
      sourceValue: nextSource,
      targetValue: nextTarget,
      fieldState: cloneTranslationFieldState(nextState)
    });
  const updateSource = (
    instance: EditableFieldInstance,
    nextValue: unknown
  ) => {
    const nextSource = updateValue(sourceValue, instance, nextValue);
    const nextTarget =
      instance.field.localization === 'shared'
        ? updateValue(targetValue, instance, nextValue)
        : targetValue;
    const nextState = cloneTranslationFieldState(fieldState);
    if (instance.field.localization === 'localized') {
      nextState[instance.path] = {
        ...nextState[instance.path],
        status: 'outdated',
        acknowledgeSource: false
      };
    }
    emit(nextSource, nextTarget, nextState);
  };
  const updateTarget = (
    instance: EditableFieldInstance,
    nextValue: unknown
  ) => {
    const nextState = cloneTranslationFieldState(fieldState);
    nextState[instance.path] = {
      ...nextState[instance.path],
      status: 'translated',
      acknowledgeSource: true
    };
    emit(sourceValue, updateValue(targetValue, instance, nextValue), nextState);
  };
  const copySource = (instance: EditableFieldInstance) => {
    const nextState = cloneTranslationFieldState(fieldState);
    nextState[instance.path] = {
      ...nextState[instance.path],
      status: 'copied',
      acknowledgeSource: true
    };
    emit(
      sourceValue,
      updateValue(targetValue, instance, valueFor(sourceValue, instance)),
      nextState
    );
  };
  const review = (instance: EditableFieldInstance) => {
    const nextState = cloneTranslationFieldState(fieldState);
    nextState[instance.path] = {
      ...nextState[instance.path],
      status: 'reviewed',
      acknowledgeSource: true
    };
    emit(sourceValue, targetValue, nextState);
  };
  const moveCollection = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition,
    itemId: string,
    direction: -1 | 1
  ) =>
    emit(
      moveStructuredCollectionItem(
        sourceValue,
        surface,
        field,
        itemId,
        direction
      ),
      moveStructuredCollectionItem(
        targetValue,
        surface,
        field,
        itemId,
        direction
      ),
      fieldState
    );
  const addCollectionItem = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition
  ) => {
    const itemId = createEditorId();
    emit(
      addStructuredCollectionItem(sourceValue, surface, field, itemId),
      addStructuredCollectionItem(targetValue, surface, field, itemId),
      fieldState
    );
  };
  const removeCollectionItem = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition,
    itemId: string
  ) => {
    const encoded = encodeURIComponent(itemId);
    const nextState = Object.fromEntries(
      Object.entries(fieldState).filter(
        ([path]) => !path.includes(`/items/${encoded}/`)
      )
    ) as TranslationFieldState;
    emit(
      removeStructuredCollectionItem(sourceValue, surface, field, itemId),
      removeStructuredCollectionItem(targetValue, surface, field, itemId),
      nextState
    );
  };
</script>

{#if surfaces.length}
  <details class="translation-workspace-section structured-translation-section">
    <summary>
      <span class="translation-section-summary-copy">
        <strong>{t('sectionsTitle')}</strong>
        <small>{t('sectionsDescription')}</small>
      </span>
      <span class="translation-section-summary-status">
        {t('needAttention', { count: instances.filter(needsAttention).length })}
      </span>
    </summary>
    <div class="translation-workspace-section-content">
      {#each surfaces as surface (surface.id)}
        <section
          class="structured-translation-surface"
          data-editable-surface={surface.id}
        >
          <header>
            <div>
              <h3>{surface.label}</h3>
              <p>{surface.translationGuidance ?? surface.description}</p>
            </div>
          </header>

          {#each surface.fields.filter((field): field is EditableCollectionFieldDefinition => field.kind === 'collection') as collection (collection.path)}
            {const items = $derived(
              structuredCollectionItems(
                sourceValue,
                surface.id,
                collection.path
              )
            )}
            {const structureWritable = $derived(
              editBoth &&
                editableFieldRoleWritable(collection, role) &&
                collection.localization !== 'code-owned'
            )}
            <article class="structured-translation-collection">
              <header>
                <div>
                  <strong>{collection.label}</strong>
                  <small>{t('stableItemsNote')}</small>
                </div>
                {#if structureWritable && collection.capabilities.count}
                  <button
                    class="button-secondary"
                    type="button"
                    disabled={collection.maxItems !== undefined &&
                      items.length >= collection.maxItems}
                    onclick={() => addCollectionItem(surface, collection)}
                  >
                    <Plus aria-hidden="true" />
                    {t('addItem', { label: collection.itemLabel })}
                  </button>
                {/if}
              </header>
              <ol>
                {#each items as item, index (item.id)}
                  <li>
                    <strong>
                      {t('collectionItemHeading', {
                        label: collection.itemLabel,
                        number: index + 1
                      })}
                    </strong>
                    {#if structureWritable}
                      <div>
                        {#if collection.capabilities.order}
                          <button
                            type="button"
                            disabled={index === 0}
                            title={t('moveInBothLanguages')}
                            onclick={() =>
                              moveCollection(surface, collection, item.id, -1)}
                          >
                            <ArrowUp aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={index === items.length - 1}
                            title={t('moveInBothLanguages')}
                            onclick={() =>
                              moveCollection(surface, collection, item.id, 1)}
                          >
                            <ArrowDown aria-hidden="true" />
                          </button>
                        {/if}
                        {#if collection.capabilities.count}
                          <button
                            class="danger"
                            type="button"
                            disabled={collection.minItems !== undefined &&
                              items.length <= collection.minItems}
                            onclick={() =>
                              removeCollectionItem(
                                surface,
                                collection,
                                item.id
                              )}
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        {/if}
                      </div>
                    {/if}
                  </li>
                {/each}
              </ol>
            </article>
          {/each}

          <div class="structured-translation-units">
            {#each unitsForSurface(surface.id) as instance (instance.path)}
              {const state = $derived(fieldState[instance.path])}
              {const localized = $derived(
                instance.field.localization === 'localized'
              )}
              {#if !needsAttentionOnly || needsAttention(instance)}
                <article
                  class={`translation-unit translation-unit-${
                    localized ? unitStatus(state?.status) : 'shared'
                  }`}
                >
                  <header>
                    <div>
                      <strong>{labelFor(instance)}</strong>
                    </div>
                    <div class="translation-unit-header-actions">
                      <span class="translation-unit-status">
                        {localized
                          ? statusLabel(state?.status)
                          : localizationLabel(instance.field.localization)}
                      </span>
                      {#if localized && needsAttention(instance)}
                        <button
                          class="translation-review-action"
                          type="button"
                          aria-label={t('markLabelAsReviewed', {
                            label: labelFor(instance)
                          })}
                          onclick={() => review(instance)}
                        >
                          <Check aria-hidden="true" />
                        </button>
                      {/if}
                    </div>
                  </header>
                  <div class="translation-unit-columns">
                    <div class="translation-source-value">
                      <StructuredFieldControl
                        definition={instance.field}
                        value={valueFor(sourceValue, instance)}
                        disabled={!editBoth ||
                          !editableFieldWritable(instance.field, role) ||
                          ['inherited', 'code-owned'].includes(
                            instance.field.localization
                          )}
                        locale={sourceLocale}
                        {sourceLocale}
                        {locales}
                        compact
                        onchange={(nextValue) =>
                          updateSource(instance, nextValue)}
                      />
                      {#if localized && state?.status === 'outdated' && state.sourceSnapshot !== undefined}
                        <details>
                          <summary>{t('previousOriginalUsed')}</summary>
                          <pre>{state.sourceSnapshot || t('emptyValue')}</pre>
                        </details>
                      {/if}
                    </div>
                    <div class="translation-target-value">
                      <StructuredFieldControl
                        definition={instance.field}
                        value={valueFor(targetValue, instance)}
                        disabled={!localized ||
                          !editableFieldWritable(instance.field, role)}
                        locale={targetLocale}
                        {sourceLocale}
                        {locales}
                        compact
                        onchange={(nextValue) =>
                          updateTarget(instance, nextValue)}
                      />
                      {#if localized}
                        <div class="translation-unit-actions">
                          <button
                            type="button"
                            onclick={() => copySource(instance)}
                          >
                            <Copy aria-hidden="true" />
                            {t('copyFromOriginal')}
                          </button>
                        </div>
                      {:else}
                        <p class="field-help">
                          {localizationHelp(instance.field.localization)}
                        </p>
                      {/if}
                    </div>
                  </div>
                </article>
              {/if}
            {/each}
          </div>
        </section>
      {/each}
    </div>
  </details>
{/if}

<style>
  .structured-translation-surface,
  .structured-translation-units {
    display: grid;
    gap: 1rem;
  }
  .structured-translation-surface + .structured-translation-surface {
    border-top: 1px solid color-mix(in srgb, currentColor 15%, transparent);
    padding-top: 1rem;
  }
  .structured-translation-surface > header,
  .structured-translation-collection > header,
  .structured-translation-collection li {
    align-items: center;
    display: flex;
    gap: 0.75rem;
    justify-content: space-between;
  }
  .structured-translation-surface h3,
  .structured-translation-surface p {
    margin: 0;
  }
  .structured-translation-collection small {
    font-size: 0.8125rem;
    opacity: 0.68;
  }
  .structured-translation-collection {
    background: color-mix(in srgb, currentColor 4%, transparent);
    border-radius: var(--cms-admin-radius-small);
    display: grid;
    gap: 0.65rem;
    padding: 0.75rem;
  }
  .structured-translation-collection header > div,
  .structured-translation-surface > header > div,
  .translation-unit > header > div:first-child {
    display: grid;
    gap: 0.2rem;
  }
  .structured-translation-collection ol {
    display: grid;
    gap: 0.35rem;
    list-style: decimal;
    margin: 0;
    padding-left: 1.5rem;
  }
  .structured-translation-collection li > div {
    display: flex;
    gap: 0.35rem;
  }
  .structured-translation-collection button,
  .structured-translation-collection :global(svg) {
    height: 2rem;
    min-width: 2rem;
  }
  .structured-translation-collection :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  pre {
    max-width: 100%;
    overflow: auto;
    white-space: pre-wrap;
  }
</style>
