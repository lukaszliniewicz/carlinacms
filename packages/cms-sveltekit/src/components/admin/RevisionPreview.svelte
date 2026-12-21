<script lang="ts">
  import type { PageContent } from '@carlinacms/core/content-types';
  import type {
    EditableCollectionItemFieldDefinition,
    EditableFieldDefinition,
    EditableSurfaceDefinition
  } from '@carlinacms/core/editable-surfaces';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import ContentRenderer from '../ContentRenderer.svelte';
  import { revisionsText } from './revisions.text';

  const t = useInterfaceText(revisionsText);
  const defaultLabel = useDefaultLabel();
  const format = useInterfaceFormat();

  /**
   * A published version's content, read rather than laid out: the page's
   * own fields, then each surface's, with what this version changed marked.
   */
  const {
    snapshot,
    changes = [],
    surfaces = []
  }: {
    snapshot: PageContent;
    /** What this version changed from the one before it. */
    changes?: readonly { key: string; label: string }[];
    /** Field labels and order; without them, keys are shown as words. */
    surfaces?: readonly EditableSurfaceDefinition[];
  } = $props();

  const changed = $derived(new Set(changes.map((change) => change.key)));

  type Row = {
    key: string;
    label: string;
    value: unknown;
    kind?: string;
    hidden?: boolean;
    fields?: readonly EditableCollectionItemFieldDefinition[];
  };

  const words = (key: string) => {
    const spaced = key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[._-]+/g, ' ')
      .trim()
      .toLowerCase();
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  };

  const valueAt = (values: unknown, path: string) =>
    path
      .split('.')
      .reduce<unknown>(
        (current, segment) =>
          current && typeof current === 'object'
            ? (current as Record<string, unknown>)[segment]
            : undefined,
        values
      );

  const surfaceSections = $derived(
    Object.entries(snapshot.structuredContent?.surfaces ?? {}).map(
      ([surfaceId, content]) => {
        const definition = surfaces.find((surface) => surface.id === surfaceId);
        const visibility = content.visibility ?? {};
        const rows: Row[] = definition
          ? definition.fields.map((field: EditableFieldDefinition) => ({
              key: `surface:${surfaceId}:${field.path}`,
              label: field.label,
              value: valueAt(content.values, field.path),
              kind: field.kind,
              hidden: visibility[field.path] === false,
              fields: field.kind === 'collection' ? field.fields : undefined
            }))
          : Object.entries(content.values ?? {}).map(([path, value]) => ({
              key: `surface:${surfaceId}:${path}`,
              label: words(path),
              value,
              hidden: visibility[path] === false
            }));
        return {
          id: surfaceId,
          label: definition?.label ?? words(surfaceId),
          rows
        };
      }
    )
  );

  const searchRows = $derived(
    (
      [
        [t('searchTitle'), snapshot.seo?.title],
        [t('searchDescription'), snapshot.seo?.description],
        [t('titleWhenShared'), snapshot.seo?.socialTitle],
        [t('descriptionWhenShared'), snapshot.seo?.socialDescription]
      ] as [string, string | undefined][]
    ).flatMap(([label, value]) => (value?.trim() ? [{ label, value }] : []))
  );

  /**
   * Without a definition a string may be rich text: show what it reads as.
   * A parsed document is inert, so nothing in it loads or runs.
   */
  const readable = (value: string, kind?: string) =>
    kind === undefined &&
    /<[a-z!/]/i.test(value) &&
    typeof DOMParser !== 'undefined'
      ? (new DOMParser().parseFromString(value, 'text/html').body.textContent ??
        '')
      : value;
  const mediaSource = (value: Record<string, unknown>) =>
    typeof value.mediaId === 'string' && value.mediaId
      ? `/media/${encodeURIComponent(value.mediaId)}`
      : undefined;
</script>

