<script lang="ts">
  import { enhanceForm } from '@carlinacms/sveltekit/forms';
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import { Mail, Send } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import type { LocaleCode } from '@carlinacms/core/content-types';
  import {
    fallbackContactLocaleMessages,
    type ContactLocaleMessages
  } from '../messages';
  import type { ContactSettings } from '../types';

  const {
    locale,
    settings,
    messages = fallbackContactLocaleMessages(locale),
    privacyHref,
    startedAt,
    form,
    editMode = false,
    settingsUpdateUrl,
    onsettingschange
  }: {
    locale: LocaleCode;
    settings: ContactSettings & { lockVersion?: number };
    messages?: ContactLocaleMessages;
    privacyHref: string;
    startedAt: number;
    form?: any;
    editMode?: boolean;
    settingsUpdateUrl?: string;
    onsettingschange?: (
      settings: ContactSettings & { lockVersion?: number }
    ) => void;
  } = $props();

  let local = $state({ ...untrack(() => settings) });
  let editing = $state(false);
  let editorMessage = $state('');
  let summary = $state<HTMLDivElement>();
  const t = $derived({
    heading: local.contactFormHeading,
    intro: local.contactFormIntro,
    name: local.contactNameLabel,
    email: local.contactEmailLabel,
    message: local.contactMessageLabel,
    submit: local.contactSubmitLabel,
    required: local.contactRequiredLabel,
    summary: messages.contactCorrection,
    privacy: messages.privacyExplanation
  });

  $effect(() => {
    if (!editing && settings.lockVersion !== local.lockVersion)
      local = { ...settings };
  });
</script>

<section
  class={[
    'contact-form-section inline-edit-region',
    { 'inline-edit-active': editing }
  ]}
  aria-labelledby="contact-form-heading"
>
  {#if editMode && settingsUpdateUrl}
    {#await import('./ContactFormEditorChrome.svelte') then chrome}
      <chrome.default
        mode="trigger"
        bind:local
        bind:editing
        bind:editorMessage
        {settingsUpdateUrl}
        {onsettingschange}
      />
    {/await}
  {/if}
  <div class="section-heading">
    <Mail aria-hidden="true" />
    <div>
      <h2 id="contact-form-heading">{t.heading}</h2>
      <p id="form-instructions">{t.intro}</p>
    </div>
  </div>
  {#if form?.fieldErrors}
    <div class="error-summary" tabindex="-1" bind:this={summary} role="alert">
      <strong>{t.summary}</strong>
      <ul>
        {#each Object.entries(form.fieldErrors) as [field, messages] (field)}<li>
            <a href={`#${field}`}>{(messages as string[])[0]}</a>
          </li>{/each}
      </ul>
    </div>
  {/if}
  <div
    class={[
      'form-status',
      { 'form-success': form?.success, 'form-error': form && !form.success }
    ]}
    aria-live="polite"
  >
    {form?.message ?? ''}
  </div>
  <form
    method="POST"
    action="?/contact"
    {@attach enhanceForm(() => async ({ update }) => {
      await update({ reset: false });
      requestAnimationFrame(() => summary?.focus());
    })}
    aria-describedby="form-instructions privacy-acknowledgement"
    novalidate
  >
    <input type="hidden" name="startedAt" value={startedAt} />
    <div class="honeypot" hidden>
      <label for="website">Website</label><input
        id="website"
        name="website"
        tabindex="-1"
        autocomplete="off"
      />
    </div>
    <div class="contact-form-grid">
      <div class="field">
        <label for="name">{t.name} <span>({t.required})</span></label><input
          id="name"
          name="name"
          autocomplete="name"
          required
          value={form?.values?.name ?? ''}
          aria-invalid={form?.fieldErrors?.name ? 'true' : undefined}
          aria-describedby={form?.fieldErrors?.name ? 'name-error' : undefined}
        />{#if form?.fieldErrors?.name}<p id="name-error" class="field-error">
            {form.fieldErrors.name[0]}
          </p>{/if}
      </div>
      <div class="field">
        <label for="email">{t.email} <span>({t.required})</span></label><input
          id="email"
          name="email"
          type="email"
          inputmode="email"
          autocomplete="email"
          required
          value={form?.values?.email ?? ''}
          aria-invalid={form?.fieldErrors?.email ? 'true' : undefined}
          aria-describedby={form?.fieldErrors?.email
            ? 'email-error'
            : undefined}
        />{#if form?.fieldErrors?.email}<p id="email-error" class="field-error">
            {form.fieldErrors.email[0]}
          </p>{/if}
      </div>
    </div>
    <div class="field">
      <label for="message">
        {t.message} <span>({t.required})</span>
      </label><textarea
        id="message"
        name="message"
        rows="9"
        required
        aria-invalid={form?.fieldErrors?.message ? 'true' : undefined}
        aria-describedby={form?.fieldErrors?.message
          ? 'message-error'
          : undefined}>{form?.values?.message ?? ''}</textarea
      >{#if form?.fieldErrors?.message}<p
          id="message-error"
          class="field-error"
        >
          {form.fieldErrors.message[0]}
        </p>{/if}
    </div>
    <p id="privacy-acknowledgement" class="contact-privacy-note">
      {t.privacy}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); external and fragment destinations are preserved. -->
      <a
        href={privacyHref.startsWith('/') && !privacyHref.startsWith('//')
          ? cmsPath(privacyHref as `/${string}`)
          : privacyHref}
        data-sveltekit-reload
      >
        {messages.privacyNotice}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </p>
    <button class="button-primary" type="submit">
      {t.submit}<Send aria-hidden="true" size={19} />
    </button>
  </form>
</section>

{#if editorMessage}<p class="form-status" aria-live="polite">
    {editorMessage}
  </p>{/if}

{#if editing}
  {#await import('./ContactFormEditorChrome.svelte') then chrome}
    <chrome.default
      mode="dialog"
      bind:local
      bind:editing
      bind:editorMessage
      {settingsUpdateUrl}
      {onsettingschange}
    />
  {/await}
{/if}
