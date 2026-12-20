<script lang="ts">
  import { Pencil, Save, X } from '@lucide/svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { ContactSettings } from '../types';
  import { contactEditorText } from './contact-editor.text';

  type EditableContactSettings = ContactSettings & { lockVersion?: number };

  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    mode,
    local = $bindable(),
    editing = $bindable(false),
    editorMessage = $bindable(''),
    settingsUpdateUrl,
    onsettingschange
  }: {
    mode: 'trigger' | 'dialog';
    local: EditableContactSettings;
    editing?: boolean;
    editorMessage?: string;
    settingsUpdateUrl?: string;
    onsettingschange?: (settings: EditableContactSettings) => void;
  } = $props();
  /* eslint-enable prefer-const */

  const t = useInterfaceText(contactEditorText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  let saving = $state(false);

  const saveFormSettings = async () => {
    saving = true;
    editorMessage = '';
    try {
      if (!settingsUpdateUrl) throw new Error(t('notMounted'));
      const response = await fetch(settingsUpdateUrl, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contactFormHeading: local.contactFormHeading,
          contactFormIntro: local.contactFormIntro,
          contactNameLabel: local.contactNameLabel,
          contactEmailLabel: local.contactEmailLabel,
          contactMessageLabel: local.contactMessageLabel,
          contactSubmitLabel: local.contactSubmitLabel,
          contactRequiredLabel: local.contactRequiredLabel,
          lockVersion: local.lockVersion
        })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('couldNotSaveFormText'));
      local = { ...local, ...data.payload, lockVersion: data.lockVersion };
      onsettingschange?.(local);
      editing = false;
      editorMessage = data.message;
    } catch (cause) {
      editorMessage =
        cause instanceof Error ? cause.message : t('couldNotSaveFormText');
    } finally {
      saving = false;
    }
  };
</script>

{#if mode === 'trigger'}
  <button
    class="inline-edit-trigger"
    type="button"
    onclick={() => (editing = true)}
    aria-label={t('editContactFormText')}
    lang={format.language}
  >
    <Pencil aria-hidden="true" />{t('messageForm')}
  </button>
{:else if editing}
  <section
    class="contact-settings-dialog"
    aria-labelledby="form-settings-heading"
    lang={format.language}
  >
    <div class="contact-settings-card">
      <header>
        <div>
          <span class="eyebrow">{t('formEditorEyebrow')}</span>
          <h2 id="form-settings-heading">{t('messageForm')}</h2>
          <p>{t('formEditorDescription')}</p>
        </div>
        <button type="button" onclick={() => (editing = false)}>
          <X aria-hidden="true" /><span class="visually-hidden">
            {t('closeFormEditor')}
          </span>
        </button>
      </header>
      <fieldset>
        <legend>{t('formTextLegend')}</legend>
        <div class="field">
          <label for="form-heading">{t('headingLabel')}</label><input
            id="form-heading"
            bind:value={local.contactFormHeading}
          />
        </div>
        <div class="field">
          <label for="form-intro">{t('instructionsLabel')}</label><textarea
            id="form-intro"
            bind:value={local.contactFormIntro}
            rows="3"></textarea>
        </div>
        <div class="two-column-fields">
          <div class="field">
            <label for="form-name">{t('nameLabel')}</label><input
              id="form-name"
              bind:value={local.contactNameLabel}
            />
          </div>
          <div class="field">
            <label for="form-email">{t('emailLabel')}</label><input
              id="form-email"
              bind:value={local.contactEmailLabel}
            />
          </div>
          <div class="field">
            <label for="form-message">{t('messageLabel')}</label><input
              id="form-message"
              bind:value={local.contactMessageLabel}
            />
          </div>
          <div class="field">
            <label for="form-submit">{t('submitLabel')}</label><input
              id="form-submit"
              bind:value={local.contactSubmitLabel}
            />
          </div>
          <div class="field">
            <label for="form-required">{t('requiredMarkerLabel')}</label><input
              id="form-required"
              bind:value={local.contactRequiredLabel}
            />
          </div>
        </div>
      </fieldset>
      <p class="form-status" aria-live="polite">{editorMessage}</p>
      <button
        class="button-primary"
        type="button"
        onclick={saveFormSettings}
        disabled={saving}
      >
        <Save aria-hidden="true" />{saving
          ? common('saving')
          : t('saveFormText')}
      </button>
    </div>
  </section>
{/if}
