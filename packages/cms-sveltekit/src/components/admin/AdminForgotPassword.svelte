<script lang="ts">
  import { cmsPath } from '../../kit-compat';
  import { authClient } from '@carlinacms/sveltekit/auth-client';
  import { serverCode } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import AdminAuthShell from './AdminAuthShell.svelte';
  import { accountText } from './account.text';

  const { data }: { data: any } = $props();
  const t = useInterfaceText(accountText);
  const serverText = useServerText();
  let email = $state('');
  let message = $state('');
  let busy = $state(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    busy = true;
    try {
      const result = await (authClient as any).requestPasswordReset({
        email,
        redirectTo: '/admin/reset-password'
      });
      message = result?.error
        ? serverText({
            code: serverCode('auth', result.error.code),
            message: result.error.message ?? t('resetRequestFailed')
          })
        : t('resetLinkSent');
    } catch {
      message = t('resetRequestFailed');
    } finally {
      busy = false;
    }
  };
</script>

<svelte:head>
  <title>{t('resetPasswordTitle', { site: data.siteName })}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<AdminAuthShell
  title={t('resetPassword')}
  description={t('resetPasswordDescription')}
  brand={data.adminBrand}
>
  <form class="auth-form" onsubmit={submit}>
    <div class="field">
      <label for="reset-email">{t('email')}</label>
      <input
        id="reset-email"
        type="email"
        bind:value={email}
        autocomplete="email"
        required
      />
    </div>
    <button class="button-primary" type="submit" disabled={busy}>
      {busy ? t('sending') : t('sendResetLink')}
    </button>
    <p class="form-status" aria-live="polite">{message}</p>
  </form>
  <a class="auth-link" href={cmsPath('/admin/login')}>{t('returnToSignIn')}</a>
</AdminAuthShell>
