<script lang="ts">
  import ScopeChoices from './ScopeChoices.svelte';
  import StatusLabel from './StatusLabel.svelte';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { agentAccessText } from './agent-access.text';

  type AgentClientKey = 'codex' | 'opencode' | 'antigravity';
  type AgentClient = {
    readonly name: string;
    readonly filename: string;
    readonly nextStep: string;
    readonly config: string;
  };
  type AgentData = {
    readonly scopes: readonly string[];
    readonly connection: {
      readonly siteName: string;
      readonly endpoint: string;
      readonly protectedResourceMetadata: string;
      readonly clients: Record<AgentClientKey, AgentClient>;
    };
    readonly profiles: Record<
      'reader' | 'editor' | 'full-content',
      readonly string[]
    >;
    readonly oauthConsents: readonly {
      readonly id: string;
      readonly clientId: string;
      readonly clientName?: string | null;
      readonly userName?: string | null;
      readonly userEmail?: string | null;
      readonly scopes: readonly string[];
      /** What this administrator may leave or tick; absent hides the change. */
      readonly choosableScopes?: readonly string[];
      readonly canAdd?: boolean;
    }[];
    readonly keys: readonly {
      readonly id: string;
      readonly name: string;
      readonly tokenPrefix: string;
      readonly scopes: readonly string[];
      readonly expiresAt?: string | Date | null;
      readonly revokedAt?: string | Date | null;
    }[];
  };
  const {
    data,
    form
  }: {
    data: AgentData;
    form?: any;
  } = $props();
  const t = useInterfaceText(agentAccessText);
  const serverText = useServerText();
  const format = useInterfaceFormat();
  let selectedClient = $state<AgentClientKey>('codex');
  let selectedProfile = $state<'reader' | 'editor' | 'full-content'>('editor');
  // form state intentionally snapshots the loaded default profile
  // svelte-ignore state_referenced_locally
  let selectedScopes = $state<string[]>([...data.profiles.editor]);
  let copied = $state('');
  let discoveryState = $state<'idle' | 'testing' | 'ready' | 'error'>('idle');
  let discoveryMessage = $state('');
  const client = $derived(data.connection.clients[selectedClient]);
  // One connected app at a time shows its permissions for changing.
  let changing = $state('');
  let changedScopes = $state<string[]>([]);

  function chooseProfile(profile: 'reader' | 'editor' | 'full-content') {
    selectedProfile = profile;
    selectedScopes = [...data.profiles[profile]];
  }
  function startChanging(consent: AgentData['oauthConsents'][number]) {
    changedScopes = (consent.choosableScopes ?? []).filter((scope) =>
      consent.scopes.includes(scope)
    );
    changing = consent.id;
  }
  async function copy(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    copied = label;
    window.setTimeout(() => {
      if (copied === label) copied = '';
    }, 1800);
  }
  async function testDiscovery() {
    discoveryState = 'testing';
    discoveryMessage = '';
    try {
      const response = await fetch(data.connection.protectedResourceMetadata, {
        headers: { Accept: 'application/json' }
      });
      const metadata = await response.json();
      if (
        !response.ok ||
        metadata.resource !== data.connection.endpoint ||
        !metadata.authorization_servers?.length
      ) {
        throw new Error(t('connectionDetailsIncomplete'));
      }
      discoveryState = 'ready';
      discoveryMessage = t('connectionTestPassed');
    } catch (cause) {
      discoveryState = 'error';
      discoveryMessage =
        cause instanceof Error
          ? cause.message
          : t('connectionCouldNotBeChecked');
    }
  }
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.connection.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <h1>{t('heading')}</h1>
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

