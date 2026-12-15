<script lang="ts">
  import { authClient } from '@carlinacms/sveltekit/auth-client';
  import { ShieldCheck } from '@lucide/svelte';
  import { serverCode } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { accountText } from './account.text';

  const {
    data
  }: {
    data: Record<string, any>;
  } = $props();
  const t = useInterfaceText(accountText);
  const serverText = useServerText();
  let password = $state('');
  let code = $state('');
  let setup = $state<any>(null);
  let message = $state('');
  const enable = async (event: SubmitEvent) => {
    event.preventDefault();
    const result = await authClient.twoFactor.enable({ password });
    if (result.error) {
      message = serverText({
        code: serverCode('auth', result.error.code),
        message: result.error.message ?? t('couldNotStartSetup')
      });
    } else {
      setup = result.data;
      message = t('addAccountToAuthenticator');
    }
  };
  const verify = async (event: SubmitEvent) => {
    event.preventDefault();
    const result = await authClient.twoFactor.verifyTotp({
      code,
      trustDevice: false
    });
    if (result.error) {
      message = serverText({
        code: serverCode('auth', result.error.code),
        message: result.error.message ?? t('codeNotAcceptedShort')
      });
    } else {
      message = t('twoFactorNowEnabled');
      location.href = '/admin';
    }
  };
</script>

<svelte:head>
  <title
    >{t('securityTitle', {
      site: data.siteName ?? data.editorName ?? 'CMS'
    })}</title
  >
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('account')}</p>
    <h1>{t('security')}</h1>
    <p>
      {t('securityIntroduction')}
    </p>
  </div>
</header>

<section class="editor-panel security-card">
  <ShieldCheck aria-hidden="true" />
  <h2>{t('authenticatorSetup')}</h2>
  {#if data.user?.twoFactorEnabled}
    <p>{t('twoFactorEnabled')}</p>
  {:else}
    <form onsubmit={enable}>
      <div class="field">
        <label for="security-password">{t('confirmYourPassword')}</label>
        <input
          id="security-password"
          type="password"
          bind:value={password}
          autocomplete="current-password"
          required
        />
      </div>
      <button class="button-primary" type="submit">{t('startSetup')}</button>
    </form>
    {#if setup}
      <div class="totp-setup">
        <p><strong>{t('authenticatorUri')}</strong></p>
        <code>{setup.totpURI}</code>
        <p>{t('backupCodesInstruction')}</p>
        <ul>
          {#each setup.backupCodes ?? [] as backup (backup)}
            <li><code>{backup}</code></li>
          {/each}
        </ul>
      </div>
      <form onsubmit={verify}>
        <div class="field">
          <label for="security-code">{t('sixDigitCode')}</label>
          <input
            id="security-code"
            bind:value={code}
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern="[0-9]{6}"
            required
          />
        </div>
        <button class="button-primary" type="submit"
          >{t('verifyAndEnable')}</button
        >
      </form>
    {/if}
  {/if}
  <p class="form-status" aria-live="polite">{message}</p>
</section>
