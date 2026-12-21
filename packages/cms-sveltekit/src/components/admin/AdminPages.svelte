<script lang="ts">
  import { untrack } from 'svelte';
  import { cmsPath } from '../../kit-compat';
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
  let dirty = $state(false);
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
        ? pageEditor('liveWithDraftChanges')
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
  const switchTarget = (event: Event) => {
    const target = (event.currentTarget as HTMLSelectElement).value;
    if (dirty && !window.confirm(editorChrome('switchLanguageDiscard'))) {
      (event.currentTarget as HTMLSelectElement).value =
        data.targetLocale ?? '';
      return;
    }
    const url = new URL(window.location.href);
    if (target) url.searchParams.set('target', target);
    else url.searchParams.delete('target');
    window.location.href = url.toString();
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('eyebrow')}</p>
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
  </div>
{/if}

<section
  class="editor-panel bilingual-page-create"
  oninput={() => (dirty = true)}
>
  <div class="section-title">
    <div>
      <h2>{t('addPageTitle', { language: localeName(data.primaryLocale) })}</h2>
      <p>{t('addPageHelp')}</p>
    </div>
  </div>
  <form method="POST" action="?/create" class="source-page-create">
    <div class="field">
      <label for="new-title">{translation('pageHeading')}</label>
      <input id="new-title" name="h1" value={form?.values?.h1 ?? ''} required />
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
          aria-describedby={chosenKindDescription ? 'new-kind-help' : undefined}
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

<section class="admin-section">
  <div class="section-title">
    <div>
      <h2>{t('pagesHeading')}</h2>
      <span>{t('pageCount', { count: data.groups.length })}</span>
    </div>
    {#if data.targetLocales.length === 1}
      <span class="language-chip">
        {pageEditor('translationSide', {
          language: localeName(data.targetLocales[0].code)
        })}
      </span>
    {:else if data.targetLocales.length > 1}
      <label class="target-locale-selector">
        {editorChrome('translationLanguage')}
        <select value={data.targetLocale} onchange={switchTarget}>
          {#each data.targetLocales as target (target.code)}
            <option value={target.code}>
              {localeName(target.code, 'standalone')} ({target.code})
            </option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  <div class="bilingual-page-list" oninput={() => (dirty = true)}>
    {#each data.groups as group (group.id)}
      {const source = $derived(group.pages[data.primaryLocale])}
      {const target = $derived(
        data.targetLocale ? group.pages[data.targetLocale] : undefined
      )}
      <article>
        <div class="bilingual-page-pair">
          <section>
            <span class="language-chip">
              {pageEditor('originalSide', {
                language: localeName(data.primaryLocale)
              })}
            </span>
            {#if source}
              <h3>{source.h1}</h3>
              <p>
                <span
                  class={`status-pill status-${source.isLive ? 'published' : 'draft'}`}
                >
                  {publicationLabel(source)}
                </span>
                /{source.locale}/{source.slug}
              </p>
              <div class="paired-actions">
                <a
                  href={cmsPath(
                    `${localizedPath(source)}?edit=1` as `/${string}`
                  )}
                >
                  {t('editOnPage')}
                </a>
                <a
                  href={cmsPath(
                    `/admin/edit/${source.locale}/${source.slug || '_home'}` as `/${string}`
                  )}
                >
                  {editorChrome('fullEditor')}
                </a>
                {#if target}
                  <a
                    href={cmsPath(
                      `/admin/edit/${target.locale}/${target.slug || '_home'}?translation=1&target=${target.locale}` as `/${string}`
                    )}
                  >
                    {t('compareWith', { language: localeName(target.locale) })}
                  </a>
                {/if}
              </div>
              {#if (data.canPublish ?? data.isAdmin) && source.isLive}
                <form
                  method="POST"
                  action="?/unpublish"
                  class="unpublish-page-form"
                  onsubmit={(event) => confirmUnpublish(event, source)}
                >
                  <input type="hidden" name="pageId" value={source.id} />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={source.lockVersion}
                  />
                  <button class="button-danger" type="submit">
                    {pageEditor('unpublishToDraft')}
                  </button>
                  {#if data.isAdmin}<a
                      class="button-secondary"
                      href={cmsPath('/admin/navigation')}
                    >
                      {pageEditor('reviewNavigation')}
                    </a>{/if}
                </form>
              {/if}
            {:else}
              <p class="error-summary">{t('noOriginal')}</p>
            {/if}
          </section>
          {#if data.targetLocale}
            <section>
              <span class="language-chip">
                {pageEditor('translationSide', {
                  language: localeName(data.targetLocale)
                })}
              </span>
              {#if target}
                <h3>{target.h1}</h3>
                <p>
                  <span
                    class={`status-pill status-${target.isLive ? 'published' : 'draft'}`}
                  >
                    {publicationLabel(target)}
                  </span>
                  <span
                    class={`translation-pill translation-${target.translationStatus}`}
                  >
                    {translationStatusText[target.translationStatus]
                      ? pageEditor(
                          translationStatusText[target.translationStatus]
                        )
                      : target.translationStatus.replaceAll('_', ' ')}
                  </span>
                  /{target.locale}/{target.slug}
                </p>
                <div class="paired-actions">
                  <a
                    href={cmsPath(
                      `${localizedPath(target)}?edit=1&target=${target.locale}` as `/${string}`
                    )}
                  >
                    {t('editOnPage')}
                  </a>
                  <a
                    href={cmsPath(
                      `/admin/edit/${target.locale}/${target.slug || '_home'}?translation=1&target=${target.locale}` as `/${string}`
                    )}
                  >
                    {pageEditor('translateReview')}
                  </a>
                </div>
                {#if (data.canPublish ?? data.isAdmin) && target.isLive}
                  <form
                    method="POST"
                    action="?/unpublish"
                    class="unpublish-page-form"
                    onsubmit={(event) => confirmUnpublish(event, target)}
                  >
                    <input type="hidden" name="pageId" value={target.id} />
                    <input
                      type="hidden"
                      name="lockVersion"
                      value={target.lockVersion}
                    />
                    <button class="button-danger" type="submit">
                      {pageEditor('unpublishToDraft')}
                    </button>
                    {#if data.isAdmin}<a
                        class="button-secondary"
                        href={cmsPath('/admin/navigation')}
                      >
                        {pageEditor('reviewNavigation')}
                      </a>{/if}
                  </form>
                {/if}
              {:else if source}
                <h3>{pageEditor('translationMissing')}</h3>
                <p>{t('translationNotCreatedHelp')}</p>
                <form
                  method="POST"
                  action="?/createTranslation"
                  class="translation-create-form"
                >
                  <input type="hidden" name="sourcePageId" value={source.id} />
                  <input
                    type="hidden"
                    name="targetLocale"
                    value={data.targetLocale}
                  />
                  {#if source.kind === 'home'}
                    <input type="hidden" name="targetSlug" value="" />
                  {:else}
                    <label
                      for={`translation-slug-${group.id}-${data.targetLocale}`}
                    >
                      {t('addressAfter', { code: data.targetLocale })}
                    </label>
                    <input
                      id={`translation-slug-${group.id}-${data.targetLocale}`}
                      name="targetSlug"
                      pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                      placeholder={t('translatedPagePlaceholder')}
                      required
                    />
                  {/if}
                  <button class="button-secondary" type="submit">
                    {t('createTranslationInLanguage', {
                      language: localeName(data.targetLocale)
                    })}
                  </button>
                </form>
              {/if}
            </section>
          {/if}
        </div>
      </article>
    {/each}
  </div>
</section>
