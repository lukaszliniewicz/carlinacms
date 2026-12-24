<script lang="ts">
  import { untrack } from 'svelte';
  import StatusLabel from './StatusLabel.svelte';
  import { cmsPath } from '../../paths';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    currentInterfaceLanguage,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { localizeSiteLabels } from '@carlinacms/sveltekit/i18n/site-labels';
  import { editorChromeText } from '../editor-chrome.text';
  import { pageEditorText } from './page-editor.text';
  import { pagesText } from './pages.text';
  import { translationText } from './translation.text';

  const t = useInterfaceText(pagesText);
  const serverText = useServerText();
  const editorChrome = useInterfaceText(editorChromeText);
  const pageEditor = useInterfaceText(pageEditorText);
  const translation = useInterfaceText(translationText);
  const format = useInterfaceFormat();

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();
  type CreatableKind = {
    kind: string;
    label?: string;
    labels?: Record<string, string>;
    description?: string;
  };
  const creatableKinds = $derived(
    localizeSiteLabels(
      (data.creatablePageKinds ?? []) as CreatableKind[],
      currentInterfaceLanguage()
    )
  );
  // A refused form keeps the kind it asked for.
  let chosenKind = $state(untrack(() => form?.values?.kind ?? 'standard'));
  const chosenKindDescription = $derived(
    chosenKind === 'standard'
      ? t('standardPageKindHelp')
      : (creatableKinds.find((item) => item.kind === chosenKind)?.description ??
          '')
  );
  const translationStatusText: Record<
    string,
    InterfaceTextKey<typeof pageEditorText>
  > = {
    missing: 'translationMissing',
    in_progress: 'translationInProgress',
    needs_review: 'translationNeedsReview',
    current: 'translationCurrent',
    outdated: 'translationOutdated'
  };
  const publicationLabel = (page: any) =>
    page.isLive
      ? page.hasUnpublishedChanges
        ? t('liveWithChanges')
        : pageEditor('live')
      : pageEditor('notPublished');
  const confirmUnpublish = (event: SubmitEvent, page: any) => {
    if (
      !window.confirm(
        pageEditor('unpublishConfirm', {
          language: localeName(page.locale),
          title: page.h1
        })
      )
    ) {
      event.preventDefault();
    }
  };
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    const name = format.languageName(code, use);
    const bare =
      use === 'standalone'
        ? code.charAt(0).toUpperCase() + code.slice(1)
        : code;
    return name === code || name === bare
      ? (data.locales?.find((locale: any) => locale.code === code)
          ?.nativeName ?? name)
      : name;
  };
  const unfinished = (group: any) =>
    data.locales.some(({ code }: any) => {
      const version = group.pages[code];
      return (
        !version ||
        !version.isLive ||
        version.hasUnpublishedChanges ||
        needsAttention(version)
      );
    });
  const needsAttention = (version: any) =>
    ['in_progress', 'needs_review', 'outdated'].includes(
      version.translationStatus
    );
  const lastChange = (group: any) =>
    Object.values<any>(group.pages)
      .map((version) => version.updatedAt)
      .filter(Boolean)
      .sort()
      .at(-1);
  const editorPath = (version: any, query = '') =>
    cmsPath(
      `/admin/edit/${version.locale}/${version.slug || '_home'}${query}` as `/${string}`
    );

  let search = $state('');
  const shownGroups = $derived(
    data.groups.filter((group: any) =>
      Object.values<any>(group.pages).some((version) =>
        `${version.h1} /${version.locale}/${version.slug}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase())
      )
    )
  );
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <h1>{t('heading')}</h1>
    <p>{t('introduction')}</p>
  </div>
</header>

{#if form?.message}
  <div
    class={{ 'warning-summary': form.success, 'error-summary': !form.success }}
    role="status"
  >
    {serverText({
      message: form.message,
      code: form.code,
      params: form.params
    })}
    {#if form.unpublished && data.isAdmin}
      <a href={cmsPath('/admin/navigation')}>
        {pageEditor('reviewNavigation')}
      </a>
    {/if}
  </div>
{/if}

<details class="page-create" open={Boolean(form?.values)}>
  <summary class="button-primary">{t('addPage')}</summary>
  <section class="editor-panel">
    <h2>{t('addPageTitle', { language: localeName(data.primaryLocale) })}</h2>
    <p>{t('addPageHelp')}</p>
    <form method="POST" action="?/create" class="source-page-create">
      <div class="field">
        <label for="new-title">{translation('pageHeading')}</label>
        <input
          id="new-title"
          name="h1"
          value={form?.values?.h1 ?? ''}
          required
        />
      </div>
      <div class="field">
        <label for="new-slug">
          {t('addressAfter', { code: data.primaryLocale })}
        </label>
        <input
          id="new-slug"
          name="slug"
          value={form?.values?.slug ?? ''}
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          placeholder={t('newPagePlaceholder')}
          required
        />
      </div>
      {#if creatableKinds.length > 1}
        <div class="field">
          <label for="new-kind">{t('pageKind')}</label>
          <select
            id="new-kind"
            name="kind"
            bind:value={chosenKind}
            aria-describedby={chosenKindDescription
              ? 'new-kind-help'
              : undefined}
          >
            {#each creatableKinds as item (item.kind)}
              <option value={item.kind}>
                {item.kind === 'standard' ? t('standardPageKind') : item.label}
              </option>
            {/each}
          </select>
          {#if chosenKindDescription}
            <p class="field-help" id="new-kind-help">{chosenKindDescription}</p>
          {/if}
        </div>
      {/if}
      <div class="field source-introduction">
        <label for="new-introduction">{translation('introduction')}</label>
        <textarea id="new-introduction" name="introduction" rows="3" required
          >{form?.values?.introduction ?? ''}</textarea
        >
      </div>
      <button class="button-primary" type="submit">
        {t('createOriginalDraft')}
      </button>
    </form>
  </section>
</details>

<div class="pages-find">
  <label>
    {t('find')}
    <input type="search" bind:value={search} />
  </label>
  <span class="plain-label">
    {t('pageCount', { count: data.groups.length })},
    {t('unfinishedCount', { count: data.groups.filter(unfinished).length })}
  </span>
</div>

{#snippet version(item: any, original: boolean)}
  <StatusLabel
    kind={item.isLive
      ? item.hasUnpublishedChanges
        ? 'changed'
        : 'published'
      : 'draft'}
  >
    {publicationLabel(item)}
  </StatusLabel>
  {#if !original && needsAttention(item)}
    <StatusLabel kind="attention">
      {pageEditor(translationStatusText[item.translationStatus])}
    </StatusLabel>
  {/if}
  <div class="cell-actions">
    <a
      href={cmsPath(
        `${localizedPath(item)}?edit=1${original ? '' : `&target=${item.locale}`}` as `/${string}`
      )}
    >
      {t('editOnPage')}
    </a>
    {#if original}
      <a href={editorPath(item)}>{editorChrome('fullEditor')}</a>
    {:else}
      <a href={editorPath(item, `?translation=1&target=${item.locale}`)}>
        {pageEditor('translateReview')}
      </a>
    {/if}
    {#if (data.canPublish ?? data.isAdmin) && item.isLive}
      <form
        method="POST"
        action="?/unpublish"
        onsubmit={(event) => confirmUnpublish(event, item)}
      >
        <input type="hidden" name="pageId" value={item.id} />
        <input type="hidden" name="lockVersion" value={item.lockVersion} />
        <button type="submit">{pageEditor('unpublishToDraft')}</button>
      </form>
    {/if}
  </div>
{/snippet}

{#snippet missing(group: any, source: any, locale: string)}
  {const createLabel = $derived(
    t('createTranslationInLanguage', { language: localeName(locale) })
  )}
  {const slugId = $derived(`translation-slug-${group.id}-${locale}`)}
  <StatusLabel>{pageEditor('translationMissing')}</StatusLabel>
  {#snippet fields()}
    <input type="hidden" name="sourcePageId" value={source.id} />
    <input type="hidden" name="targetLocale" value={locale} />
  {/snippet}
  {#if source.kind === 'home'}
    <form method="POST" action="?/createTranslation" class="cell-actions">
      {@render fields()}
      <input type="hidden" name="targetSlug" value="" />
      <button type="submit">{createLabel}</button>
    </form>
  {:else}
    <details class="cell-create">
      <summary>{createLabel}</summary>
      <form method="POST" action="?/createTranslation">
        {@render fields()}
        <label for={slugId}>{t('addressAfter', { code: locale })}</label>
        <input
          id={slugId}
          name="targetSlug"
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          placeholder={t('translatedPagePlaceholder')}
          required
        />
        <button class="button-secondary" type="submit">
          {t('createTranslationDraft')}
        </button>
      </form>
    </details>
  {/if}
{/snippet}

<div class="admin-table-wrap">
  <table class="admin-table pages-table">
    <thead>
      <tr>
        <th scope="col">{t('pagesHeading')}</th>
        <th scope="col">
          {pageEditor('originalSide', {
            language: localeName(data.primaryLocale)
          })}
        </th>
        {#each data.targetLocales as target (target.code)}
          <th scope="col">
            {pageEditor('translationSide', {
              language: localeName(target.code)
            })}
          </th>
        {/each}
        <th scope="col">{t('lastChange')}</th>
      </tr>
    </thead>
    <tbody>
      {#each shownGroups as group (group.id)}
        {const source = $derived(group.pages[data.primaryLocale])}
        {const named = $derived(source ?? Object.values<any>(group.pages)[0])}
        {const changed = $derived(lastChange(group))}
        <tr>
          <th scope="row">
            <a href={editorPath(named)}>{named.h1}</a>
            <span class="plain-label">/{named.locale}/{named.slug}</span>
          </th>
          <td>
            {#if source}
              {@render version(source, true)}
            {:else}
              <StatusLabel kind="attention">{t('noOriginal')}</StatusLabel>
            {/if}
          </td>
          {#each data.targetLocales as target (target.code)}
            {const translated = $derived(group.pages[target.code])}
            <td>
              {#if translated}
                {@render version(translated, false)}
              {:else if source}
                {@render missing(group, source, target.code)}
              {/if}
            </td>
          {/each}
          <td class="plain-label">
            {changed ? format.date(changed, { dateStyle: 'medium' }) : ''}
          </td>
        </tr>
      {:else}
        <tr>
          <td colspan={data.targetLocales.length + 3}>{t('nothingFound')}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .page-create {
    margin-block-end: 1.5rem;
  }
  .page-create > summary {
    width: fit-content;
    list-style: none;
  }
  .page-create > summary::-webkit-details-marker {
    display: none;
  }
  .page-create[open] > summary {
    border-color: var(--cms-admin-edge);
    color: var(--cms-admin-ink);
    background: transparent;
  }
  .page-create > section {
    max-width: 44rem;
    margin-block-start: 1rem;
  }
  .page-create h2 {
    font-size: 1.25rem;
  }
  .pages-find {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.75rem;
    margin-block-end: 0.75rem;
  }
  .pages-find label {
    display: flex;
    flex: 0 1 22rem;
    align-items: center;
    gap: 0.6rem;
  }
  .pages-find input {
    width: 100%;
    min-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--cms-admin-muted);
    border-radius: var(--cms-admin-radius-small);
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    font: inherit;
  }
  .pages-table {
    min-width: 46rem;
  }
  .pages-table th,
  .pages-table td {
    vertical-align: top;
  }
  tbody th > *,
  td > :global(.status-label) {
    display: flex;
  }
  tbody th a {
    color: var(--cms-admin-ink);
  }
  .cell-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 1rem;
    margin-block-start: 0.35rem;
  }
  .cell-actions button,
  .cell-create > summary {
    padding: 0;
    border: 0;
    color: var(--cms-admin-link);
    background: none;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .cell-create > summary {
    margin-block-start: 0.35rem;
  }
  .cell-create form {
    display: grid;
    max-width: 18rem;
    gap: 0.5rem;
    margin-block-start: 0.6rem;
  }
</style>
