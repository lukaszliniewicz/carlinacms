<script lang="ts">
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { redirectsText } from './redirects.text';

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();

  const t = useInterfaceText(redirectsText);
  const serverText = useServerText();
  const tc = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  const isPermanent = (code: number) => code === 301 || code === 308;
  const statusLabel = (code: number, withCode = false) => {
    if (withCode) {
      return isPermanent(code)
        ? t('permanentWithCode', { code })
        : t('temporaryWithCode', { code });
    }
    return isPermanent(code) ? t('permanent') : t('temporary');
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('structure')}</p>
    <h1>{t('title')}</h1>
    <p>
      {t('introduction')}
    </p>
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

<section class="editor-panel">
  <div class="section-title"><h2>{t('addRedirect')}</h2></div>
  <form method="POST" action="?/save" class="redirect-form">
    <label>
      {t('oldAddress')}
      <input
        name="fromPath"
        placeholder={t('oldAddressPlaceholder')}
        required
      />
    </label>
    <label>
      {t('newAddress')}
      <input name="toPath" placeholder={t('newAddressPlaceholder')} required />
    </label>
    <label>
      {t('status')}
      <select name="statusCode">
        <option value="308">{statusLabel(308, true)}</option>
        <option value="301">{statusLabel(301, true)}</option>
      </select>
    </label>
    <label class="checkbox-field">
      <input type="checkbox" name="active" checked />
      {t('active')}
    </label>
    <button class="button-primary" type="submit">{t('addRedirect')}</button>
  </form>
</section>

<section class="admin-section">
  <div class="section-title">
    <h2>{t('existingRedirects')}</h2>
    <span>{format.number(data.redirects.length)}</span>
  </div>
  <div class="redirect-list">
    {#each data.redirects as entry (entry.id)}
      <form method="POST" action="?/save" class={{ inactive: !entry.active }}>
        <input type="hidden" name="id" value={entry.id} />
        <input type="hidden" name="lockVersion" value={entry.lockVersion} />
        <label>
          {t('oldAddress')}
          <input name="fromPath" value={entry.fromPath} required />
        </label>
        <label>
          {t('newAddress')}
          <input name="toPath" value={entry.toPath} required />
        </label>
        <label>
          {t('status')}
          <select name="statusCode" value={String(entry.statusCode)}>
            <option value="308">{statusLabel(308, true)}</option>
            <option value="301">{statusLabel(301, true)}</option>
          </select>
        </label>
        <label class="checkbox-field">
          <input type="checkbox" name="active" checked={entry.active} />
          {t('active')}
        </label>
        <button class="button-secondary" type="submit">{tc('save')}</button>
        <button
          class="text-button"
          type="submit"
          formaction="?/toggle"
          name="active"
          value={entry.active ? 'false' : 'true'}
        >
          {entry.active ? t('deactivate') : t('activate')}
        </button>
      </form>
    {/each}
  </div>
</section>