{#if form?.appPassword}
  <section class="app-password-reveal" aria-labelledby="new-token-heading">
    <h2 id="new-token-heading">{t('newAppPasswordHeading')}</h2>
    <div class="copy-row">
      <code>{form.appPassword}</code>
      <button
        class="button-secondary"
        type="button"
        onclick={() => copy(form.appPassword, 'token')}
      >
        {copied === 'token' ? t('copied') : t('copy')}
      </button>
    </div>
    <p>{t('appPasswordStorage')}</p>
  </section>
{/if}

<section
  class="editor-panel connection-wizard"
  aria-labelledby="connect-heading"
>
  <div class="section-title">
    <div>
      <h2 id="connect-heading">{t('connectHeading')}</h2>
      <p>
        <strong>{t('recommended')}.</strong>
        {t('connectHelp')}
      </p>
    </div>
    <span class="plain-label">{t('browserSignIn')}</span>
  </div>
  <div class="connection-endpoint">
    <span>{t('connectionAddress')}</span>
    <code>{data.connection.endpoint}</code>
    <button
      class="button-secondary"
      type="button"
      onclick={() => copy(data.connection.endpoint, 'endpoint')}
    >
      {copied === 'endpoint' ? t('copied') : t('copy')}
    </button>
  </div>

  <div class="client-tabs" role="tablist" aria-label={t('agentApps')}>
    {#each Object.entries(data.connection.clients) as [key, entry] (key)}
      <button
        type="button"
        role="tab"
        aria-selected={selectedClient === key}
        class={{ active: selectedClient === key }}
        onclick={() => (selectedClient = key as typeof selectedClient)}
      >
        {entry.name}
      </button>
    {/each}
  </div>
  <div class="client-config" role="tabpanel">
    <div>
      <strong>{client.filename}</strong>
      <span>{t('pasteConfiguration')} {client.nextStep}</span>
    </div>
    <pre><code>{client.config}</code></pre>
    <div class="config-actions">
      <button
        class="button-secondary"
        type="button"
        onclick={() => copy(client.config, selectedClient)}
      >
        {copied === selectedClient
          ? t('copiedConfiguration')
          : t('copyClientConfiguration', { client: client.name })}
      </button>
      <button
        class="button-secondary"
        type="button"
        onclick={testDiscovery}
        disabled={discoveryState === 'testing'}
      >
        {discoveryState === 'testing' ? t('checking') : t('testConnection')}
      </button>
    </div>
    {#if discoveryMessage}
      <p
        class={{
          'connection-ok': discoveryState === 'ready',
          'connection-error': discoveryState === 'error'
        }}
        role="status"
      >
        {discoveryMessage}
      </p>
    {/if}
  </div>
</section>

<section class="editor-panel api-key-create" aria-labelledby="service-heading">
  <div class="section-title">
    <div>
      <h2 id="service-heading">{t('createAppPassword')}</h2>
      <p>
        <strong>{t('advanced')}.</strong>
        {t('createAppPasswordHelp')}
      </p>
    </div>
  </div>
  <form method="POST" action="?/create">
    <div class="field">
      <label for="key-name">{t('name')}</label>
      <input
        id="key-name"
        name="name"
        placeholder={t('namePlaceholder')}
        required
        maxlength="120"
      />
    </div>
    <div class="scope-presets" aria-label={t('permissionPresets')}>
      <button
        type="button"
        class={{ active: selectedProfile === 'reader' }}
        onclick={() => chooseProfile('reader')}
      >
        <strong>{t('readerPreset')}</strong><span>
          {t('readerPresetDescription')}
        </span>
      </button>
      <button
        type="button"
        class={{ active: selectedProfile === 'editor' }}
        onclick={() => chooseProfile('editor')}
      >
        <strong>{t('draftEditorPreset')}</strong><span>
          {t('draftEditorPresetDescription')}
        </span>
      </button>
      <button
        type="button"
        class={{ active: selectedProfile === 'full-content' }}
        onclick={() => chooseProfile('full-content')}
      >
        <strong>{t('fullAccessPreset')}</strong><span>
          {t('fullAccessPresetDescription')}
        </span>
      </button>
    </div>
    <ScopeChoices
      legend={t('permissions')}
      name="scopes"
      scopes={data.scopes}
      bind:selected={selectedScopes}
    />
    <div class="api-key-options">
      <div class="field">
        <label for="expires">{t('expiresAfter')}</label>
        <select id="expires" name="expiresInDays">
          <option value="30">{t('days', { count: 30 })}</option>
          <option value="90" selected>{t('days', { count: 90 })}</option>
          <option value="365">{t('oneYear')}</option>
        </select>
      </div>
      <div class="field">
        <label for="rate-limit">{t('requestsPerMinute')}</label>
        <input
          id="rate-limit"
          name="rateLimit"
          type="number"
          min="10"
          max="300"
          value="60"
        />
      </div>
    </div>
    <button class="button-primary" type="submit">
      {t('createAppPassword')}
    </button>
  </form>
</section>

<section class="admin-section">
  <div class="section-title">
    <h2>{t('connectedAppsHeading')}</h2>
    <span>{format.number(data.oauthConsents.length)}</span>
  </div>
  <div class="api-key-list">
    {#each data.oauthConsents as consent (consent.id)}
      <article>
        <div>
          <h3>{consent.clientName || t('unnamedConnectedApp')}</h3>
          <p>
            {consent.userName || consent.userEmail || t('unknownPerson')} ·
            <code>{consent.clientId}</code>
          </p>
          <p><code>{format.list(consent.scopes)}</code></p>
        </div>
        <div class="connected-app-actions">
          {#if consent.choosableScopes?.length && changing !== consent.id}
            <button
              class="button-secondary"
              type="button"
              onclick={() => startChanging(consent)}
            >
              {t('changePermissions')}
            </button>
          {/if}
          <form method="POST" action="?/revokeOAuth">
            <input type="hidden" name="id" value={consent.id} />
            <button class="button-secondary" type="submit">
              {t('revokeAccess')}
            </button>
          </form>
        </div>
        {#if changing === consent.id}
          <form
            class="connected-app-permissions"
            method="POST"
            action="?/updateOAuth"
          >
            <input type="hidden" name="id" value={consent.id} />
            <p>
              {consent.canAdd
                ? t('changePermissionsHelp')
                : t('onlyOwnerAddsPermissions')}
            </p>
            <ScopeChoices
              legend={t('permissions')}
              name="scopes"
              scopes={consent.choosableScopes ?? []}
              bind:selected={changedScopes}
            />
            <div class="oauth-consent-actions">
              <button
                class="button-secondary"
                type="button"
                onclick={() => (changing = '')}
              >
                {t('cancel')}
              </button>
              <button
                class="button-primary"
                type="submit"
                disabled={changedScopes.length === 0}
              >
                {t('savePermissions')}
              </button>
            </div>
          </form>
        {/if}
      </article>
    {/each}
    {#if data.oauthConsents.length === 0}
      <p class="empty-state">{t('noConnectedApps')}</p>
    {/if}
  </div>
</section>

<section class="admin-section">
  <div class="section-title">
    <h2>{t('appPasswordsHeading')}</h2>
    <span>{format.number(data.keys.length)}</span>
  </div>
  <div class="api-key-list">
    {#each data.keys as key (key.id)}
      <article>
        <div>
          <h3>{key.name}</h3>
          <p>
            <code>{key.tokenPrefix}…</code> ·
            <code>{format.list(key.scopes)}</code>
          </p>
          <p>
            {key.expiresAt
              ? t('expiresOn', {
                  date: format.date(key.expiresAt, { dateStyle: 'medium' })
                })
              : t('neverExpires')}
          </p>
        </div>
        {#if key.revokedAt}
          <StatusLabel kind="attention">{t('revoked')}</StatusLabel>
        {:else}
          <form method="POST" action="?/revoke">
            <input type="hidden" name="id" value={key.id} />
            <button class="button-secondary" type="submit">
              {t('revoke')}
            </button>
          </form>
        {/if}
      </article>
    {/each}
  </div>
</section>
