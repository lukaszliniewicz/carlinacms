<script lang="ts">
  import { X } from '@lucide/svelte';
  import { onMount, type Snippet } from 'svelte';
  import type { EditableCollectionFieldDefinition } from '@carlinacms/core/editable-surfaces';
  import { structuredCollectionItems } from '@carlinacms/sveltekit/editor/structured-surfaces';
  import StructuredCollectionControls from '../admin/StructuredCollectionControls.svelte';
  import StructuredInlineField from '../admin/StructuredInlineField.svelte';
  import type { EditableAddress, EditableMediaValue } from './context';
  import {
    markFieldPanel,
    useEditDraft,
    type UnplacedFields
  } from './edit-draft.svelte';
  import { collectionItemTitle } from './collection-item-title';
  import FieldIssues from './FieldIssues.svelte';
  import MediaControl from './MediaControl.svelte';
  import RichTextControl from './RichTextControl.svelte';
  import SearchPanel from '../page-panels/SearchPanel.svelte';
  import SharingPanel from '../page-panels/SharingPanel.svelte';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { editingText } from './editing.text';

  /**
   * Declared fields the page's layout does not show. They are saved with the
   * page; the site decides where, or whether, they appear.
   */
  const { fields, onclose }: { fields: UnplacedFields; onclose: () => void } =
    $props();

  const draft = useEditDraft();
  const t = useInterfaceText(editingText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  markFieldPanel();
  const uid = $props.id();
  let panel = $state<HTMLElement>();

  onMount(() => panel?.focus());

  const resolved = (address: EditableAddress) => draft.resolve(address);
  const issuesAt = (address: EditableAddress) => {
    const field = resolved(address);
    return field ? draft.issues(field) : [];
  };
  const anchorAt = (address: EditableAddress) => resolved(address)?.anchor;
  const items = (
    surfaceId: string,
    collection: EditableCollectionFieldDefinition
  ) => structuredCollectionItems(draft.structured, surfaceId, collection.path);
  const itemHeading = (
    collection: EditableCollectionFieldDefinition,
    item: Record<string, unknown>,
    index: number
  ) => {
    const title = collectionItemTitle(collection, item);
    const values = { label: collection.itemLabel, number: index + 1 };
    return title
      ? t('itemHeadingNamed', { ...values, title })
      : t('itemHeading', values);
  };
  const settingsIssues = (key: string) => draft.issuesAt(key);
  const settingsFallbacks = $derived({
    h1: draft.h1,
    introduction: draft.introduction,
    heroAlt: draft.hero.alt,
    seoTitle: draft.settings.seoTitle,
    metaDescription: draft.settings.metaDescription
  });
  const settingsMedia = $derived({
    locale: draft.locale,
    sourceLocale: draft.sourceLocale,
    locales: draft.locales,
    // The panel is narrow: the library opens in a dialog of its own.
    picker: 'dialog' as const
  });
  const write = (address: EditableAddress, value: string) => {
    const field = resolved(address);
    if (field?.kind === 'page') draft.write(field, value);
  };
</script>

{#snippet preview(media: EditableMediaValue, controls: Snippet | undefined)}
  <span class="cms-edit-panel-media">
    <img
      class="cms-edit-panel-preview"
      src={media.src}
      alt={media.alt ?? ''}
      style:object-position={`${media.focalX ?? 50}% ${media.focalY ?? 50}%`}
    />{@render controls?.()}
  </span>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape closes the panel from anywhere inside it) -->
<aside
  bind:this={panel}
  class="cms-edit-panel"
  data-cms-ui
  lang={format.language}
  aria-labelledby={`${uid}-title`}
  tabindex="-1"
  onkeydown={(event) => {
    // A dialog opened from the panel closes on its own Escape, not the panel.
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('dialog'))
      return;
    onclose();
  }}
