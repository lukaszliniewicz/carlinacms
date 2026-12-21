<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { Check, Copy, UserPlus } from '@lucide/svelte';
  import {
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { usersText } from './users.text';

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();
  const t = useInterfaceText(usersText);
  const serverText = useServerText();
  type RoleMessageKey = 'roleEditor' | 'rolePublisher' | 'roleAdmin';
  // Stored role values stay in the form; the words shown come from the
  // catalogue. A later role joins by adding one entry here.
  const roleMessageKeys: Readonly<Partial<Record<string, RoleMessageKey>>> = {
    editor: 'roleEditor',
    publisher: 'rolePublisher',
    admin: 'roleAdmin'
  };
  const roleLabel = (role: unknown) =>
    t(roleMessageKeys[String(role ?? 'editor')] ?? 'roleEditor');
  let copied = $state(false);
  const copyTemporaryPassword = async () => {
    const password = form?.temporaryPassword;
    if (!password) return;
    await navigator.clipboard.writeText(password);
    copied = true;
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('access')}</p>
    <h1>{t('heading')}</h1>
    <p>
      {t('introduction')}
    </p>
  </div>
</header>

<section class="editor-panel">
  <h2>{t('addUser')}</h2>
  <form method="POST" action="?/invite" {@attach enhanceForm()}>
    <div class="two-column-fields">
      <div class="field">
        <label for="invite-name">{t('name')}</label>
        <input
          id="invite-name"
          name="name"
          value={form?.values?.name ?? ''}
          autocomplete="name"
          required
        />
      </div>
      <div class="field">
        <label for="invite-email">{t('email')}</label>
        <input
          id="invite-email"
          name="email"
          type="email"
          value={form?.values?.email ?? ''}
          autocomplete="email"
          required
        />
      </div>
    </div>
    <div class="two-column-fields">
      <div class="field">
        <label for="invite-role">{t('role')}</label>
        <select id="invite-role" name="role">
          <option
            value="editor"
            selected={!['publisher', 'admin'].includes(form?.values?.role)}
          >
            {t('editorRoleOption')}
          </option>
          <option
            value="publisher"
            selected={form?.values?.role === 'publisher'}
          >
            {t('publisherRoleOption')}
          </option>
          <option value="admin" selected={form?.values?.role === 'admin'}>
            {t('adminRoleOption')}
          </option>
        </select>
      </div>
      <div class="field">
        <label for="provisioning-method">{t('accountSetup')}</label>
        <select id="provisioning-method" name="provisioningMethod">
          <option
            value="email_link"
            selected={(form?.values?.provisioningMethod ??
              data.defaultProvisioningMethod) === 'email_link'}
          >
            {t('emailLinkOption')}
          </option>
          <option
            value="temporary_password"
            selected={(form?.values?.provisioningMethod ??
              data.defaultProvisioningMethod) === 'temporary_password'}
          >
            {t('temporaryPasswordOption')}
          </option>
        </select>
        <p class="field-help">
          {t('temporaryPasswordHelp')}
        </p>
      </div>
    </div>
    <button class="button-primary" type="submit">
      <UserPlus aria-hidden="true" />{t('createAccount')}
    </button>
    <p class="form-status" aria-live="polite">
      {form?.message
        ? serverText({
            message: form.message,
            code: form.code,
            params: form.params
          })
        : ''}
    </p>
  </form>

  {#if form?.temporaryPassword}
    <section
      class="temporary-password-result"
      aria-labelledby="temporary-password-heading"
    >
      <h3 id="temporary-password-heading">{t('temporaryPassword')}</h3>
      <p>
        {t('shareTemporaryPassword', { email: form.createdEmail })}
      </p>
      <div class="copy-row">
        <code>{form.temporaryPassword}</code>
        <button
          class="button-secondary"
          type="button"
          onclick={copyTemporaryPassword}
        >
          {#if copied}<Check aria-hidden="true" />{t('copied')}{:else}<Copy
              aria-hidden="true"
            />{t('copy')}{/if}
        </button>
      </div>
    </section>
  {/if}
</section>

<section class="admin-section">
  <div class="section-title"><h2>{t('accounts')}</h2></div>
  <div class="admin-table-wrap">
    <table class="admin-table">
      <thead>
        <tr>
          <th>{t('name')}</th>
          <th>{t('email')}</th>
          <th>{t('access')}</th>
          <th>{t('setup')}</th>
          <th>{t('twoFactor')}</th>
          <th>{t('action')}</th>
        </tr>
      </thead>
      <tbody>
        {#each data.users as user (user.id)}
          <tr>
            <th scope="row">{user.name}</th>
            <td>{user.email}</td>
            <td>
              <span
                class={[
                  'status-pill',
                  {
                    'translation-outdated': user.banned,
                    'translation-current': !user.banned
                  }
                ]}
              >
                {user.banned ? t('banned') : roleLabel(user.role)}
              </span>
            </td>
            <td>
              {#if user.provisioning?.mustChangePassword}
                <span class="status-pill translation-outdated">
                  {t('passwordChangeRequired')}
                </span>
              {:else if user.provisioning?.method === 'temporary_password'}
                <span class="status-pill translation-current">
                  {t('temporaryPasswordChanged')}
                </span>
              {:else if user.provisioning?.method === 'email_link'}
                <span class="status-pill translation-current">
                  {t('emailSetup')}
                </span>
              {:else}
                <span class="status-pill">{t('existingAccount')}</span>
              {/if}
            </td>
            <td>
              {user.twoFactorEnabled
                ? t('twoFactorEnabled')
                : t('twoFactorNotConfigured')}
            </td>
            <td>
              <form
                method="POST"
                action="?/updateAccess"
                {@attach enhanceForm()}
                class="user-access-form"
              >
                <input type="hidden" name="id" value={user.id} />
                <input
                  type="hidden"
                  name="updatedAt"
                  value={new Date(user.updatedAt).toISOString()}
                />
                <select
                  name="role"
                  aria-label={t('roleForUser', { name: user.name })}
                >
                  <option
                    value="editor"
                    selected={!['publisher', 'admin'].includes(user.role)}
                  >
                    {t('roleEditor')}
                  </option>
                  <option
                    value="publisher"
                    selected={user.role === 'publisher'}
                  >
                    {t('rolePublisher')}
                  </option>
                  <option value="admin" selected={user.role === 'admin'}>
                    {t('roleAdmin')}
                  </option>
                </select>
                <button
                  class="button-secondary"
                  type="submit"
                  name="banned"
                  value={String(Boolean(user.banned))}
                >
                  {t('saveRole')}
                </button>
                <button
                  class="text-button"
                  type="submit"
                  name="banned"
                  value={user.banned ? 'false' : 'true'}
                >
                  {user.banned ? t('unban') : t('ban')}
                </button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
