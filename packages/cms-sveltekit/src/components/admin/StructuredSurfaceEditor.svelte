<script lang="ts">
  import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/svelte';
  import type {
    EditableCollectionFieldDefinition,
    EditableFieldDefinition,
    EditableSurfaceDefinition,
    StructuredContentPayload,
    StructuredContentValidationIssue
  } from '@carlinacms/core/editable-surfaces';
  import type { SiteLocale } from '@carlinacms/core/content-types';
  import {
    addStructuredCollectionItem,
    editableFieldRoleWritable,
    editableFieldWritable,
    moveStructuredCollectionItem,
    removeStructuredCollectionItem,
    structuredCollectionItems,
    structuredEditorValue,
    structuredVisibilityPath,
    updateStructuredEditorValue,
    updateStructuredVisibility,
    type StructuredEditorRole
  } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import {
    issueFieldLabel,
    placeIssues,
    structuredFieldAnchor,
    structuredSurfaceAnchor,
    type IssueFieldWording
  } from '@carlinacms/sveltekit/editor/editor-issues';
  import {
    serverCode,
    serverTextParts
  } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
  import StructuredFieldControl from './StructuredFieldControl.svelte';
  import { structuredContentText } from './structured-content.text';

  const t = useInterfaceText(structuredContentText);
  const serverText = useServerText();
  const format = useInterfaceFormat();

  const {
    surfaces: declaredSurfaces,
    value,
    role = 'editor',
    locale = 'en',
    sourceLocale = locale,
    locales = [],
    compact = false,
    issues = [],
    onchange
  }: {
    surfaces: readonly EditableSurfaceDefinition[];
    value?: StructuredContentPayload;
    role?: StructuredEditorRole;
    locale?: string;
    sourceLocale?: string;
    locales?: SiteLocale[];
    compact?: boolean;
    /** Issues from the last refused save, shown beside their fields. */
    issues?: readonly StructuredContentValidationIssue[];
    onchange: (value: StructuredContentPayload) => void;
  } = $props();

  const surfaces = $derived(
    localizeSiteLabels(declaredSurfaces, format.language)
  );
  const instanceId = $props.id();
  // Every place an issue can be shown, from the surface down to one field of
  // one collection item. An issue is shown at the most specific of them.
  const anchors = $derived(
    surfaces.flatMap((surface) => [
      structuredSurfaceAnchor(surface.id),
      ...surface.fields.flatMap((field) => [
        structuredFieldAnchor(surface.id, field.path),
        ...(field.kind === 'collection'
          ? structuredCollectionItems(value, surface.id, field.path).flatMap(
              (item) =>
                field.fields.map((itemField) =>
                  structuredFieldAnchor(surface.id, itemField.path, {
                    collectionPath: field.path,
                    itemId: item.id
                  })
                )
            )
          : [])
      ])
    ])
  );
  // The label each field anchor shows, so an issue shown there names its
  // field in the interface language rather than the server's default.
  const anchorWording = $derived(
    new Map<string, IssueFieldWording>(
      surfaces.flatMap((surface) =>
        surface.fields.flatMap((field) => [
          [
            structuredFieldAnchor(surface.id, field.path),
            field.kind === 'collection'
              ? {
                  label: field.label,
                  itemLabel: field.itemLabel,
                  itemFields: field.fields
                }
              : { label: field.label }
          ] as const,
          ...(field.kind === 'collection'
            ? structuredCollectionItems(value, surface.id, field.path).flatMap(
                (item) =>
                  field.fields.map(
                    (itemField) =>
                      [
                        structuredFieldAnchor(surface.id, itemField.path, {
                          collectionPath: field.path,
                          itemId: item.id
                        }),
                        { label: itemField.label }
                      ] as const
                  )
              )
            : [])
        ])
      )
    )
  );
  const issueText = (
    issue: StructuredContentValidationIssue,
    anchor?: string
  ) => {
    const params = serverTextParts(issue).params;
    const wording =
      anchor === undefined ? undefined : anchorWording.get(anchor);
    const label =
      anchor && wording
        ? issueFieldLabel(issue.path, anchor, wording)
        : undefined;
    return serverText({
      message: issue.message,
      code: serverCode('content', issue.code),
      params:
        label && params?.label !== undefined ? { ...params, label } : params
    });
  };
  const placement = $derived(placeIssues(issues, anchors));
  const messageIds = $derived(
    new Map(anchors.map((anchor, index) => [anchor, `${instanceId}-${index}`]))
  );
  const issuesAt = (anchor: string) => placement.placed.get(anchor) ?? [];
  const describedBy = (anchor: string) =>
    issuesAt(anchor).length ? messageIds.get(anchor) : undefined;

  const visible = (surface: EditableSurfaceDefinition, path: string) =>
    value?.surfaces[surface.id]?.visibility?.[path] !== false;
  const changeField = (
    surface: EditableSurfaceDefinition,
    field: Exclude<EditableFieldDefinition, EditableCollectionFieldDefinition>,
    nextValue: unknown,
    item?: {
      collection: EditableCollectionFieldDefinition;
      itemId: string;
    }
  ) =>
    onchange(
      updateStructuredEditorValue(value, surface, field, nextValue, item)
    );
  const changeVisibility = (
    surface: EditableSurfaceDefinition,
    path: string,
    nextVisible: boolean
  ) => onchange(updateStructuredVisibility(value, surface, path, nextVisible));
  const moveItem = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition,
    itemId: string,
    direction: -1 | 1
  ) =>
    onchange(
      moveStructuredCollectionItem(value, surface, field, itemId, direction)
    );
  const addItem = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition
  ) => onchange(addStructuredCollectionItem(value, surface, field));
  const removeItem = (
    surface: EditableSurfaceDefinition,
    field: EditableCollectionFieldDefinition,
    itemId: string
  ) => onchange(removeStructuredCollectionItem(value, surface, field, itemId));
