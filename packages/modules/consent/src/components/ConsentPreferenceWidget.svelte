<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import {
    CONSENT_PREFERENCE_BROWSER_FORM_FIELDS,
    CONSENT_PREFERENCE_FORM_FIELDS,
    CONSENT_PREFERENCE_NOTICE_FIELD_PARTS,
    consentPreferenceNoticeFieldName,
    type ConsentPreferenceCatalogueModel,
    type ConsentPreferenceFormEnvelope,
    type ConsentPreferenceMessageResolver,
    type ConsentPreferenceWidgetError,
    type ConsentPreferenceWidgetLinks,
    type ConsentPreferenceWidgetMessageKeys
  } from '../public/contracts';

  const {
    catalogue,
    form,
    links,
    message,
    messageKeys,
    error
  }: {
    catalogue: ConsentPreferenceCatalogueModel;
    form: ConsentPreferenceFormEnvelope;
    links: ConsentPreferenceWidgetLinks;
    message: ConsentPreferenceMessageResolver;
    messageKeys: ConsentPreferenceWidgetMessageKeys;
    error?: ConsentPreferenceWidgetError;
  } = $props();

  const headingId = $derived(`consent-preferences-${catalogue.locale}`);
  const errorId = $derived(`${headingId}-error`);
</script>

<section class="consent-preference-widget" aria-labelledby={headingId}>
  <h2 id={headingId}>{message(messageKeys.title)}</h2>
  {#if messageKeys.description}
    <p>{message(messageKeys.description)}</p>
  {/if}

  {#if error}
    <p id={errorId} role="alert" tabindex="-1">
      {message(error.summaryMessageKey)}
    </p>
  {/if}

  <form
    method="post"
    action={form.action}
    aria-describedby={error ? errorId : undefined}
  >
    <input
      type="hidden"
      name={CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.csrf}
      value={form.csrfToken}
    />
    <input
      type="hidden"
      name={CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.idempotencyKey}
      value={form.idempotencyKey}
    />
    <input
      type="hidden"
      name={CONSENT_PREFERENCE_FORM_FIELDS.policyVersion}
      value={catalogue.policyVersion}
    />
    <input
      type="hidden"
      name={CONSENT_PREFERENCE_FORM_FIELDS.locale}
      value={catalogue.locale}
    />

    <fieldset>
      <legend>{message(messageKeys.necessaryLegend)}</legend>
      <label>
        <input
          type="checkbox"
          checked
          disabled
          aria-describedby={`${headingId}-necessary-description`}
        />
        {message(messageKeys.necessaryLabel)}
      </label>
      <p id={`${headingId}-necessary-description`}>
        {message(messageKeys.necessaryDescription)}
      </p>
    </fieldset>

    {#if catalogue.purposes.length > 0}
      <fieldset>
        <legend>{message(messageKeys.optionalLegend)}</legend>
        {#each catalogue.purposes as purpose (purpose.purposeCode)}
          {const purposeId = $derived(`${headingId}-${purpose.purposeCode}`)}
          {const purposeField = $derived(
            `${CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix}${purpose.purposeCode}`
          )}
          {const purposeError = $derived(
            error?.fieldMessageKeys?.[purposeField]
          )}
          <div>
            <label for={purposeId}>
              <input
                id={purposeId}
                type="checkbox"
                name={purposeField}
                value="granted"
                checked={purpose.selected === true}
                aria-describedby={[
                  purpose.descriptionMessageKey
                    ? `${purposeId}-description`
                    : undefined,
                  purposeError ? `${purposeId}-error` : undefined
                ]
                  .filter(Boolean)
                  .join(' ') || undefined}
              />
              {message(purpose.labelMessageKey)}
            </label>
            {#if purpose.descriptionMessageKey}
              <p id={`${purposeId}-description`}>
                {message(purpose.descriptionMessageKey)}
              </p>
            {/if}
            {#if purposeError}
              <p id={`${purposeId}-error`}>{message(purposeError)}</p>
            {/if}
            <input
              type="hidden"
              name={consentPreferenceNoticeFieldName(
                purpose.purposeCode,
                CONSENT_PREFERENCE_NOTICE_FIELD_PARTS[0]
              )}
              value={purpose.notice.documentCode}
            />
            <input
              type="hidden"
              name={consentPreferenceNoticeFieldName(
                purpose.purposeCode,
                CONSENT_PREFERENCE_NOTICE_FIELD_PARTS[1]
              )}
              value={purpose.notice.versionLabel}
            />
            <input
              type="hidden"
              name={consentPreferenceNoticeFieldName(
                purpose.purposeCode,
                CONSENT_PREFERENCE_NOTICE_FIELD_PARTS[2]
              )}
              value={purpose.notice.locale}
            />
            <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external and fragment destinations are preserved. -->
            <a
              href={purpose.notice.href.startsWith('/') &&
              !purpose.notice.href.startsWith('//')
                ? cmsPath(purpose.notice.href as `/${string}`)
                : purpose.notice.href}
            >
              {message(purpose.notice.labelMessageKey)}
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          </div>
        {/each}
      </fieldset>
    {/if}

    <nav aria-label={message(messageKeys.linksLabel)}>
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external and fragment destinations are preserved. -->
      <a
        href={links.policy.href.startsWith('/') &&
        !links.policy.href.startsWith('//')
          ? cmsPath(links.policy.href as `/${string}`)
          : links.policy.href}
      >
        {message(links.policy.labelMessageKey)}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {#if links.settings}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external and fragment destinations are preserved. -->
        <a
          href={links.settings.href.startsWith('/') &&
          !links.settings.href.startsWith('//')
            ? cmsPath(links.settings.href as `/${string}`)
            : links.settings.href}
        >
          {message(links.settings.labelMessageKey)}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/if}
    </nav>

    <div class="consent-preference-actions">
      <button
        type="submit"
        name={CONSENT_PREFERENCE_FORM_FIELDS.submitIntent}
        value="necessary-only"
      >
        {message(messageKeys.necessaryOnly)}
      </button>
      <button
        type="submit"
        name={CONSENT_PREFERENCE_FORM_FIELDS.submitIntent}
        value="save"
      >
        {message(messageKeys.saveChoices)}
      </button>
    </div>
  </form>
</section>
