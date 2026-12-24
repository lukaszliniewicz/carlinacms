<script lang="ts">
  import StatusLabel from './StatusLabel.svelte';
  import { enhanceForm, type EnhanceSubmit } from '../../forms';
  import { untrack } from 'svelte';
  import { cmsPath } from '../../paths';
  import {
    ArrowLeft,
    ExternalLink,
    Languages,
    Save,
    Send
  } from '@lucide/svelte';
  import type {
    StructuredContentPayload,
    StructuredContentValidationIssue
  } from '@carlinacms/core/editable-surfaces';
  import {
    currentInterfaceLanguage,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
  import StructuredSurfaceEditor from './StructuredSurfaceEditor.svelte';
  import { collectionsText } from './collections.text';

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();

  const t = useInterfaceText(collectionsText);
  const serverText = useServerText();
  const format = useInterfaceFormat();

  const surface = $derived(
    localizeSiteLabels(data.collection.surface, currentInterfaceLanguage())
  );
  const labels = $derived(
    data.collection.labels?.[currentInterfaceLanguage()] ?? {
      label: data.collection.label,
      itemLabel: data.collection.itemLabel
    }
  );

  // The form edits a copy of the record; a refused save keeps the edits and
  // shows why, and a successful one takes the stored record back.
  const copy = (record: any) => ({
    values: structuredClone(record.values ?? {}),
    slug: record.slug ?? '',
    tags: (record.tags ?? []).join(', ')
  });
  let draft = $state(untrack(() => copy(data.record)));
  let issues = $state<readonly StructuredContentValidationIssue[]>([]);
  let message = $state<{ text: string; ok: boolean } | null>(null);
  let busy = $state(false);
  // Another record (a translation shares lock versions) or a newer version
  // of this one replaces the draft and its messages.
  const revision = (record: any) => `${record.id}:${record.lockVersion}`;
  let synced = untrack(() => revision(data.record));
  $effect(() => {
    const current = revision(data.record);
    if (current !== synced) {
      const sameRecord = current.split(':')[0] === synced.split(':')[0];
      synced = current;
      draft = copy(data.record);
      if (!sameRecord) {
        issues = [];
        message = null;
      }
    }
  });
  // The fields to send: a stored field the draft no longer holds (a removed
  // image, say) goes as null, which the update reads as a deletion.
  const valuesToSend = () => {
    const sent: Record<string, unknown> = { ...draft.values };
    for (const path of Object.keys(data.record.values ?? {}))
      if (sent[path] === undefined) sent[path] = null;
    return sent;
  };

  const payload = $derived<StructuredContentPayload>({
    formatVersion: 1,
    surfaces: {
      [surface.id]: {
        schemaVersion: data.record.schemaVersion,
        values: draft.values
      }
    }
  });
  // A new record exists once its first save creates it.
  const isNew = $derived(Boolean(data.isNew));
  const title = $derived(
    String(draft.values[data.collection.title] ?? '') ||
      data.record.title ||
      t('newRecord', {
        item:
          currentInterfaceLanguage() === 'de'
            ? labels.itemLabel
            : labels.itemLabel.toLocaleLowerCase(currentInterfaceLanguage())
      })
  );
  const localeName = (code: string) => {
    const name = format.languageName(code, 'standalone');
    return name === code
      ? (data.locales.find((locale: any) => locale.code === code)?.nativeName ??
          code)
      : name;
  };
  const missingLanguages = $derived(
    data.collection.localized && !data.record.sourceId
      ? data.locales.filter((locale: any) => !data.translations[locale.code])
      : []
  );
  const isTranslation = $derived(Boolean(data.record.sourceId));
  const sourceLocale = $derived(
    Object.entries(data.translations as Record<string, string>).find(
      ([, id]) => id === data.record.sourceId
    )?.[0]
  );
  const successText: Record<string, string> = {
    'collections.saved': 'saved',
    'collections.published': 'published',
    'collections.unpublished': 'unpublished'
  };
  const errorCount = $derived(
    new Set(
      issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.path)
    ).size
  );

  const submit = (confirmText?: string) =>
    (({ cancel, formData }) => {
      if (confirmText && !window.confirm(confirmText)) {
        cancel();
        return;
      }
      formData.set('values', JSON.stringify(valuesToSend()));
      busy = true;
      return async ({ result, update }) => {
        busy = false;
        if (result.type === 'failure') {
          const refused = result.data ?? {};
          issues = refused.issues ?? [];
          message = {
            ok: false,
            text: serverText({
              message: String(refused.message ?? ''),
              code: refused.code,
              params: refused.params
            })
          };
          return;
        }
        if (result.type === 'success') {
          issues = [];
          const key = successText[String(result.data?.code ?? '')];
          message = key ? { ok: true, text: t(key as 'saved') } : null;
        }
        await update({ reset: false });
      };
    }) satisfies EnhanceSubmit;