{#snippet changedMark(key: string)}
  {#if changed.has(key)}<span class="revision-preview-changed">
      {t('changed')}
    </span>{/if}
{/snippet}

<!-- Only a field defined as rich text is HTML: the server sanitises those
     on save. Any other string is text, whatever it contains. -->
{#snippet showValue(
  value: unknown,
  fields?: readonly EditableCollectionItemFieldDefinition[],
  kind?: string
)}
  {#if value === undefined || value === null || value === ''}
    <span class="revision-preview-empty">{t('empty')}</span>
  {:else if typeof value === 'string'}
    {#if kind === 'rich-text'}<div class="revision-preview-rich">
        <ContentRenderer html={value} />
      </div>{:else}<span class="revision-preview-text">
        {readable(value, kind)}
      </span>{/if}
  {:else if typeof value === 'boolean'}
    {value ? t('yes') : t('no')}
  {:else if typeof value === 'number'}
    {value}
  {:else if Array.isArray(value)}
    {#if value.length}
      <ol class="revision-preview-items">
        {#each value as item, index (index)}
          <li>{@render showValue(item, fields)}</li>
        {/each}
      </ol>
    {:else}<span class="revision-preview-empty">{t('noItems')}</span>{/if}
  {:else if typeof value === 'object'}
    {const record = $derived(value as Record<string, unknown>)}
    {#if 'mediaId' in record}
      {const source = $derived(mediaSource(record))}
      {#if source}<img
          class="revision-preview-image"
          src={source}
          alt={record.decorative ? '' : String(record.alt ?? '')}
        />{:else}<span class="revision-preview-empty">{t('noImage')}</span>{/if}
    {:else if 'href' in record}
      <span class="revision-preview-text">
        {String(record.label ?? '') || String(record.href)}
        <span class="revision-preview-muted">→ {String(record.href)}</span>
      </span>
    {:else}
      <dl class="revision-preview-fields">
        {#if fields}
          {#each fields as field (field.path)}
            <dt>{field.label}</dt>
            <dd>
              {@render showValue(
                valueAt(record, field.path),
                undefined,
                field.kind
              )}
            </dd>
          {/each}
        {:else}
          {#each Object.entries(record).filter(([key]) => key !== 'id') as [key, entry] (key)}
            <dt>{words(key)}</dt>
            <dd>{@render showValue(entry)}</dd>
          {/each}
        {/if}
      </dl>
    {/if}
  {/if}
{/snippet}

<article class="revision-preview" lang={snapshot.locale}>
  {#if changes.length}
    <p class="revision-preview-summary">
      <strong>{t('changedInThisVersion')}</strong>
      {format.list(
        changes.map((change) =>
          defaultLabel(`revision.${change.key}`, change.label)
        )
      )}
    </p>
  {/if}

  <header class="revision-preview-page">
    {#if snapshot.eyebrow}<p class="revision-preview-eyebrow">
        {snapshot.eyebrow}{@render changedMark('eyebrow')}
      </p>{/if}
    <h3>{snapshot.h1}{@render changedMark('heading')}</h3>
    {#if snapshot.introduction}<p class="revision-preview-introduction">
        {snapshot.introduction}{@render changedMark('introduction')}
      </p>{/if}
  </header>

  {#if snapshot.hero}
    <figure class="revision-preview-hero">
      <img
        src={snapshot.hero}
        alt={snapshot.heroDecorative ? '' : (snapshot.heroAlt ?? '')}
      />
      {#if changed.has('hero')}<figcaption>
          {@render changedMark('hero')}
        </figcaption>{/if}
    </figure>
  {/if}

  {#if snapshot.bodyHtml?.trim()}
    <section class="revision-preview-section">
      <h4>{t('body')}{@render changedMark('body')}</h4>
      <div class="revision-preview-rich">
        <ContentRenderer html={snapshot.bodyHtml} />
      </div>
    </section>
  {/if}

  {#each surfaceSections as section (section.id)}
    {#if section.rows.length}
      <section class="revision-preview-section">
        <h4>{section.label}</h4>
        <dl class="revision-preview-fields">
          {#each section.rows as row (row.key)}
            <dt>
              {row.label}{@render changedMark(row.key)}
              {#if row.hidden}<span class="revision-preview-muted">
                  {t('hiddenOnPage')}
                </span>{/if}
            </dt>
            <dd>{@render showValue(row.value, row.fields, row.kind)}</dd>
          {/each}
        </dl>
      </section>
    {/if}
  {/each}

  {#if searchRows.length}
    <section class="revision-preview-section">
      <h4>
        {t('searchAndSharing')}{@render changedMark(
          'search'
        )}{#if !changed.has('search')}{@render changedMark('social')}{/if}
      </h4>
      <dl class="revision-preview-fields">
        {#each searchRows as row (row.label)}
          <dt>{row.label}</dt>
          <dd><span class="revision-preview-text">{row.value}</span></dd>
        {/each}
      </dl>
    </section>
  {/if}
</article>

<style>
  .revision-preview {
    display: grid;
    gap: 1.25rem;
    color: var(--cms-admin-ink);
    font: 0.95rem / 1.5 var(--cms-admin-font);
  }

  .revision-preview-summary {
    margin: 0;
    padding: 0.6rem 0.8rem;
    border-left: 4px solid var(--cms-admin-link);
    border-radius: var(--cms-admin-radius-small);
    background: var(--cms-admin-subtle);
  }

  .revision-preview-page {
    display: grid;
    gap: 0.35rem;
  }

  .revision-preview-page h3 {
    margin: 0;
    font: 750 1.6rem / 1.2 var(--cms-admin-heading-font, inherit);
  }

  .revision-preview-eyebrow {
    margin: 0;
    color: var(--cms-admin-muted);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .revision-preview-introduction {
    margin: 0;
    font-size: 1.05rem;
  }

  .revision-preview-hero {
    display: grid;
    gap: 0.4rem;
    margin: 0;
  }

  .revision-preview-hero img,
  .revision-preview-image {
    max-inline-size: 100%;
    max-block-size: 16rem;
    border-radius: var(--cms-admin-radius-small);
    object-fit: cover;
  }

  .revision-preview-image {
    max-block-size: 8rem;
  }

  .revision-preview-section {
    display: grid;
    gap: 0.6rem;
    padding-block-start: 1rem;
    border-top: 1px solid var(--cms-admin-line);
  }

  .revision-preview-section h4 {
    margin: 0;
    font-size: 1rem;
  }

  .revision-preview-fields {
    display: grid;
    grid-template-columns: minmax(8rem, 14rem) minmax(0, 1fr);
    gap: 0.5rem 1rem;
    margin: 0;
  }

  .revision-preview-fields dt {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem;
    color: var(--cms-admin-muted);
    font-weight: 650;
  }

  .revision-preview-fields dd {
    min-inline-size: 0;
    margin: 0;
  }

  .revision-preview-items {
    display: grid;
    gap: 0.75rem;
    margin: 0;
    padding-inline-start: 1.25rem;
  }

  .revision-preview-items .revision-preview-fields {
    grid-template-columns: minmax(6rem, 10rem) minmax(0, 1fr);
  }

  .revision-preview-text {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .revision-preview-rich :global(> :first-child) {
    margin-block-start: 0;
  }

  .revision-preview-rich :global(> :last-child) {
    margin-block-end: 0;
  }

  .revision-preview-rich :global(img) {
    max-inline-size: 100%;
    height: auto;
  }

  .revision-preview-empty,
  .revision-preview-muted {
    color: var(--cms-admin-muted);
    font-size: 0.85rem;
    font-weight: 500;
  }

  .revision-preview-changed {
    display: inline-block;
    margin-inline-start: 0.5rem;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    color: var(--cms-admin-primary-contrast);
    background: var(--cms-admin-primary);
    font: 700 0.7rem / 1.4 var(--cms-admin-font);
    letter-spacing: normal;
    text-transform: none;
    vertical-align: middle;
  }

  @media (max-width: 40rem) {
    .revision-preview-fields,
    .revision-preview-items .revision-preview-fields {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
