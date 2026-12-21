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
  let code = $state('');
  let message = $state('');
  let busy = $state(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    busy = true;
    message = '';
    try {
      const result = await authClient.twoFactor.verifyTotp({
        code,
        trustDevice: false
      });
      if (result.error) {
        message = serverText({
          code: serverCode('auth', result.error.code),
          message: result.error.message ?? t('codeNotAccepted')
        });
        return;
      }
      window.location.assign(cmsPath('/admin'));
    } catch {
      message = t('codeCheckFailed');
    } finally {
      busy = false;
    }
  };
</script>

<svelte:head>
  <title>{t('twoFactorTitle', { site: data.siteName })}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<AdminAuthShell
  title={t('verifySignIn')}
  description={t('twoFactorDescription')}
  brand={data.adminBrand}
>
  <form class="auth-form" onsubmit={submit}>
    <div class="field">
      <label for="totp-code">{t('authenticationCode')}</label>
      <input
        id="totp-code"
        name="code"
        inputmode="numeric"
        autocomplete="one-time-code"
        pattern={'[0-9]{6}'}
        maxlength="6"
        bind:value={code}
        required
      />
    </div>
    <p class="form-status" aria-live="polite">{message}</p>
    <button class="button-primary" type="submit" disabled={busy}>
      {busy ? t('verifying') : t('verify')}
    </button>
  </form>
</AdminAuthShell>
