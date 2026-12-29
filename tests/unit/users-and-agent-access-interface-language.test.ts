// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminAgentAccess from '@carlinacms/sveltekit/components/admin/AdminAgentAccess.svelte';
import AdminUsers from '@carlinacms/sveltekit/components/admin/AdminUsers.svelte';

const mounted: Array<Record<string, unknown>> = [];
function render<Props extends Record<string, unknown>>(
  component: Parameters<typeof mount>[0],
  props: Props
) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(component as never, { target, props: props as never })
  );
  mounted.push(view as Record<string, unknown>);
  return target;
}

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('people and agent access in Polish', () => {
  it('renders users and invitations in Polish with role words', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminUsers, {
      data: {
        siteName: 'Przykład',
        defaultProvisioningMethod: 'email_link',
        users: [
          {
            id: 'user-1',
            name: 'Anna Kowalska',
            email: 'anna@example.org',
            role: 'editor',
            banned: false,
            updatedAt: '2026-12-01T10:00:00.000Z',
            provisioning: { method: 'email_link', mustChangePassword: false },
            twoFactorEnabled: true
          },
          {
            id: 'user-3',
            name: 'Cezary Lis',
            email: 'cezary@example.org',
            role: 'publisher',
            banned: false,
            updatedAt: '2026-12-01T10:00:00.000Z',
            provisioning: { method: 'email_link', mustChangePassword: false },
            twoFactorEnabled: false
          },
          {
            id: 'user-2',
            name: 'Ben Nowak',
            email: 'ben@example.org',
            role: 'admin',
            banned: false,
            updatedAt: '2026-12-01T10:00:00.000Z',
            provisioning: { method: undefined, mustChangePassword: false },
            twoFactorEnabled: false
          }
        ]
      }
    });

    expect(target.querySelector('h1')!.textContent).toContain(
      'Użytkownicy i zaproszenia'
    );
    expect(target.textContent).toContain('Dodaj konto');
    expect(target.textContent).toContain(
      'Redakcja – wersje robocze, tłumaczenia i media'
    );
    expect(target.textContent).toContain(
      'Administracja – publikowanie, konta, wersje i usuwanie'
    );
    const roles = [...target.querySelectorAll('.status-label')].map((role) =>
      role.textContent?.trim()
    );
    expect(roles).toContain('Redakcja');
    expect(roles).toContain('Administracja');
    expect(roles).toContain('Redakcja naczelna');
    // A publisher's row keeps its role, so saving it does not demote them.
    const publisherRole = target.querySelector<HTMLSelectElement>(
      'select[aria-label="Rola tego konta: Cezary Lis"]'
    )!;
    expect(publisherRole.value).toBe('publisher');
    expect(
      [
        ...target.querySelectorAll<HTMLOptionElement>('#invite-role option')
      ].map((option) => option.value)
    ).toEqual(['editor', 'publisher', 'admin']);
    expect(roles).not.toContain('editor');
    expect(roles).not.toContain('admin');
    expect(target.textContent).toContain('Konfiguracja pocztą e-mail');
    expect(target.textContent).toContain('Istniejące konto');
    expect(target.textContent).toContain('Włączone');
    expect(target.textContent).toContain('Nieskonfigurowane');
    expect(target.textContent).toContain('Zapisz rolę');
    expect(target.textContent).toContain('Zablokuj');
    expect(target.textContent).not.toContain('Add a user');
    expect(target.textContent).not.toContain('Save role');
  });

  it('renders agent access in Polish with formatted dates and code scopes', () => {
    page.data.interfaceLanguage = 'pl';
    const client = {
      name: 'Codex',
      filename: 'config.toml',
      nextStep: 'Server step.',
      config: '[server]'
    };
    const target = render(AdminAgentAccess, {
      data: {
        scopes: ['content:read', 'content:write', 'content:publish'],
        connection: {
          siteName: 'Przykład',
          endpoint: 'https://example.org/agent',
          protectedResourceMetadata: 'https://example.org/meta',
          clients: { codex: client, opencode: client, antigravity: client }
        },
        profiles: {
          reader: ['content:read'],
          editor: ['content:read', 'content:write'],
          'full-content': ['content:publish']
        },
        oauthConsents: [
          {
            id: 'consent-1',
            clientId: 'client-1',
            clientName: 'My agent app',
            userName: 'Anna Kowalska',
            scopes: ['content:read', 'offline_access'],
            choosableScopes: ['content:read', 'content:publish'],
            canAdd: true
          },
          {
            id: 'consent-2',
            clientId: 'client-2',
            clientName: 'Their agent app',
            userName: 'Ben Nowak',
            scopes: ['content:read'],
            choosableScopes: ['content:read'],
            canAdd: false
          }
        ],
        keys: [
          {
            id: 'key-1',
            name: 'Translation job',
            tokenPrefix: 'abt_example',
            scopes: ['content:write'],
            expiresAt: '2027-03-04T12:00:00.000Z',
            revokedAt: null
          }
        ]
      }
    });

    expect(target.querySelector('h1')!.textContent).toContain(
      'Połącz agenta AI'
    );
    expect(target.textContent).toContain(
      'Zaloguj się za pomocą aplikacji agenta'
    );
    expect(target.textContent).toContain('Adres połączenia');
    expect(target.textContent).toContain('Połączone aplikacje');
    expect(target.textContent).toContain('Hasła aplikacji');
    expect(target.textContent).toContain('Wygasa:');
    expect(target.textContent).toContain('30 dni');
    expect(target.textContent).toContain('90 dni');
    expect(target.textContent).toContain('1 rok');
    expect(target.textContent).not.toContain('Connect an AI agent');
    expect(target.textContent).not.toContain('OAuth');
    expect(target.textContent).not.toContain('MCP endpoint');
    const codeTexts = [...target.querySelectorAll('code')].map((code) =>
      code.textContent?.trim()
    );
    expect(codeTexts).toContain('content:read');
    expect(codeTexts).toContain('content:write');
    expect(codeTexts).toContain('content:publish');
    expect(target.textContent).toContain(
      'Publikowanie sprawdzonych wersji roboczych w publicznej witrynie.'
    );
    const open = (index: number) =>
      flushSync(() =>
        [...target.querySelectorAll('button')]
          .filter(
            (button) => button.textContent?.trim() === 'Zmień uprawnienia'
          )
          .at(index)!
          .click()
      );
    open(0);
    const panel = target.querySelector<HTMLFormElement>(
      'form[action="?/updateOAuth"]'
    )!;
    const boxes = [
      ...panel.querySelectorAll<HTMLInputElement>('input[name="scopes"]')
    ];
    expect(boxes.map((box) => [box.value, box.checked])).toEqual([
      ['content:read', true],
      ['content:publish', false]
    ]);
    expect(
      panel.querySelector<HTMLInputElement>('input[name="id"]')?.value
    ).toBe('consent-1');
    // Opening another app's permissions replaces the first panel.
    open(0);
    expect(
      target.querySelectorAll('form[action="?/updateOAuth"]')
    ).toHaveLength(1);
    expect(target.textContent).toContain('Tę aplikację połączyła inna osoba');
    // The renamed preset must still choose its scopes.
    const fullAccess = [...target.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Pełny dostęp')
    )!;
    expect(() => flushSync(() => fullAccess.click())).not.toThrow();
    expect(fullAccess.classList.contains('active')).toBe(true);
  });
});
