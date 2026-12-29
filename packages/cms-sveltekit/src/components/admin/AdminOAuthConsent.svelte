<script lang="ts">
  import { KeyRound, ShieldCheck } from '@lucide/svelte';
  import { authClient } from '@carlinacms/sveltekit/auth-client';
  import { serverCode } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { accountText } from './account.text';

  const {
    data
  }: {
    data: {
      siteName?: string;
      client: {
        id: string;
        name: string;
        uri?: string | null;
        logo?: string | null;
      };
      requestedScopes: readonly string[];
      preselectedScopes?: readonly string[];
      privilegedWithheld?: boolean;
    };
  } = $props();

  const t = useInterfaceText(accountText);
  const serverText = useServerText();

  // Without a preselection nothing is ticked: a client asks for every scope.
  const initialScopes = () => [...(data.preselectedScopes ?? [])];
  let selected = $state<string[]>(initialScopes());
  let busy = $state(false);
  let message = $state('');

  const scopeKeys = {
    'schema:read': 'scopeSchemaRead',
    'content:read': 'scopeContentRead',
    'content:write': 'scopeContentWrite',
    'translations:write': 'scopeTranslationsWrite',
    'content:publish': 'scopeContentPublish',
    'content:delete': 'scopeContentDelete',
    'media:read': 'scopeMediaRead',
    'media:write': 'scopeMediaWrite',
    'site:read': 'scopeSiteRead',
    'site:write': 'scopeSiteWrite',
    'users:read': 'scopeUsersRead',
    'users:write': 'scopeUsersWrite',
    'crm:read': 'scopeCrmRead',
    'crm:write': 'scopeCrmWrite',
    'crm:privacy': 'scopeCrmPrivacy',
    'booking:read': 'scopeBookingRead',
    'booking:write': 'scopeBookingWrite',
    'booking:attest': 'scopeBookingAttest',
    'payments:read': 'scopePaymentsRead',
    'payments:write': 'scopePaymentsWrite',
    'payments:refund': 'scopePaymentsRefund',
    'consent:read': 'scopeConsentRead',
    'consent:write': 'scopeConsentWrite',
    'consent:publish': 'scopeConsentPublish',
    'calendar:read': 'scopeCalendarRead',
    'calendar:write': 'scopeCalendarWrite',
    'credentials:manage': 'scopeCredentialsManage',
    offline_access: 'scopeOfflineAccess'
  } as const;

  const scopeDescription = (scope: string) => {
    const key = scopeKeys[scope as keyof typeof scopeKeys];
    return key ? t(key) : scope;
  };
  // Everything beyond everyday content work is marked: administrator scopes,
  // site and media writes, and any scope this screen does not know.
  const everydayScopes = new Set([
    'schema:read',
    'content:read',
    'content:write',
    'translations:write',
    'media:read',
    'site:read',
    'offline_access'
  ]);
  const highPrivilege = (scope: string) => !everydayScopes.has(scope);

  const decide = async (accept: boolean) => {
    busy = true;
    message = '';
    const result = await authClient.oauth2.consent({
      accept,
      scope: selected.join(' ')
    });
    busy = false;
    if (result.error) {
      message = serverText({
        code: serverCode('auth', result.error.code),
        message: result.error.message ?? t('authorizationCouldNotBeCompleted')
      });
      return;
    }
    const destination = (result.data as { url?: string } | undefined)?.url;
    if (destination) window.location.assign(destination);
  };
</script>

<svelte:head>
  <title>
    {t('authorizeClientTitle', {
      client: data.client.name,
      site: data.siteName ?? 'CMS'
    })}
  </title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<header class="admin-page-heading">
  <div>
    <h1>{t('authorizeClient', { client: data.client.name })}</h1>
    <p>{t('consentIntroduction')}</p>
  </div>
</header>

<section
  class="admin-section oauth-consent-card"
  aria-labelledby="oauth-consent-heading"
>
  <div class="oauth-client-heading">
    {#if data.client.logo}
      <img src={data.client.logo} alt="" width="56" height="56" />
    {:else}
      <KeyRound aria-hidden="true" />
    {/if}
    <div>
      <h2 id="oauth-consent-heading">{data.client.name}</h2>
      {#if data.client.uri}
        <a href={data.client.uri} target="_blank" rel="noreferrer external">
          {data.client.uri}
        </a>
      {/if}
      <p><code>{data.client.id}</code></p>
    </div>
  </div>

  {#if data.privilegedWithheld}
    <p class="form-status">
      {t('privilegedWithheld')}
    </p>
  {/if}

  <fieldset class="scope-grid oauth-scope-grid">
    <legend>{t('requestedPermissions')}</legend>
    {#each data.requestedScopes as scope (scope)}
      <label class={{ 'high-privilege': highPrivilege(scope) }}>
        <input type="checkbox" value={scope} bind:group={selected} />
        <span>
          <strong>{scope}</strong>
          <small>{scopeDescription(scope)}</small>
        </span>
      </label>
    {/each}
  </fieldset>

  <p class="oauth-consent-note">
    <ShieldCheck aria-hidden="true" />
    {t('consentNote')}
  </p>
  <p class="form-status" aria-live="polite">{message}</p>
  <div class="oauth-consent-actions">
    <button
      class="button-secondary"
      type="button"
      disabled={busy}
      onclick={() => decide(false)}
    >
      {t('deny')}
    </button>
    <button
      class="button-primary"
      type="button"
      disabled={busy || selected.length === 0}
      onclick={() => decide(true)}
    >
      {busy ? t('authorizing') : t('authorizeSelectedPermissions')}
    </button>
  </div>
</section>