</script>

{#snippet issueMessages(anchor: string)}
  {const found = $derived(issuesAt(anchor))}
  {#if found.length}
    <div class="structured-issues" id={messageIds.get(anchor)}>
      {#each found as issue, index (index)}
        <p class={{ 'structured-issue-warning': issue.severity === 'warning' }}>
          {issueText(issue, anchor)}
        </p>
      {/each}
    </div>
  {/if}
{/snippet}

<div
  class={[
    'structured-surface-editor',
    { 'structured-surface-editor-compact': compact }
  ]}
  lang={format.language}
>
  {#if placement.unplaced.length}
    <div class="structured-issues">
      {#each placement.unplaced as issue, index (index)}
        <p class={{ 'structured-issue-warning': issue.severity === 'warning' }}>
          {issueText(issue)}
        </p>
      {/each}
    </div>
  {/if}
  {#each surfaces as surface (surface.id)}
    <section
      class="structured-surface"
      data-editable-surface={surface.id}
      data-editor-field={structuredSurfaceAnchor(surface.id)}
    >
      <header>
        <div>
          <h3>{surface.label}</h3>
          <p>{surface.description}</p>
        </div>
      </header>
      {@render issueMessages(structuredSurfaceAnchor(surface.id))}
      <div class="structured-fields">
        {#each surface.fields as field (field.path)}
          {#if field.kind === 'collection'}
            {const items = $derived(
              structuredCollectionItems(value, surface.id, field.path)
            )}
            {const structureWritable = $derived(
              editableFieldRoleWritable(field, role)
            )}
            {const collectionAnchor = $derived(
              structuredFieldAnchor(surface.id, field.path)
            )}
            <fieldset
              class={[
                'structured-collection',
                { 'structured-invalid': issuesAt(collectionAnchor).length > 0 }
              ]}
              data-editor-field={collectionAnchor}
              aria-describedby={describedBy(collectionAnchor)}
            >
              <legend>
                <span>{field.label}</span>
                <small>
                  {t('itemCount', {
                    count: items.length,
                    label: field.itemLabel
                  })}
                </small>
              </legend>
              {#if field.description}
                <p class="field-help">{field.description}</p>
              {/if}
              {@render issueMessages(collectionAnchor)}
              {#if field.capabilities.visibility && structureWritable}
                <label class="check-field">
                  <input
                    type="checkbox"
                    checked={visible(surface, field.path)}
                    onchange={(event) =>
                      changeVisibility(
                        surface,
                        field.path,
                        event.currentTarget.checked
                      )}
                  />
                  <span>{t('showCollection')}</span>
                </label>
              {/if}
              <div class="structured-collection-items">
                {#each items as item, index (item.id)}
                  <article class="structured-collection-item">
                    <header>
                      <div>
                        <strong>
                          {t('collectionItemHeading', {
                            label: field.itemLabel,
                            number: index + 1
                          })}
                        </strong>
                      </div>
                      {#if structureWritable}
                        <div class="structured-item-actions">
                          {#if field.capabilities.order}
                            <button
                              type="button"
                              disabled={index === 0}
                              title={t('moveItemUp', {
                                label: field.itemLabel
                              })}
                              onclick={() =>
                                moveItem(surface, field, item.id, -1)}
                            >
                              <ArrowUp aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={index === items.length - 1}
                              title={t('moveItemDown', {
                                label: field.itemLabel
                              })}
                              onclick={() =>
                                moveItem(surface, field, item.id, 1)}
                            >
                              <ArrowDown aria-hidden="true" />
                            </button>
                          {/if}
                          {#if field.capabilities.count}
                            <button
                              class="danger"
                              type="button"
                              disabled={field.minItems !== undefined &&
                                items.length <= field.minItems}
                              title={t('removeItem', {
                                label: field.itemLabel
                              })}
                              onclick={() =>
                                removeItem(surface, field, item.id)}
                            >
                              <Trash2 aria-hidden="true" />
                            </button>
                          {/if}
                        </div>
                      {/if}
                    </header>
                    <div class="structured-item-fields">
                      {#each field.fields as itemField (itemField.path)}
                        {const visibilityPath = $derived(
                          structuredVisibilityPath(itemField.path, {
                            collectionPath: field.path,
                            itemId: item.id
                          })
                        )}
                        {const itemAnchor = $derived(
                          structuredFieldAnchor(surface.id, itemField.path, {
                            collectionPath: field.path,
                            itemId: item.id
                          })
                        )}
                        <div
                          class={[
                            'structured-field',
                            {
                              'structured-invalid':
                                issuesAt(itemAnchor).length > 0
                            }
                          ]}
                          data-editor-field={itemAnchor}
                        >
                          <div class="structured-field-heading">
                            <span class="structured-field-label">
                              {itemField.label}
                            </span>
                            {#if itemField.capabilities.visibility && editableFieldRoleWritable(itemField, role)}
                              <label class="structured-visibility">
                                <input
                                  type="checkbox"
                                  checked={visible(surface, visibilityPath)}
                                  onchange={(event) =>
                                    changeVisibility(
                                      surface,
                                      visibilityPath,
                                      event.currentTarget.checked
                                    )}
                                />
                                <span>{t('visible')}</span>
                              </label>
                            {/if}
                          </div>
                          {#if itemField.description}
                            <p class="field-help">{itemField.description}</p>
                          {/if}
                          {@render issueMessages(itemAnchor)}
                          <StructuredFieldControl
                            definition={itemField}
                            value={structuredEditorValue(
                              value,
                              surface.id,
                              itemField.path,
                              {
                                collectionPath: field.path,
                                itemId: item.id
                              }
                            )}
                            disabled={!editableFieldWritable(itemField, role)}
                            {locale}
                            {sourceLocale}
                            {locales}
                            {compact}
                            issues={issuesAt(itemAnchor)}
                            describedBy={describedBy(itemAnchor)}
                            onchange={(nextValue) =>
                              changeField(surface, itemField, nextValue, {
                                collection: field,
                                itemId: item.id
                              })}
                          />
                        </div>
                      {/each}
                    </div>
                  </article>
                {/each}
              </div>
              {#if field.capabilities.count && structureWritable}
                <button
                  class="button-secondary structured-add-item"
                  type="button"
                  disabled={field.maxItems !== undefined &&
                    items.length >= field.maxItems}
                  onclick={() => addItem(surface, field)}
                >
                  <Plus aria-hidden="true" />
                  {t('addItem', { label: field.itemLabel })}
                </button>
              {/if}
            </fieldset>
          {:else}
            {const fieldAnchor = $derived(
              structuredFieldAnchor(surface.id, field.path)
            )}
            <div
              class={[
                'structured-field',
                { 'structured-invalid': issuesAt(fieldAnchor).length > 0 }
              ]}
              data-editor-field={fieldAnchor}
            >
              <div class="structured-field-heading">
                <span class="structured-field-label">
                  {field.label}
                </span>
                {#if field.capabilities.visibility && editableFieldRoleWritable(field, role)}
                  <label class="structured-visibility">
                    <input
                      type="checkbox"
                      checked={visible(surface, field.path)}
                      onchange={(event) =>
                        changeVisibility(
                          surface,
                          field.path,
                          event.currentTarget.checked
                        )}
                    />
                    <span>{t('visible')}</span>
                  </label>
                {/if}
              </div>
              {#if field.description}
                <p class="field-help">{field.description}</p>
              {/if}
              {@render issueMessages(fieldAnchor)}
              <StructuredFieldControl
                definition={field}
                value={structuredEditorValue(value, surface.id, field.path)}
                disabled={!editableFieldWritable(field, role)}
                {locale}
                {sourceLocale}
                {locales}
                {compact}
                issues={issuesAt(fieldAnchor)}
                describedBy={describedBy(fieldAnchor)}
                onchange={(nextValue) => changeField(surface, field, nextValue)}
              />
            </div>
          {/if}
        {/each}
      </div>
    </section>
  {/each}
</div>

<style>
  .structured-surface-editor,
  .structured-fields,
  .structured-item-fields,
  .structured-collection-items {
    display: grid;
    gap: 1rem;
  }
  .structured-surface {
    border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
    border-radius: var(--cms-admin-radius-small);
    display: grid;
    gap: 1rem;
    padding: 1rem;
  }
  .structured-surface > header,
  .structured-collection-item > header,
  .structured-field-heading,
  .structured-item-actions {
    align-items: center;
    display: flex;
    gap: 0.75rem;
    justify-content: space-between;
  }
  .structured-surface h3,
  .structured-surface p {
    margin: 0;
  }
  .structured-collection legend small {
    font-size: 0.8125rem;
    opacity: 0.66;
  }
  .structured-field {
    display: grid;
    gap: 0.45rem;
  }
  .structured-field-label {
    font-weight: 600;
  }
  .structured-visibility {
    align-items: center;
    display: flex;
    font-size: 0.8125rem;
    gap: 0.35rem;
  }
  .structured-collection {
    border: 0;
    display: grid;
    gap: 0.8rem;
    margin: 0;
    padding: 0;
  }
  .structured-collection legend {
    align-items: baseline;
    display: flex;
    font-weight: 600;
    gap: 0.6rem;
    padding: 0;
  }
  .structured-collection-item {
    background: color-mix(in srgb, currentColor 4%, transparent);
    border: 1px solid color-mix(in srgb, currentColor 13%, transparent);
    border-radius: var(--cms-admin-radius-small);
    display: grid;
    gap: 0.85rem;
    padding: 0.85rem;
  }
  .structured-collection-item > header > div:first-child {
    display: grid;
    gap: 0.15rem;
  }
  .structured-item-actions button {
    align-items: center;
    display: inline-flex;
    justify-content: center;
    min-height: 2rem;
    min-width: 2rem;
  }
  .structured-item-actions :global(svg),
  .structured-add-item :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  .structured-surface-editor-compact .structured-surface {
    padding: 0.75rem;
  }
  .structured-issues {
    color: var(--cms-admin-danger, #a32638);
    display: grid;
    font-size: 0.85rem;
    font-weight: 650;
    gap: 0.2rem;
  }
  .structured-issues p {
    margin: 0;
  }
  .structured-issues .structured-issue-warning {
    color: var(--cms-admin-warning, #926200);
  }
  .structured-invalid {
    border-left: 3px solid var(--cms-admin-danger, #a32638);
    padding-left: 0.75rem;
  }
</style>
