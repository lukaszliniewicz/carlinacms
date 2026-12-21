<script lang="ts">
  import { cmsPath } from '../../kit-compat';
  import { page } from '$app/state';
  import { authClient } from '@carlinacms/sveltekit/auth-client';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import { serverCode } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import AdminAuthShell from './AdminAuthShell.svelte';
  import { accountText } from './account.text';

  const { data }: { data: any } = $props();
  const t = useInterfaceText(accountText);
  const tc = useInterfaceText(commonText);
  const serverText = useServerText();
  let password = $state('');
  let message = $state('');
  let completed = $state(false);
  let busy = $state(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const token = page.url.searchParams.get('token');
    if (!token) {
      message = t('resetLinkIncomplete');
      return;
    }
    busy = true;
    try {
      const result = await (authClient as any).resetPassword({
        newPassword: password,
        token
      });
      completed = !result.error;
      message = result.error
        ? serverText({
            code: serverCode('auth', result.error.code),
            message: result.error.message ?? t('passwordCouldNotBeSet')
          })
        : t('passwordSet');
    } catch {
      message = t('resetPasswordUnreachable');
    } finally {
      busy = false;
    }
  };
</script>

<svelte:head>
  <title>{t('choosePasswordTitle', { site: data.siteName })}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<AdminAuthShell
  title={t('choosePassword')}
  description={t('passwordGuidance')}
  brand={data.adminBrand}
>
  <form class="auth-form" onsubmit={submit}>
    <div class="field">
      <label for="new-password">{t('newPassword')}</label>
      <input
        id="new-password"
        type="password"
        bind:value={password}
        minlength="12"
        maxlength="128"
        autocomplete="new-password"
        required
      />
    </div>
    <button class="button-primary" type="submit" disabled={busy}>
      {busy ? tc('saving') : t('setPassword')}
    </button>
    <p class="form-status" aria-live="polite">{message}</p>
  </form>
  {#if completed}
    <a class="auth-link" href={cmsPath('/admin/login')}>{t('signIn')}</a>
  {/if}
</AdminAuthShell>
