<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Pathname } from '$app/types';
  import { ExternalLink, Info, Pencil, Save, X } from '@lucide/svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import {
    contactEditorNoticeCode,
    type ContactEditorNotice,
    type ContactSettings
  } from '../types';
  import { contactEditorText } from './contact-editor.text';

  type EditableContactSettings = ContactSettings & { lockVersion?: number };

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    mode,
    local = $bindable(),
    editing = $bindable(false),
    message = $bindable(''),
    settingsUpdateUrl,
    editorNotice
  }: {
    mode: 'trigger' | 'dialog' | 'notice';
    local: EditableContactSettings;
    editing?: boolean;
    message?: string;
    settingsUpdateUrl?: string;
    editorNotice?: ContactEditorNotice;
  } = $props();
  /* eslint-enable prefer-const */

  const t = useInterfaceText(contactEditorText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  let saving = $state(false);

  const save = async () => {
    saving = true;
    message = '';
    try {
      if (!settingsUpdateUrl) throw new Error(t('notMounted'));
      const response = await fetch(settingsUpdateUrl, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contactName: local.contactName,
          contactStreet: local.contactStreet,
          contactPostalCode: local.contactPostalCode,
          contactCity: local.contactCity,
          contactPhoneDisplay: local.contactPhoneDisplay,
          contactPhone: local.contactPhone,
          contactEmail: local.contactEmail,
          lockVersion: local.lockVersion
        })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('couldNotSaveDirectContact'));
      local = { ...local, ...data.payload, lockVersion: data.lockVersion };
      editing = false;
      message = data.message;
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('couldNotSaveDirectContact');
    } finally {
      saving = false;
    }
  };

  const noticeText = $derived(
    editorNotice?.code === contactEditorNoticeCode
      ? {
          eyebrow: t('editorNoticeEyebrow'),
          heading: t('editorNoticeHeading'),
          description: t('editorNoticeDescription'),
          label: t('editorNoticeLabel')
        }
      : editorNotice
        ? {
            eyebrow: editorNotice.eyebrow ?? '',
            heading: editorNotice.heading ?? '',
            description: editorNotice.description ?? '',
            label: editorNotice.label ?? ''
          }
        : undefined
  );
</script>

{#if mode === 'trigger'}
  <button
    class="inline-edit-trigger"
    type="button"
    onclick={() => (editing = !editing)}
    aria-label={t('editDirectContactDetails')}
    lang={format.language}
  >
    <Pencil aria-hidden="true" />{t('directContact')}
  </button>
{:else if mode === 'notice' && editorNotice && noticeText}
  <section
    class="module-settings-notice contact-editor-notice"
    aria-labelledby="contact-editor-notice-heading"
    lang={format.language}
  >
    <Info aria-hidden="true" />
    <div>
      <p class="eyebrow">{noticeText.eyebrow}</p>
      <h2 id="contact-editor-notice-heading">{noticeText.heading}</h2>
      <p>{noticeText.description}</p>
    </div>
    {#if editorNotice.href.startsWith('/') && !editorNotice.href.startsWith('//')}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Only internal paths reach this branch and they use resolve(); the rule does not see through the Pathname assertion. -->
      <a class="button-secondary" href={resolve(editorNotice.href as Pathname)}>
        {noticeText.label}
        <ExternalLink aria-hidden="true" />
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {:else}
      <a class="button-secondary" href={editorNotice.href} rel="external">
        {noticeText.label}
        <ExternalLink aria-hidden="true" />
      </a>
    {/if}
  </section>
{:else if mode === 'dialog' && editing}
  <section
    class="contact-settings-dialog"
    aria-labelledby="contact-settings-heading"
    lang={format.language}
  >
    <div class="contact-settings-card">
      <header>
        <div>
          <span class="eyebrow">{t('directContactEyebrow')}</span>
          <h2 id="contact-settings-heading">{t('directContact')}</h2>
          <p>{t('directContactDescription')}</p>
        </div>
        <button type="button" onclick={() => (editing = false)}>
          <X aria-hidden="true" /><span class="visually-hidden">
            {t('closeDirectContactEditor')}
          </span>
        </button>
      </header>
      <fieldset>
        <legend>{t('contactDetailsLegend')}</legend>
        <div class="field">
          <label for="contact-name">{t('nameFieldLabel')}</label><input
            id="contact-name"
            bind:value={local.contactName}
          />
        </div>
        <div class="field">
          <label for="contact-street">{t('streetLabel')}</label><input
            id="contact-street"
            bind:value={local.contactStreet}
          />
        </div>
        <div class="two-column-fields">
          <div class="field">
            <label for="contact-postcode">{t('postcodeLabel')}</label><input
              id="contact-postcode"
              bind:value={local.contactPostalCode}
            />
          </div>
          <div class="field">
            <label for="contact-city">{t('cityLabel')}</label><input
              id="contact-city"
              bind:value={local.contactCity}
            />
          </div>
        </div>
        <div class="field">
          <label for="contact-phone-display">
            {t('displayedPhoneLabel')}
          </label><input
            id="contact-phone-display"
            bind:value={local.contactPhoneDisplay}
          />
        </div>
        <div class="field">
          <label for="contact-phone">{t('phoneNumberLabel')}</label><input
            id="contact-phone"
            bind:value={local.contactPhone}
          />
        </div>
        <div class="field">
          <label for="contact-email">{t('emailFieldLabel')}</label><input
            id="contact-email"
            type="email"
            bind:value={local.contactEmail}
          />
        </div>
      </fieldset>
      <p class="form-status" aria-live="polite">{message}</p>
      <button
        class="button-primary"
        type="button"
        onclick={save}
        disabled={saving}
      >
        <Save aria-hidden="true" />{saving
          ? common('saving')
          : t('saveDirectContact')}
      </button>
    </div>
  </section>
{/if}
