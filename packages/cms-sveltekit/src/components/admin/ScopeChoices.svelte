<script lang="ts">
  import { useInterfaceText } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { accountText } from './account.text';

  /** The permissions an agent may be given, one tick box each. */
  /* eslint-disable prefer-const -- Read-only and writable bindable props share one reactive declaration. */
  let {
    legend,
    scopes,
    askedScopes = [],
    name,
    selected = $bindable()
  }: {
    legend: string;
    scopes: readonly string[];
    /** Marked as asked for by the app. */
    askedScopes?: readonly string[];
    /** The form field name, where the choice is sent with a form. */
    name?: string;
    selected: string[];
  } = $props();
  /* eslint-enable prefer-const */

  const t = useInterfaceText(accountText);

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
</script>

<fieldset class="scope-grid oauth-scope-grid">
  <legend>{legend}</legend>
  {#each scopes as scope (scope)}
    <label class={{ 'high-privilege': highPrivilege(scope) }}>
      <input type="checkbox" {name} value={scope} bind:group={selected} />
      <span>
        <strong><code>{scope}</code></strong>
        <small>{scopeDescription(scope)}</small>
        {#if askedScopes.includes(scope)}
          <small class="scope-asked">{t('scopeAskedFor')}</small>
        {/if}
      </span>
    </label>
  {/each}
</fieldset>
