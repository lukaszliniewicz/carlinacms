// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { page } from '$app/state';
import ContactForm from '@carlinacms/module-contact/components/ContactForm.svelte';
import ContactSection from '@carlinacms/module-contact/components/ContactSection.svelte';
import ContactFormEditorChrome from '@carlinacms/module-contact/components/ContactFormEditorChrome.svelte';
import ContactSectionEditorChrome from '@carlinacms/module-contact/components/ContactSectionEditorChrome.svelte';
import { createContactApplicationRuntime } from '@carlinacms/module-contact/server/runtime';
import { contactEditorNoticeCode } from '@carlinacms/module-contact/types';
import type { ContactSettings } from '@carlinacms/module-contact/types';

const mounted: Array<Record<string, unknown>> = [];
function render(
  component: Parameters<typeof mount>[0],
  props: Record<string, unknown>
) {
  const target = document.createElement('div');
  document.body.append(target);
  const view = flushSync(() =>
    mount(component as never, { target, props: props as never })
  );
  mounted.push(view as Record<string, unknown>);
  return target;
}

const settings: ContactSettings & { lockVersion: number } = {
  contactName: 'Example Organization',
  contactStreet: '1 Example Street',
  contactPostalCode: '10000',
  contactCity: 'Example City',
  contactPhoneDisplay: '+1 234 567',
  contactPhone: '+1234567',
  contactEmail: 'contact@example.test',
  contactFormHeading: 'Write to us',
  contactFormIntro: 'We will reply soon.',
  contactNameLabel: 'Name',
  contactEmailLabel: 'Email',
  contactMessageLabel: 'Message',
  contactSubmitLabel: 'Send',
  contactRequiredLabel: 'Required',
  lockVersion: 1
};

afterEach(async () => {
  for (const view of mounted.splice(0)) await unmount(view);
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('the contact editor chrome in the interface language', () => {
  it('renders the form editor trigger and dialog in Polish', () => {
    page.data.interfaceLanguage = 'pl';

    const triggerHost = render(ContactFormEditorChrome, {
      mode: 'trigger',
      local: { ...settings }
    });
    const trigger = triggerHost.querySelector('button')!;
    expect(trigger.getAttribute('aria-label')).toBe(
      'Edytuj tekst formularza kontaktowego'
    );
    expect(trigger.textContent).toContain('Formularz wiadomości');
    expect(trigger.getAttribute('lang')).toBe('pl');

    const dialogHost = render(ContactFormEditorChrome, {
      mode: 'dialog',
      local: { ...settings },
      editing: true,
      settingsUpdateUrl: '/settings/en'
    });
    expect(dialogHost.textContent).toContain('Osobny blok treści');
    expect(dialogHost.textContent).toContain('Formularz wiadomości');
    expect(dialogHost.textContent).toContain('Tekst formularza');
    expect(dialogHost.textContent).toContain('Zapisz tekst formularza');
    expect(
      dialogHost.querySelector('label[for="form-heading"]')?.textContent
    ).toBe('Nagłówek');
    expect(dialogHost.textContent).not.toContain('Save form text');
  });

  it('renders the direct contact editor in Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const dialogHost = render(ContactSectionEditorChrome, {
      mode: 'dialog',
      local: { ...settings },
      editing: true,
      settingsUpdateUrl: '/settings/en'
    });
    expect(dialogHost.textContent).toContain('Kontakt bezpośredni');
    expect(dialogHost.textContent).toContain('Zapisz kontakt bezpośredni');
    expect(
      dialogHost.querySelector('label[for="contact-city"]')?.textContent
    ).toBe('Miasto');
    expect(dialogHost.textContent).not.toContain('Save direct contact');
  });

  it('turns the server notice code into a Polish catalogue message', async () => {
    page.data.interfaceLanguage = 'pl';
    const runtime = createContactApplicationRuntime({
      fallbackSettings: () => settings
    });
    const data = (await runtime.resolvePageData?.({
      page: {
        id: 'contact-en',
        seedKey: 'page:contact',
        pageGroupId: 'contact',
        locale: 'en',
        slug: 'contact',
        kind: 'contact',
        status: 'published' as const,
        translationStatus: 'current' as const,
        h1: 'Contact',
        introduction: 'Get in touch.',
        bodyHtml: '<p>Supporting copy.</p>',
        seo: { title: 'Contact', description: '', socialImageAlt: '' },
        updatedAt: '2026-10-12T10:00:00.000Z',
        lockVersion: 1
      },
      editMode: true
    })) as { editorNotice: Record<string, string> };
    expect(data.editorNotice).toMatchObject({
      code: contactEditorNoticeCode,
      href: '/admin/settings?target=en#localized-settings',
      label: 'Edit contact settings'
    });

    const host = render(ContactSectionEditorChrome, {
      mode: 'notice',
      local: { ...settings },
      editorNotice: data.editorNotice
    });
    expect(host.textContent).toContain('Wspólne informacje kontaktowe');
    expect(host.textContent).toContain(
      'Karta kontaktu i tekst formularza są edytowane osobno'
    );
    expect(host.textContent).toContain('Edytuj ustawienia kontaktu');
    expect(host.querySelector('a')?.getAttribute('href')).toBe(
      '/admin/settings?target=en#localized-settings'
    );
    expect(host.textContent).not.toContain('Shared contact information');
  });

  it('keeps the public form out of the interface catalogue', async () => {
    const root = path.resolve(
      process.cwd(),
      'packages/modules/contact/src/components'
    );
    for (const file of ['ContactForm.svelte', 'ContactSection.svelte']) {
      const source = await readFile(path.join(root, file), 'utf8');
      expect(source, file).not.toContain('contact-editor.text');
      expect(source, file).not.toContain('use-interface-text');
      expect(source, file).toMatch(
        /import\(['"]\.\/Contact(?:Form|Section)EditorChrome\.svelte['"]\)/u
      );
    }
  });

  it('renders the public form messages from settings and messages, not the interface language', () => {
    page.data.interfaceLanguage = 'pl';
    const host = render(ContactForm, {
      locale: 'en',
      settings: { ...settings },
      privacyHref: '/en/privacy',
      startedAt: 0
    });
    expect(host.querySelector('#contact-form-heading')?.textContent).toBe(
      'Write to us'
    );
    expect(host.querySelector('button[type="submit"]')?.textContent).toContain(
      'Send'
    );
    expect(host.querySelector('.inline-edit-trigger')).toBeNull();
  });

  it('lazy-loads the editor chrome only in edit mode', async () => {
    page.data.interfaceLanguage = 'pl';
    const host = render(ContactSection, {
      locale: 'en',
      settings: { ...settings },
      privacyHref: '/en/privacy',
      startedAt: 0,
      editMode: true,
      settingsUpdateUrl: '/settings/en',
      editorNotice: {
        code: contactEditorNoticeCode,
        href: '/admin/settings?target=en#localized-settings'
      }
    });
    await vi.waitFor(
      () => {
        expect(host.textContent).toContain('Kontakt bezpośredni');
        expect(host.textContent).toContain('Formularz wiadomości');
        expect(host.textContent).toContain(
          'Karta kontaktu i tekst formularza są edytowane osobno'
        );
      },
      { timeout: 5000 }
    );
    expect(host.textContent).toContain('Write to us');
  });
});