>
  <header class="cms-edit-panel-header">
    <div>
      <h2 id={`${uid}-title`}>{t('moreFields')}</h2>
      <p>
        {t('moreFieldsDescription')}
      </p>
    </div>
    <button type="button" class="cms-edit-panel-close" onclick={onclose}>
      <X aria-hidden="true" /><span class="visually-hidden">
        {common('close')}
      </span>
    </button>
  </header>

  {#each fields.page as field (field)}
    {const address = $derived({ field })}
    {#if field === 'heading' || field === 'introduction' || field === 'eyebrow'}
      <div class="field" data-editor-field={anchorAt(address)}>
        <label for={`${uid}-${field}`}>
          {field === 'heading'
            ? t('pageHeading')
            : field === 'eyebrow'
              ? t('labelAboveHeading')
              : t('introduction')}
        </label>
        <FieldIssues id={`${uid}-${field}-issues`} issues={issuesAt(address)} />
        {#if field === 'heading' || field === 'eyebrow'}
          <input
            id={`${uid}-${field}`}
            value={field === 'heading' ? draft.h1 : draft.eyebrow}
            oninput={(event) => write(address, event.currentTarget.value)}
          />
        {:else}
          <textarea
            id={`${uid}-${field}`}
            rows="4"
            value={draft.introduction}
            oninput={(event) => write(address, event.currentTarget.value)}
          ></textarea>
        {/if}
      </div>
    {:else if field === 'hero'}
      <div class="field">
        <span class="cms-edit-panel-label">{t('heroImage')}</span>
        <MediaControl {address} children={preview} />
      </div>
    {:else}
      <div class="field">
        <span class="cms-edit-panel-label">{t('pageContent')}</span>
        <RichTextControl {address} value={draft.bodyHtml} />
      </div>
    {/if}
  {/each}

  {#each fields.surfaces as entry (entry.surface.id)}
    {const surface = $derived(entry.surface)}
    <section class="cms-edit-panel-section">
      <h3>{surface.label}</h3>
      {#each entry.fields as definition (definition.path)}
        {#if definition.kind === 'collection'}
          <fieldset
            class="cms-edit-panel-collection"
            data-editor-field={anchorAt({
              field: definition.path,
              surface: surface.id
            })}
          >
            <legend>{definition.label}</legend>
            <FieldIssues
              id={`${uid}-${surface.id}-${definition.path}-issues`}
              issues={issuesAt({ field: definition.path, surface: surface.id })}
            />
            {#each items(surface.id, definition) as item, index (item.id)}
              <div class="cms-edit-panel-item">
                <div class="cms-edit-panel-item-header">
                  <strong>{itemHeading(definition, item, index)}</strong>
                  <StructuredCollectionControls
                    {surface}
                    collection={definition}
                    value={draft.structured}
                    role={draft.role}
                    itemId={item.id}
                    onchange={(next, change) =>
                      draft.changeCollection(next, change)}
                  />
                </div>
                {#each definition.fields as itemField (itemField.path)}
                  {const address = $derived({
                    field: itemField.path,
                    surface: surface.id,
                    item: { collection: definition.path, id: item.id }
                  })}
                  <div data-editor-field={anchorAt(address)}>
                    <StructuredInlineField
                      {surface}
                      path={itemField.path}
                      collectionPath={definition.path}
                      itemId={item.id}
                      value={draft.structured}
                      role={draft.role}
                      locale={draft.locale}
                      sourceLocale={draft.sourceLocale}
                      locales={[...draft.locales]}
                      onchange={(next) => draft.replaceStructured(next)}
                    />
                    <FieldIssues
                      id={`${uid}-${surface.id}-${definition.path}-${item.id}-${itemField.path}-issues`}
                      issues={issuesAt(address)}
                    />
                  </div>
                {/each}
              </div>
            {/each}
            <StructuredCollectionControls
              {surface}
              collection={definition}
              value={draft.structured}
              role={draft.role}
              onchange={(next, change) => draft.changeCollection(next, change)}
            />
          </fieldset>
        {:else}
          {const address = $derived({
            field: definition.path,
            surface: surface.id
          })}
          <div data-editor-field={anchorAt(address)}>
            <StructuredInlineField
              {surface}
              path={definition.path}
              value={draft.structured}
              role={draft.role}
              locale={draft.locale}
              sourceLocale={draft.sourceLocale}
              locales={[...draft.locales]}
              onchange={(next) => draft.replaceStructured(next)}
            />
            <FieldIssues
              id={`${uid}-${surface.id}-${definition.path}-issues`}
              issues={issuesAt(address)}
            />
          </div>
        {/if}
      {/each}
      {#each entry.itemFields as group (group.collection.path)}
        <fieldset class="cms-edit-panel-collection">
          <legend>{group.collection.label}</legend>
          {#each items(surface.id, group.collection) as item, index (item.id)}
            <div class="cms-edit-panel-item">
              <strong>{itemHeading(group.collection, item, index)}</strong>
              {#each group.fields as itemField (itemField.path)}
                {const address = $derived({
                  field: itemField.path,
                  surface: surface.id,
                  item: { collection: group.collection.path, id: item.id }
                })}
                <div data-editor-field={anchorAt(address)}>
                  <StructuredInlineField
                    {surface}
                    path={itemField.path}
                    collectionPath={group.collection.path}
                    itemId={item.id}
                    value={draft.structured}
                    role={draft.role}
                    locale={draft.locale}
                    sourceLocale={draft.sourceLocale}
                    locales={[...draft.locales]}
                    onchange={(next) => draft.replaceStructured(next)}
                  />
                  <FieldIssues
                    id={`${uid}-${surface.id}-${group.collection.path}-${item.id}-${itemField.path}-issues`}
                    issues={issuesAt(address)}
                  />
                </div>
              {/each}
            </div>
          {/each}
        </fieldset>
      {/each}
    </section>
  {/each}

  {#if fields.settings}
    <section class="cms-edit-panel-section" aria-labelledby={`${uid}-search`}>
      <h3 id={`${uid}-search`}>{t('searchResults')}</h3>
      <SearchPanel
        value={draft.settings}
        issues={settingsIssues}
        fallbacks={settingsFallbacks}
        address={draft.page.href ?? localizedPath(draft.page)}
        onchange={(change) => draft.changeSettings(change)}
      />
    </section>
    <section class="cms-edit-panel-section" aria-labelledby={`${uid}-sharing`}>
      <h3 id={`${uid}-sharing`}>{t('whenShared')}</h3>
      <SharingPanel
        value={draft.settings}
        issues={settingsIssues}
        fallbacks={settingsFallbacks}
        heroSrc={draft.hero.mediaId ? draft.hero.src : undefined}
        media={settingsMedia}
        onchange={(change) => draft.changeSettings(change)}
        onremove={() => draft.removeSocialImage()}
      />
    </section>
  {/if}
</aside>
