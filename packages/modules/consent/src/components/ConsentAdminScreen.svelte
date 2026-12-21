<script lang="ts">
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { consentAdminText } from './consent-admin.text';

  const { data, form }: { data: any; form?: any } = $props();
  const t = useInterfaceText(consentAdminText);
  const format = useInterfaceFormat();

  const kindOptions = ['terms', 'privacy-notice', 'purpose-notice', 'other'];
  const kindTextKeys: Record<
    string,
    InterfaceTextKey<typeof consentAdminText>
  > = {
    terms: 'kindTerms',
    'privacy-notice': 'kindPrivacyNotice',
    'purpose-notice': 'kindPurposeNotice',
    other: 'kindOther'
  };
  const kindLabel = (kind: string) => {
    const key = kindTextKeys[kind];
    return key ? t(key) : kind;
  };
  const versionStateLabel = (version: any) => {
    if (version.state === 'draft') return t('draftState');
    if (version.state === 'published') return t('publishedState');
    if (version.state === 'retired') return t('retiredState');
    return t('unknownState', { state: version.state });
  };
  const versionLabelPattern = '[A-Za-z0-9][A-Za-z0-9._-]{0,63}';
  const catalogue = $derived(
    data.catalogue ?? {
      documents: [],
      versions: [],
      localizations: [],
      purposes: []
    }
  );
  const readiness = $derived(data.controllerReadiness ?? null);

  function selected(name: string, fallback = ''): string {
    return form?.values?.[name] ?? fallback;
  }
</script>

