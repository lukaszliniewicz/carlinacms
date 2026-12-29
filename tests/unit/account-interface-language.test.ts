// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import AdminLogin from '@carlinacms/sveltekit/components/admin/AdminLogin.svelte';
import AdminOAuthConsent from '@carlinacms/sveltekit/components/admin/AdminOAuthConsent.svelte';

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
  page.data = {};
});

describe('account screens in the interface language', () => {
  it('renders sign-in in Polish with the language menu below the card', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminLogin, {
      data: { siteName: 'Northstar', adminBrand: { name: 'Northstar' } }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Zaloguj się');
    expect(target.querySelector('.auth-site')?.textContent).toBe(
      'Edytor witryny Northstar'
    );
    expect(target.textContent).toContain(
      'Rejestracja publiczna jest wyłączona.'
    );
    expect(target.querySelector('label[for="login-email"]')?.textContent).toBe(
      'Adres e-mail'
    );
    expect(
      target.querySelector('label[for="login-password"]')?.textContent
    ).toBe('Hasło');
    expect(target.querySelector('button[type="submit"]')?.textContent).toBe(
      'Zaloguj się'
    );
    expect(target.querySelector('.auth-link')?.textContent).toContain(
      'Nie pamiętasz hasła?'
    );

    const email = target.querySelector<HTMLInputElement>('#login-email')!;
    expect(email.getAttribute('autocomplete')).toBe('username');
    const password = target.querySelector<HTMLInputElement>('#login-password')!;
    expect(password.getAttribute('autocomplete')).toBe('current-password');

    const languageMenu = target.querySelector(
      '.auth-language .interface-language'
    );
    expect(languageMenu).not.toBeNull();
    const select = target.querySelector<HTMLSelectElement>(
      '.auth-language select'
    )!;
    expect(select.value).toBe('pl');
    expect([...select.options].map((option) => option.value)).toEqual([
      'en',
      'pl',
      'de'
    ]);
  });

  it('puts the agent client name after a colon and translates scope descriptions', () => {
    page.data.interfaceLanguage = 'pl';
    const target = render(AdminOAuthConsent, {
      data: {
        siteName: 'Northstar',
        client: { id: 'client-1', name: 'My Agent' },
        requestedScopes: ['content:read', 'unknown:thing'],
        preselectedScopes: ['content:read'],
        askedScopes: ['content:read']
      }
    });

    expect(target.querySelector('h1')?.textContent).toBe('Autoryzuj: My Agent');
    expect(target.querySelector('legend')?.textContent).toBe('Uprawnienia');
    expect(
      [...target.querySelectorAll('.scope-asked')].map(
        (label) => label.closest('label')?.querySelector('input')?.value
      )
    ).toEqual(['content:read']);
    expect(target.textContent).toContain(
      'Odczyt stron, wersji roboczych, historii i stanu tłumaczeń.'
    );
    // An unknown scope keeps showing its raw identifier as the description.
    const labels = [...target.querySelectorAll('.oauth-scope-grid label')];
    const unknown = labels.find((label) =>
      label.textContent?.includes('unknown:thing')
    )!;
    expect(unknown.querySelector('small')?.textContent).toBe('unknown:thing');
    const ticked = [
      ...target.querySelectorAll<HTMLInputElement>('input:checked')
    ].map((input) => input.value);
    expect(ticked).toEqual(['content:read']);
    const buttons = [...target.querySelectorAll('button')].map((button) =>
      button.textContent?.trim()
    );
    expect(buttons).toContain('Odmów');
    expect(buttons).toContain('Autoryzuj wybrane uprawnienia');
  });
});
