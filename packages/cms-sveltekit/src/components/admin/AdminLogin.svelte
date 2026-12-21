<script lang="ts">
  import { goto } from '$app/navigation';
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
  let password = $state('');
  let message = $state('');
  let busy = $state(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    busy = true;
    message = '';
    try {
      const result = await authClient.signIn.email({
        email,
        password
      });
      if (result.error) {
        message = serverText({
          code: serverCode('auth', result.error.code),
          message: result.error.message ?? t('signInFailed')
        });
        return;
      }
      if (
        (result.data as { twoFactorRedirect?: boolean } | null)
          ?.twoFactorRedirect
      ) {
        await goto(cmsPath('/admin/two-factor'));
        return;
      }
      const current = await authClient.getSession();
      if (current.error || !current.data?.user || !current.data?.session) {
        message = t('sessionNotStarted');
        return;
      }
      window.location.assign(cmsPath('/admin'));
    } catch {
      message = t('signInUnreachable');
    } finally {
      busy = false;
    }
  };
</script>

<svelte:head>
  <title>{t('loginTitle', { site: data.siteName })}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<AdminAuthShell
  title={t('signIn')}
  description={t('loginDescription')}
  brand={data.adminBrand}
>
  <form class="auth-form" onsubmit={submit}>
    <div class="field">
      <label for="login-email">{t('email')}</label>
      <input
        id="login-email"
        type="email"
        bind:value={email}
        autocomplete="username"
        required
      />
    </div>
    <div class="field">
      <label for="login-password">{t('password')}</label>
      <input
        id="login-password"
        type="password"
        bind:value={password}
        autocomplete="current-password"
        required
      />
    </div>
    <p class="form-status" aria-live="polite">{message}</p>
    <button class="button-primary" type="submit" disabled={busy}>
      {busy ? t('signingIn') : t('signIn')}
    </button>
  </form>
  <a class="auth-link" href={cmsPath('/admin/forgot-password')}>
    {t('forgotPassword')}
  </a>
</AdminAuthShell>
