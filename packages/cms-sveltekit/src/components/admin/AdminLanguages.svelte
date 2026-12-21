<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { cmsPath } from '../../kit-compat';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { languagesText } from './languages.text';

  type Locale = {
    code: string;
    englishName: string;
    nativeName: string;
    direction: 'ltr' | 'rtl';
    ogLocale: string;
    status: 'active' | 'draft';
    lockVersion?: number;
  };
  type Readiness = {
    code: string;
    ready: boolean;
    missing: string[];
    missingMessageKeys: string[];
    warnings: string[];
    coverage: {
      recommendedPages: { available: number; expected: number };
    };
  };
  type MessageEditor = {
    locale: string;
    lockVersion: number;
    groups: {
      id: string;
      messages: {
        key: string;
        reference: string;
        value: string;
        suggestion: string;
      }[];
    }[];
  };

  const {
    data,
    form
  }: {
    data: {
      siteName: string;
      administration: {
        configuration: { primaryLocale: string; lockVersion: number };
        locales: Locale[];
        readiness: Readiness[];
      } | null;
      messages: MessageEditor | null;
    };
    form?: any;
  } = $props();

  const t = useInterfaceText(languagesText);
  /** Language and region, as the locale service accepts them: fr_FR. */
  const ogLocalePattern = '[A-Za-z]{2,3}(_[A-Za-z]{2})?';
  const serverText = useServerText();
  const format = useInterfaceFormat();

  const administration = $derived(data.administration);
  const primaryLocale = $derived(
    administration?.configuration.primaryLocale ?? ''
  );
  const readinessOf = (code: string) =>
    administration?.readiness.find((item) => item.code === code);
  const knownChecks = ['siteSettings', 'messages', 'navigation'] as const;
  const otherMissing = (readiness: Readiness) =>
    readiness.missing.filter(
      (item) => !(knownChecks as readonly string[]).includes(item)
    );
  const nameOf = (code: string) =>
    administration?.locales.find((locale) => locale.code === code)
      ?.nativeName ?? code;
  const confirmStatus = (event: SubmitEvent, message: string) => {
    if (!window.confirm(message)) event.preventDefault();
  };
  const editingMessages = $derived(data.messages);
  const missingCount = (editor: MessageEditor) =>
    editor.groups.reduce(
      (total, group) =>
        total + group.messages.filter((item) => !item.value.trim()).length,
      0
    );
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('structure')}</p>
    <h1>{t('title')}</h1>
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

