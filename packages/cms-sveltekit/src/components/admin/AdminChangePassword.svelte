<script lang="ts">
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import AdminAuthShell from './AdminAuthShell.svelte';
  import { accountText } from './account.text';

  const {
    data,
    form
  }: {
    data: any;
    form?: { message?: string; code?: string; params?: any } | null;
  } = $props();
  const t = useInterfaceText(accountText);
  const serverText = useServerText();
</script>

<svelte:head>
  <title
    >{t('setYourPasswordTitle', {
      editorName:
        data.editorName ?? t('editorName', { site: data.siteName ?? 'CMS' })
    })}</title
  >
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<AdminAuthShell
  title={t('setYourPassword')}
  description={t('temporaryPasswordAccepted')}
  brand={data.adminBrand}
>
  <form class="auth-form" method="POST" action="?/change">
    <div class="field">
      <label for="new-password">{t('newPassword')}</label>
      <input
        id="new-password"
        name="newPassword"
        type="password"
        minlength="12"
        maxlength="128"
        autocomplete="new-password"
        required
      />
      <p class="field-help">
        {t('passwordGuidance')}
      </p>
    </div>
    <div class="field">
      <label for="confirm-password">{t('confirmNewPassword')}</label>
      <input
        id="confirm-password"
        name="confirmPassword"
        type="password"
        minlength="12"
        maxlength="128"
        autocomplete="new-password"
        required
      />
    </div>
    <p class="form-status" role="alert">
      {form?.message
        ? serverText({
            message: form.message,
            code: form.code,
            params: form.params
          })
        : ''}
    </p>
    <button class="button-primary" type="submit">
      {t('savePasswordAndContinue')}
    </button>
  </form>
</AdminAuthShell>