</script>

<svelte:head>
  <title
    >{t('recordPageTitle', {
      title,
      collection: labels.label,
      site: data.siteName
    })}</title
  >
</svelte:head>

<header class="admin-page-heading collection-record-heading">
  <div>
    <a
      class="collection-back"
      href={cmsPath(
        `/admin/collections/${data.collection.id}${data.collection.localized ? `?locale=${data.record.locale}` : ''}` as `/${string}`
      )}
    >
      <ArrowLeft aria-hidden="true" />{t('backToList', {
        collection: labels.label
      })}
    </a>
    <h1>{title}</h1>
    <p class="collection-record-state">
      {#if data.publication}
        <StatusLabel
          kind={data.record.status === 'published' ? 'published' : 'changed'}
        >
          {data.record.status === 'published'
            ? t('live')
            : t('liveWithChanges')}
        </StatusLabel>
        <span>
          {t('publishedOn', {
            date: format.date(data.publication.publishedAt, {
              dateStyle: 'medium'
            })
          })}
        </span>
        {#if data.publication.href}
          <a
            href={cmsPath(data.publication.href as `/${string}`)}
            target="_blank"
            rel="noopener"
          >
            {t('viewLive')}<ExternalLink aria-hidden="true" />
          </a>
        {/if}
      {:else}
        <StatusLabel kind="draft">{t('notPublished')}</StatusLabel>
      {/if}
      {#if data.collection.localized && data.locales.length > 1}
        <span class="plain-label">{localeName(data.record.locale)}</span>
      {/if}
    </p>
  </div>
</header>

{#if message}
  <div
    class={{ 'warning-summary': message.ok, 'error-summary': !message.ok }}
    role={message.ok ? 'status' : 'alert'}
  >
    {message.text}
  </div>
{/if}
{#if form?.message && !message}
  <div class="error-summary" role="alert">
    {serverText({
      message: form.message,
      code: form.code,
      params: form.params
    })}
  </div>
{/if}

<form
  method="POST"
  action="?/save"
  class="collection-record-form"
  {@attach enhanceForm(submit())}
>
  <input type="hidden" name="lockVersion" value={data.record.lockVersion} />
  <input type="hidden" name="values" value="" />

  <section class="editor-panel">
    <StructuredSurfaceEditor
      surfaces={[surface]}
      value={payload}
      role={data.isAdmin ? 'admin' : 'editor'}
      locale={data.record.locale}
      sourceLocale={sourceLocale ?? data.record.locale}
      locales={data.locales}
      {issues}
      onchange={(next) => {
        draft.values = {
          ...((next.surfaces[surface.id]?.values as Record<string, unknown>) ??
            {})
        };
      }}
    />
  </section>

  {#if data.collection.routed || data.collection.tags}
    <section class="editor-panel collection-record-meta-fields">
      {#if data.collection.routed}
        <label>
          {t('slug')}
          <input
            name="slug"
            bind:value={draft.slug}
            maxlength="180"
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            aria-describedby="collection-slug-help"
            aria-invalid={form?.field === 'slug' || undefined}
          />
          <small id="collection-slug-help">
            {t('slugHelp', { example: 'spring-update' })}
          </small>
        </label>
      {/if}
      {#if data.collection.tags}
        <label>
          {t('tags')}
          <input
            name="tags"
            bind:value={draft.tags}
            aria-describedby="collection-tags-help"
          />
          <small id="collection-tags-help">{t('tagsHelp')}</small>
        </label>
      {/if}
    </section>
  {/if}

  {#if isTranslation && (data.record.needsReview || data.record.translationStatus !== 'current')}
    <label class="checkbox-field">
      <input type="checkbox" name="markTranslationReviewed" value="true" />
      {t('markReviewed')}
    </label>
  {/if}

  <div class="collection-record-actions">
    {#if errorCount}
      <p class="error-summary" role="alert">
        {t('fixIssues', { count: errorCount })}
      </p>
    {/if}
    <button class="button-secondary" type="submit" disabled={busy}>
      <Save aria-hidden="true" />{t('saveDraft')}
    </button>
    {#if data.canPublish && !isNew}
      <button
        class="button-primary"
        type="submit"
        formaction="?/publish"
        disabled={busy}
      >
        <Send aria-hidden="true" />{t('publish')}
      </button>
    {/if}
  </div>
</form>

{#if !isNew && data.collection.localized && data.locales.length > 1}
  <section class="admin-section">
    <div class="section-title"><h2>{t('translations')}</h2></div>
    <ul class="collection-translations">
      {#each data.locales as locale (locale.code)}
        {const id = $derived(data.translations[locale.code])}
        {#if id && id !== data.record.id}
          <li>
            <a
              href={cmsPath(
                `/admin/collections/${data.collection.id}/${id}` as `/${string}`
              )}
            >
              {id === data.record.sourceId
                ? t('sourceRecord', { language: localeName(locale.code) })
                : localeName(locale.code)}
            </a>
          </li>
        {/if}
      {/each}
    </ul>
    {#each missingLanguages as locale (locale.code)}
      <form method="POST" action="?/translate" {@attach enhanceForm(submit())}>
        <input type="hidden" name="locale" value={locale.code} />
        <input
          type="hidden"
          name="sourceLockVersion"
          value={data.record.lockVersion}
        />
        <button class="button-secondary" type="submit" disabled={busy}>
          <Languages aria-hidden="true" />{t('translate', {
            language: localeName(locale.code)
          })}
        </button>
      </form>
    {/each}
  </section>
{/if}

{#if !isNew && ((data.canPublish && data.publication) || data.isAdmin)}
  <section class="admin-section collection-record-danger">
    {#if data.canPublish && data.publication}
      <form
        method="POST"
        action="?/unpublish"
        {@attach enhanceForm(submit(t('confirmUnpublish', { title })))}
      >
        <input
          type="hidden"
          name="lockVersion"
          value={data.record.lockVersion}
        />
        <button class="button-secondary" type="submit" disabled={busy}>
          {t('unpublish')}
        </button>
      </form>
    {/if}
    {#if data.isAdmin}
      <form
        method="POST"
        action="?/remove"
        {@attach enhanceForm(submit(t('confirmRemove', { title })))}
      >
        <input
          type="hidden"
          name="lockVersion"
          value={data.record.lockVersion}
        />
        <button class="button-danger" type="submit" disabled={busy}>
          {t('remove')}
        </button>
      </form>
    {/if}
  </section>
{/if}

<style>
  .collection-back {
    align-items: center;
    display: inline-flex;
    font-size: 0.88rem;
    gap: 0.3rem;
    margin-bottom: 0.4rem;
  }
  .collection-record-state {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    font-size: 0.88rem;
    gap: 0.5rem 0.9rem;
  }
  .collection-record-state a {
    align-items: center;
    display: inline-flex;
    gap: 0.25rem;
  }
  .collection-record-heading :global(svg),
  .collection-record-actions :global(svg),
  .collection-translations ~ form :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  .collection-record-form {
    display: grid;
    gap: 1rem;
  }
  .collection-record-meta-fields {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  }
  .collection-record-meta-fields label {
    display: grid;
    gap: 0.35rem;
  }
  .collection-record-meta-fields small {
    font-size: 0.875rem;
    opacity: 0.8;
  }
  .collection-record-actions {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    justify-content: flex-end;
  }
  .collection-record-actions .error-summary {
    margin: 0 auto 0 0;
  }
  .collection-translations {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    list-style: none;
    margin: 0 0 0.75rem;
    padding: 0;
  }
  .collection-record-danger {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
</style>