{#if !administration}
  <p class="error-summary">{t('unavailable')}</p>
{:else}
  {#if editingMessages}
    {const editor = $derived(editingMessages)}
    <section
      class="editor-panel language-messages"
      aria-labelledby="language-messages-title"
      id="messages"
    >
      <div class="section-title">
        <div>
          <h2 id="language-messages-title">
            {t('messagesHeading', { language: nameOf(editor.locale) })}
          </h2>
          <p>{t('messagesIntroduction')}</p>
        </div>
        <a class="text-button" href={cmsPath('/admin/languages')}>
          {t('closeMessages')}
        </a>
      </div>
      <form
        method="POST"
        action="?/messages"
        {@attach enhanceForm(
          () =>
            ({ update }) =>
              update({ reset: false })
        )}
      >
        <input type="hidden" name="locale" value={editor.locale} />
        <input type="hidden" name="lockVersion" value={editor.lockVersion} />
        {#each editor.groups as group (group.id)}
          <fieldset class="language-message-group">
            <legend>{group.id}</legend>
            {#each group.messages as item (item.key)}
              {const id = $derived(`message-${editor.locale}-${item.key}`)}
              <div class="field language-message">
                <label for={id}>
                  <span>{item.reference || item.key}</span>
                  <code>{item.key}</code>
                  {#if !item.value.trim()}
                    <span class="language-message-missing">
                      {item.suggestion
                        ? t('messageSuggested')
                        : t('messageMissing')}
                    </span>
                  {/if}
                </label>
                <input
                  {id}
                  name={`message:${item.key}`}
                  value={item.value || item.suggestion}
                  dir={administration.locales.find(
                    (locale) => locale.code === editor.locale
                  )?.direction ?? 'ltr'}
                  lang={editor.locale}
                  maxlength="2000"
                />
              </div>
            {/each}
          </fieldset>
        {/each}
        <button class="button-primary" type="submit">
          {t('saveMessages')}
        </button>
        {#if missingCount(editor)}
          <span class="field-help">
            {t('messagesMissing', { count: missingCount(editor) })}
          </span>
        {/if}
      </form>
    </section>
  {/if}

  <section class="admin-section language-list">
    {#each administration.locales as locale (locale.code)}
      {const readiness = $derived(readinessOf(locale.code))}
      {const isPrimary = $derived(locale.code === primaryLocale)}
      <article class="editor-panel language-card">
        <header class="language-card-heading">
          <h2 lang={locale.code} dir={locale.direction}>
            {locale.nativeName}
          </h2>
          <p>
            <span>{locale.englishName}</span>
            <code>{locale.code}</code>
            <span
              class={[
                'language-status',
                { 'language-live': locale.status === 'active' }
              ]}
            >
              {locale.status === 'active' ? t('live') : t('draft')}
            </span>
            {#if isPrimary}<span class="language-status">
                {t('primary')}
              </span>{/if}
            {#if locale.direction === 'rtl'}<span>{t('rightToLeft')}</span>{/if}
          </p>
        </header>

        {#if readiness && !isPrimary}
          <div class="language-readiness">
            <h3>{t('checklist')}</h3>
            <ul>
              <li
                class={{
                  'language-done': !readiness.missing.includes('siteSettings')
                }}
              >
                {t('siteSettings')}
              </li>
              <li
                class={{
                  'language-done': !readiness.missing.includes('messages')
                }}
              >
                {readiness.missingMessageKeys.length
                  ? t('messagesMissing', {
                      count: readiness.missingMessageKeys.length
                    })
                  : t('messages')}
                <a
                  href={cmsPath(
                    `/admin/languages?messages=${locale.code}#messages` as `/${string}`
                  )}
                >
                  {t('editMessages')}
                </a>
              </li>
              <li
                class={{
                  'language-done': !readiness.missing.includes('navigation')
                }}
              >
                {t('navigation')}
                <a
                  href={cmsPath(
                    `/admin/navigation?target=${locale.code}` as `/${string}`
                  )}
                >
                  {t('editMenu')}
                </a>
              </li>
              {#each otherMissing(readiness) as item (item)}
                <li>{item}</li>
              {/each}
            </ul>
            {#if readiness.ready && locale.status !== 'active'}
              <p class="language-ready">{t('ready')}</p>
            {/if}
            {#each readiness.warnings as warning (warning)}
              <p class="field-help">{warning}</p>
            {/each}
            <p>
              {t('pagesTranslated', {
                available: format.number(
                  readiness.coverage.recommendedPages.available
                ),
                expected: format.number(
                  readiness.coverage.recommendedPages.expected
                )
              })}
              <a
                href={cmsPath(
                  `/admin/pages?target=${locale.code}` as `/${string}`
                )}
              >
                {t('translatePages')}
              </a>
            </p>
          </div>
        {/if}

        {#if !isPrimary}
          <form
            method="POST"
            action="?/update"
            {@attach enhanceForm()}
            onsubmit={(event) =>
              confirmStatus(
                event,
                locale.status === 'active'
                  ? t('returnToDraftConfirm', { language: locale.nativeName })
                  : t('makeLiveConfirm', { language: locale.nativeName })
              )}
          >
            <input type="hidden" name="code" value={locale.code} />
            <input
              type="hidden"
              name="lockVersion"
              value={locale.lockVersion}
            />
            <input
              type="hidden"
              name="status"
              value={locale.status === 'active' ? 'draft' : 'active'}
            />
            <input
              type="hidden"
              name="intent"
              value={locale.status === 'active' ? 'deactivate' : 'activate'}
            />
            {#if locale.status === 'active'}
              <button class="button-secondary" type="submit">
                {t('returnToDraft')}
              </button>
            {:else}
              <button
                class="button-primary"
                type="submit"
                disabled={!readiness?.ready}
              >
                {t('makeLive')}
              </button>
            {/if}
          </form>
        {/if}

        <details class="language-details">
          <summary>{t('details')}</summary>
          <form method="POST" action="?/update" {@attach enhanceForm()}>
            <input type="hidden" name="code" value={locale.code} />
            <input
              type="hidden"
              name="lockVersion"
              value={locale.lockVersion}
            />
            <input type="hidden" name="status" value={locale.status} />
            <div class="field">
              <label for={`english-${locale.code}`}>{t('englishName')}</label>
              <input
                id={`english-${locale.code}`}
                name="englishName"
                value={locale.englishName}
                maxlength="120"
                required
              />
            </div>
            <div class="field">
              <label for={`native-${locale.code}`}>{t('nativeName')}</label>
              <input
                id={`native-${locale.code}`}
                name="nativeName"
                value={locale.nativeName}
                maxlength="120"
                lang={locale.code}
                dir={locale.direction}
                required
              />
            </div>
            <div class="field">
              <label for={`direction-${locale.code}`}>{t('direction')}</label>
              <select
                id={`direction-${locale.code}`}
                name="direction"
                value={locale.direction}
              >
                <option value="ltr">{t('leftToRight')}</option>
                <option value="rtl">{t('rightToLeft')}</option>
              </select>
            </div>
            <div class="field">
              <label for={`og-${locale.code}`}>{t('ogLocale')}</label>
              <input
                id={`og-${locale.code}`}
                name="ogLocale"
                value={locale.ogLocale}
                pattern={ogLocalePattern}
                aria-describedby={`og-help-${locale.code}`}
                required
              />
              <p class="field-help" id={`og-help-${locale.code}`}>
                {t('ogLocaleHelp')}
              </p>
            </div>
            <button class="button-secondary" type="submit">{t('save')}</button>
          </form>
        </details>
      </article>
    {/each}
  </section>

  <section class="editor-panel" aria-labelledby="add-language-title">
    <div class="section-title">
      <h2 id="add-language-title">{t('addLanguage')}</h2>
    </div>
    <form
      method="POST"
      action="?/create"
      class="language-create"
      {@attach enhanceForm()}
    >
      <input
        type="hidden"
        name="configurationLockVersion"
        value={administration.configuration.lockVersion}
      />
      <div class="field">
        <label for="new-language-code">{t('code')}</label>
        <input
          id="new-language-code"
          name="code"
          value={form?.action === 'create' ? (form.values?.code ?? '') : ''}
          maxlength="35"
          autocomplete="off"
          spellcheck="false"
          aria-describedby="new-language-code-help"
          required
        />
        <p class="field-help" id="new-language-code-help">{t('codeHelp')}</p>
      </div>
      <div class="field">
        <label for="new-language-english">{t('englishName')}</label>
        <input
          id="new-language-english"
          name="englishName"
          value={form?.action === 'create'
            ? (form.values?.englishName ?? '')
            : ''}
          maxlength="120"
          required
        />
      </div>
      <div class="field">
        <label for="new-language-native">{t('nativeName')}</label>
        <input
          id="new-language-native"
          name="nativeName"
          value={form?.action === 'create'
            ? (form.values?.nativeName ?? '')
            : ''}
          maxlength="120"
          required
        />
      </div>
      <div class="field">
        <label for="new-language-direction">{t('direction')}</label>
        <select id="new-language-direction" name="direction">
          <option value="ltr">{t('leftToRight')}</option>
          <option value="rtl">{t('rightToLeft')}</option>
        </select>
      </div>
      <div class="field">
        <label for="new-language-og">{t('ogLocale')}</label>
        <input
          id="new-language-og"
          name="ogLocale"
          value={form?.action === 'create' ? (form.values?.ogLocale ?? '') : ''}
          pattern={ogLocalePattern}
          aria-describedby="new-language-og-help"
          required
        />
        <p class="field-help" id="new-language-og-help">
          {t('ogLocaleHelp')}
        </p>
      </div>
      <button class="button-primary" type="submit">{t('add')}</button>
    </form>
  </section>
{/if}

<style>
  .language-list {
    display: grid;
    gap: var(--space-4, 1rem);
  }

  .language-card {
    display: grid;
    gap: var(--space-3, 0.75rem);
  }

  .language-card-heading h2 {
    margin: 0;
  }

  .language-card-heading p {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1ch;
    align-items: baseline;
    margin: 0.25rem 0 0;
  }

  .language-status {
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0 0.6em;
    font-size: 0.85em;
  }

  .language-live {
    font-weight: 600;
  }

  .language-readiness h3 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
  }

  .language-readiness ul {
    margin: 0;
    padding-inline-start: 1.25rem;
    display: grid;
    gap: 0.25rem;
  }

  .language-readiness li::marker {
    content: '○  ';
  }

  .language-readiness li.language-done::marker {
    content: '●  ';
  }

  .language-readiness a {
    margin-inline-start: 1ch;
  }

  .language-ready {
    font-weight: 600;
  }

  .language-details form,
  .language-create,
  .language-messages form {
    display: grid;
    gap: var(--space-3, 0.75rem);
    justify-items: start;
  }

  .language-details .field,
  .language-create .field,
  .language-message {
    justify-self: stretch;
    max-width: 40rem;
  }

  .language-message-group {
    border: 0;
    padding: 0;
    margin: 0 0 var(--space-4, 1rem);
    display: grid;
    gap: var(--space-3, 0.75rem);
    justify-self: stretch;
  }

  .language-message-group legend {
    font-weight: 600;
    margin-block-end: 0.5rem;
  }

  .language-message label {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1ch;
    align-items: baseline;
  }

  .language-message code {
    font-size: 0.8em;
    opacity: 0.75;
  }

  .language-message-missing {
    font-size: 0.85em;
    font-weight: 600;
  }
</style>
