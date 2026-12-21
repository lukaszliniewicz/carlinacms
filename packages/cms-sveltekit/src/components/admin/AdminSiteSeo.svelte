<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { ExternalLink, Save } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import {
    serverCode,
    serverTextCatalogue,
    serverTextParts
  } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { pagePanelsText } from '../page-panels/page-panels.text';
  import { searchEnginesText } from './search-engines.text';

  const t = useInterfaceText(searchEnginesText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const tp = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();
  // Field keys the server sends as values become their catalogue words.
  const fieldLabelCodes: Record<string, string> = {
    defaultDescription: 'seo.field.default_description',
    defaultSocialTitle: 'seo.field.default_social_title',
    defaultSocialDescription: 'seo.field.default_social_description'
  };
  const displayParams = (params: any) => {
    if (!params || typeof params !== 'object') return params;
    const next = { ...params };
    if (typeof next.language === 'string') {
      next.language = format.languageName(next.language, 'inline');
    }
    if (typeof next.label === 'string' && fieldLabelCodes[next.label]) {
      const code = fieldLabelCodes[next.label]!;
      const english = serverTextCatalogue.en[code];
      if (typeof english === 'string') {
        next.label = defaultLabel(code, english);
      }
    }
    return next;
  };
  const issueText = (issue: any) =>
    serverText({
      message: issue.message,
      code: serverCode('seo', issue.code),
      params: displayParams(serverTextParts(issue).params)
    });
  const errorText = (error: any) =>
    typeof error === 'string'
      ? serverText({
          message: error,
          code: data.errorCode,
          params: data.errorParams
        })
      : serverText({
          message: error.message,
          code: error.code,
          params: error.params
        });

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();
  let payload = $state(
    untrack(() =>
      structuredClone(
        data.seo?.payload ?? {
          schemaVersion: 1,
          indexingEnabled: true,
          localizations: {}
        }
      )
    )
  );
  let loadedLockVersion = $state(untrack(() => data.seo?.lockVersion ?? -1));
  $effect(() => {
    const nextLockVersion = data.seo?.lockVersion ?? -1;
    if (nextLockVersion !== loadedLockVersion && data.seo?.payload) {
      loadedLockVersion = nextLockVersion;
      payload = structuredClone(data.seo.payload);
    }
  });
  const definition = $derived(data.seo?.definition);
  const payloadJson = $derived(JSON.stringify(payload));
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

{#if data.error}
  <section class="warning-summary"><p>{errorText(data.error)}</p></section>
{:else if definition}
  <form
    method="POST"
    action="?/save"
    {@attach enhanceForm()}
    class="presentation-form"
  >
    <input type="hidden" name="lockVersion" value={data.seo.lockVersion} />
    <input type="hidden" name="payload" value={payloadJson} />

    <section class="editor-panel">
      <h2>{t('indexing')}</h2>
      <label class="check-row">
        <input
          type="checkbox"
          bind:checked={payload.indexingEnabled}
          disabled={!definition.indexingEditable}
        />
        {t('allowIndexing')}
      </label>
      <p class="field-help">{t('indexingHelp')}</p>
    </section>

    <section class="admin-section">
      <div class="section-title"><h2>{t('languageDefaults')}</h2></div>
      <div class="seo-locale-grid">
        {#each data.locales as locale (locale.code)}
          {const value = $derived(payload.localizations[locale.code])}
          <article class="editor-panel">
            <header>
              <h3>{format.languageName(locale.code, 'standalone')}</h3>
              <span class="status-pill">{locale.code}</span>
            </header>
            <div class="field">
              <label for={`seo-name-${locale.code}`}>{t('siteName')}</label>
              <input
                id={`seo-name-${locale.code}`}
                bind:value={value.siteName}
                maxlength="120"
                disabled={!definition.siteNameEditable}
              />
            </div>
            <div class="field">
              <label for={`seo-title-${locale.code}`}>
                {t('titleTemplate')}
              </label>
              <input
                id={`seo-title-${locale.code}`}
                bind:value={value.titleTemplate}
                maxlength="180"
                disabled={!definition.titleTemplateEditable}
              />
              <p class="field-help">
                {t('titleTemplateHelp', { title: '{title}', site: '{site}' })}
              </p>
            </div>
            <div class="field">
              <label for={`seo-description-${locale.code}`}>
                {tp('descriptionInSearchResults')}
              </label>
              <textarea
                id={`seo-description-${locale.code}`}
                bind:value={value.defaultDescription}
                maxlength="500"
                rows="3"
                disabled={!definition.defaultDescriptionEditable}></textarea>
            </div>
            <div class="field">
              <label for={`seo-social-title-${locale.code}`}>
                {tp('titleWhenShared')}
              </label>
              <input
                id={`seo-social-title-${locale.code}`}
                bind:value={value.defaultSocialTitle}
                maxlength="255"
                disabled={!definition.socialDefaultsEditable}
              />
            </div>
            <div class="field">
              <label for={`seo-social-description-${locale.code}`}>
                {tp('descriptionWhenShared')}
              </label>
              <textarea
                id={`seo-social-description-${locale.code}`}
                bind:value={value.defaultSocialDescription}
                maxlength="500"
                rows="3"
                disabled={!definition.socialDefaultsEditable}></textarea>
            </div>
          </article>
        {/each}
      </div>
    </section>

    {#if data.seo.issues?.length}
      <section class="warning-summary">
        <h2>{t('checks')}</h2>
        <ul>
          {#each data.seo.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if form?.details?.issues?.length}
      <section class="warning-summary">
        <h2>{t('checks')}</h2>
        <ul>
          {#each form.details.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    <div class="sticky-form-actions">
      <button class="button-primary" type="submit">
        <Save aria-hidden="true" />{t('saveSettings')}
      </button>
      <p class="form-status" aria-live="polite">
        {form?.message
          ? serverText({
              message: form.message,
              code: form.code,
              params: displayParams(form.params)
            })
          : ''}
      </p>
    </div>
  </form>

  <section class="editor-panel seo-status-panel">
    <h2>{t('status')}</h2>
    <dl>
      <div>
        <dt>{t('preferredAddressPattern')}</dt>
        <dd><code>{data.status.canonicalPattern}</code></dd>
      </div>
      <div>
        <dt>{t('indexing')}</dt>
        <dd>
          <a href={data.status.robots} target="_blank">
            {t('open')}
            <ExternalLink aria-hidden="true" />
          </a>
        </dd>
      </div>
      <div>
        <dt>{t('siteMap')}</dt>
        <dd>
          <a href={data.status.sitemap} target="_blank">
            {t('open')}
            <ExternalLink aria-hidden="true" />
          </a>
        </dd>
      </div>
      <div>
        <dt>{t('redirects')}</dt>
        <dd><a href={data.status.redirects}>{t('manageRedirects')}</a></dd>
      </div>
    </dl>
  </section>
{/if}