<svelte:head>
  <title>{t('title')}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="consent-admin" aria-labelledby="consent-admin-title">
  <header>
    <p class="eyebrow">{t('eyebrow')}</p>
    <h1 id="consent-admin-title">{t('heading')}</h1>
    <p>{t('intro')}</p>
  </header>

  {#if data.error || form?.message}
    <div
      id="consent-admin-errors"
      class="notice error"
      role="alert"
      aria-live="assertive"
      tabindex="-1"
    >
      {data.error ?? form.message}
    </div>
  {/if}

  {#if readiness}
    <section aria-labelledby="controller-readiness-title">
      <h2 id="controller-readiness-title">
        {t('controllerReadinessHeading')}
      </h2>
      <div
        class={['readiness-summary', { ready: readiness.ready }]}
        role="status"
        aria-live="polite"
      >
        <strong>{readiness.ready ? t('ready') : t('notReady')}</strong>
        <span>{t('modeLabel')} <code>{readiness.mode}</code></span>
        <span>
          {t('optionalPurposesLabel')}
          <code>{readiness.optionalPurposeCount}</code>
        </span>
        {#if readiness.policyVersion}
          <span>{t('policyLabel')} <code>{readiness.policyVersion}</code></span>
        {/if}
      </div>
      {#if readiness.diagnostics.length}
        <ul class="readiness-diagnostics">
          {#each readiness.diagnostics as diagnostic, index (index)}
            <li>
              <code>{diagnostic.reasonCode}</code>
              {#if diagnostic.purposeCode}<span>
                  {t('diagnosticPurposeLabel')}
                  <code>{diagnostic.purposeCode}</code>
                </span>{/if}
              {#if diagnostic.documentCode}<span>
                  {t('diagnosticDocumentLabel')}
                  <code>{diagnostic.documentCode}</code>
                </span>{/if}
              {#if diagnostic.locale}<span>
                  {t('diagnosticLanguageLabel')}
                  <code>{diagnostic.locale}</code>
                </span>{/if}
              {#if diagnostic.gateId}<span>
                  {t('diagnosticGateLabel')}
                  <code>{diagnostic.gateId}</code>
                </span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      <p class="readiness-note">{t('readinessNote')}</p>
    </section>
  {/if}

  <section aria-labelledby="create-document-title">
    <h2 id="create-document-title">{t('createDocumentHeading')}</h2>
    <form method="POST" action="?/createDocument" class="form-grid">
      <label>
        {t('immutableCodeLabel')}
        <input
          name="documentCode"
          required
          maxlength="128"
          pattern="[a-z][a-z0-9-]*"
          value={form?.values?.action === 'document creation'
            ? selected('documentCode')
            : ''}
        />
      </label>
      <label>
        {t('kindLabel')}
        <select name="kind">
          {#each kindOptions as kind (kind)}
            <option value={kind}>{kindLabel(kind)}</option>
          {/each}
        </select>
      </label>
      <label class="checkbox">
        <input name="enabled" type="checkbox" checked />
        {t('enabledLabel')}
      </label>
      <button type="submit">{t('createDocument')}</button>
    </form>
  </section>

  <section aria-labelledby="documents-title">
    <h2 id="documents-title">{t('documentsHeading')}</h2>
    {#if catalogue.documents.length === 0}
      <p>{t('noDocuments')}</p>
    {/if}

    {#each catalogue.documents as document (document.id)}
      {const versions = $derived(
        catalogue.versions.filter(
          (item: any) => item.documentId === document.id
        )
      )}
      <article class="document-card">
        <header class="document-heading">
          <div>
            <code>{document.code}</code>
            <h3>{kindLabel(document.kind)}</h3>
          </div>
          <span>
            {document.enabled
              ? t('documentEnabledState')
              : t('documentDisabledState')}
          </span>
        </header>

        <form method="POST" action="?/updateDocument" class="form-grid compact">
          <input type="hidden" name="documentId" value={document.id} />
          <input type="hidden" name="documentCode" value={document.code} />
          <input
            type="hidden"
            name="lockVersion"
            value={document.lockVersion}
          />
          <label>
            {t('kindLabel')}
            <select name="kind" value={document.kind}>
              {#each kindOptions as kind (kind)}
                <option value={kind}>{kindLabel(kind)}</option>
              {/each}
            </select>
          </label>
          <label class="checkbox">
            <input name="enabled" type="checkbox" checked={document.enabled} />
            {t('enabledLabel')}
          </label>
          <button type="submit">{t('saveDocumentState')}</button>
        </form>

        <form method="POST" action="?/createVersion" class="form-grid compact">
          <input type="hidden" name="documentId" value={document.id} />
          <input type="hidden" name="documentCode" value={document.code} />
          <input
            type="hidden"
            name="lockVersion"
            value={document.lockVersion}
          />
          <label>
            {t('newVersionLabel')}
            <input
              name="versionLabel"
              required
              maxlength="64"
              pattern={versionLabelPattern}
            />
          </label>
          <button type="submit">{t('createDraftVersion')}</button>
        </form>

        {#each versions as version (version.id)}
          <section
            class="version-card"
            aria-labelledby={`version-${version.id}`}
          >
            <header>
              <h4 id={`version-${version.id}`}>
                {t('versionHeading', { label: version.versionLabel })}
              </h4>
              <span>{versionStateLabel(version)}</span>
            </header>

            {#if version.state === 'draft'}
              {#each data.activeLocales as locale (locale)}
                {const localization = $derived(
                  catalogue.localizations.find(
                    (item: any) =>
                      item.versionId === version.id && item.locale === locale
                  )
                )}
                <form
                  method="POST"
                  action="?/saveLocalization"
                  class="locale-form"
                >
                  <input
                    type="hidden"
                    name="documentCode"
                    value={document.code}
                  />
                  <input type="hidden" name="versionId" value={version.id} />
                  <input
                    type="hidden"
                    name="localizationId"
                    value={localization?.id ?? ''}
                  />
                  <input type="hidden" name="locale" value={locale} />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={localization?.lockVersion ?? ''}
                  />
                  <h5>
                    {localization
                      ? t('localeDraft', {
                          language: format.languageName(locale)
                        })
                      : t('localeMissing', {
                          language: format.languageName(locale)
                        })}
                  </h5>
                  <label>
                    {t('localizationTitleLabel')}
                    <input
                      name="title"
                      required
                      maxlength="255"
                      value={localization?.title ?? ''}
                    />
                  </label>
                  <label>
                    {t('canonicalLegalHtmlLabel')}
                    <textarea name="bodyHtml" required rows="10"
                      >{localization?.bodyHtml ?? ''}</textarea
                    >
                  </label>
                  <button type="submit">
                    {t('saveLocalizationDraft', {
                      language: format.languageName(locale)
                    })}
                  </button>
                </form>
              {/each}

              <form method="POST" action="?/publishVersion" class="danger-zone">
                <input
                  type="hidden"
                  name="documentCode"
                  value={document.code}
                />
                <input type="hidden" name="versionId" value={version.id} />
                <input
                  type="hidden"
                  name="lockVersion"
                  value={version.lockVersion}
                />
                <label class="checkbox">
                  <input
                    type="checkbox"
                    name="confirmation"
                    value="publish"
                    required
                  />
                  {t('publishConfirmation')}
                </label>
                <button type="submit">{t('publishVersion')}</button>
              </form>
            {:else}
              <p>{t('publishedImmutableNote')}</p>
              {#if version.state === 'published'}
                <form
                  method="POST"
                  action="?/retireVersion"
                  class="danger-zone"
                >
                  <input
                    type="hidden"
                    name="documentCode"
                    value={document.code}
                  />
                  <input type="hidden" name="versionId" value={version.id} />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={version.lockVersion}
                  />
                  <label class="checkbox">
                    <input
                      type="checkbox"
                      name="confirmation"
                      value="retire"
                      required
                    />
                    {t('retireConfirmation')}
                  </label>
                  <button type="submit">{t('retireVersion')}</button>
                </form>
              {/if}
            {/if}
          </section>
        {/each}
      </article>
    {/each}
  </section>

  <section aria-labelledby="purposes-title">
    <h2 id="purposes-title">{t('purposesHeading')}</h2>
    <p>{t('purposesIntro')}</p>
    {#if catalogue.purposes.length}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('codeHeader')}</th><th>{t('categoryHeader')}</th><th>
                {t('policyHeader')}
              </th><th>{t('stateHeader')}</th><th>{t('orderHeader')}</th>
            </tr>
          </thead>
          <tbody>
            {#each catalogue.purposes as purpose (purpose.code)}
              <tr>
                <td><code>{purpose.code}</code></td><td>
                  {purpose.categoryCode}
                </td>
                <td>{purpose.policyCode}</td><td>
                  {purpose.active ? t('purposeActive') : t('purposeInactive')}
                </td>
                <td>{purpose.sortOrder}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p>{t('noPurposes')}</p>
    {/if}
  </section>
</main>

<style>
  .consent-admin {
    display: grid;
    gap: 2rem;
    max-width: 88rem;
    margin: 0 auto;
    padding: 2rem;
  }
  .eyebrow {
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-size: 0.75rem;
  }
  section,
  .document-card,
  .version-card {
    display: grid;
    gap: 1rem;
  }
  .document-card,
  .version-card,
  .notice {
    border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
    padding: 1rem;
  }
  .readiness-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8rem 1.2rem;
    align-items: baseline;
    padding: 1rem;
    border: 1px solid #a54a3a;
  }
  .readiness-summary.ready {
    border-color: #3c8a60;
  }
  .readiness-diagnostics {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding-inline-start: 1.5rem;
  }
  .readiness-diagnostics li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.7rem;
    align-items: baseline;
  }
  .readiness-note {
    margin: 0;
    font-size: 0.9rem;
    opacity: 0.8;
  }
  .document-heading,
  .version-card > header {
    display: flex;
    gap: 1rem;
    justify-content: space-between;
    align-items: start;
  }
  .document-heading h3 {
    margin: 0.35rem 0 0;
  }
  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.8rem;
    align-items: end;
  }
  .compact {
    padding-block: 0.5rem;
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  }
  label,
  .locale-form {
    display: grid;
    gap: 0.35rem;
  }
  .checkbox {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  input,
  select,
  textarea,
  button {
    font: inherit;
    padding: 0.65rem;
  }
  textarea {
    width: 100%;
    resize: vertical;
    font-family: ui-monospace, monospace;
  }
  button {
    justify-self: start;
    cursor: pointer;
  }
  .locale-form {
    padding: 1rem;
    background: color-mix(in srgb, currentColor 5%, transparent);
  }
  .danger-zone {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid #a54a3a;
  }
  .error {
    border-color: #a54a3a;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    text-align: left;
    padding: 0.65rem;
    border-bottom: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  }
  @media (max-width: 48rem) {
    .consent-admin {
      padding: 1rem;
    }
    .document-heading {
      display: grid;
    }
  }
</style>
