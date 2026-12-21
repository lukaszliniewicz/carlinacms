<script lang="ts">
  import { untrack } from 'svelte';
  import type { LocaleCode } from '@carlinacms/core/content-types';
  import {
    fallbackContactLocaleMessages,
    type ContactLocaleMessages
  } from '../messages';
  import type { ContactEditorNotice, ContactSettings } from '../types';
  import ContactForm from './ContactForm.svelte';

  type EditableContactSettings = ContactSettings & { lockVersion?: number };

  const {
    locale,
    settings,
    messages = fallbackContactLocaleMessages(locale),
    privacyHref,
    startedAt,
    form,
    editMode = false,
    settingsUpdateUrl,
    editorNotice
  }: {
    locale: LocaleCode;
    settings: EditableContactSettings;
    messages?: ContactLocaleMessages;
    privacyHref: string;
    startedAt: number;
    form?: any;
    editMode?: boolean;
    settingsUpdateUrl?: string;
    editorNotice?: ContactEditorNotice;
  } = $props();
  let local = $state({ ...untrack(() => settings) });
  let editing = $state(false);
  let message = $state('');

  const updateSettings = (next: EditableContactSettings) => {
    local = { ...next };
  };
</script>

<section class="contact-section">
  <aside
    class={[
      'content-highlight accent-soft contact-highlight inline-edit-region',
      { 'inline-edit-active': editing }
    ]}
  >
    <span class="highlight-kicker">{messages.directContact}</span>
    <h2>{messages.getInTouch}</h2>
    <address>
      <strong>{local.contactName}</strong><br />
      {local.contactStreet}<br />{local.contactPostalCode}
      {local.contactCity}<br />
      <a href={`tel:${local.contactPhone}`}>{local.contactPhoneDisplay}</a><br
      />
      <a href={`mailto:${local.contactEmail}`}>{local.contactEmail}</a>
    </address>
    {#if editMode && settingsUpdateUrl}
      {#await import('./ContactSectionEditorChrome.svelte') then chrome}
        <chrome.default
          mode="trigger"
          bind:local
          bind:editing
          bind:message
          {settingsUpdateUrl}
        />
      {/await}
    {/if}
  </aside>
  <ContactForm
    {locale}
    {messages}
    settings={local}
    {privacyHref}
    {startedAt}
    {form}
    {editMode}
    {settingsUpdateUrl}
    onsettingschange={updateSettings}
  />
</section>

{#if editMode && editorNotice}
  {#await import('./ContactSectionEditorChrome.svelte') then chrome}
    <chrome.default
      mode="notice"
      bind:local
      bind:editing
      bind:message
      {settingsUpdateUrl}
      {editorNotice}
    />
  {/await}
{/if}

{#if message}<p class="form-status" aria-live="polite">{message}</p>{/if}

{#if editing}
  {#await import('./ContactSectionEditorChrome.svelte') then chrome}
    <chrome.default
      mode="dialog"
      bind:local
      bind:editing
      bind:message
      {settingsUpdateUrl}
    />
  {/await}
{/if}
