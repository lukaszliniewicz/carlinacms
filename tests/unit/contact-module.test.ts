import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  registeredMessageKeys
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { contactCmsModule } from '@carlinacms/module-contact/definition';
import {
  contactLocaleMessageKeys,
  fallbackContactLocaleMessages
} from '@carlinacms/module-contact/messages';
import {
  contactSettingsKeys,
  contactSettingsNamespace
} from '@carlinacms/module-contact/settings';
import { createContactRouteAction } from '@carlinacms/module-contact/server/action';
import { createContactApplicationRuntime } from '@carlinacms/module-contact/server/runtime';
import type { ContactSettings } from '@carlinacms/module-contact/types';
import {
  noContactApplicationRuntime,
  noContactCmsRegistry,
  noContactOperationRegistry
} from '../fixtures/no-contact/application';

const settings: ContactSettings = {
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
  contactRequiredLabel: 'Required'
};

const page = {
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
  seo: {
    title: 'Contact',
    description: 'Get in touch.',
    socialImageAlt: 'Contact'
  },
  updatedAt: '2026-07-24T00:00:00.000Z',
  lockVersion: 1
};

function contactRequest(startedAt: number, website = '') {
  const form = new FormData();
  form.set('name', 'Example Sender');
  form.set('email', 'sender@example.test');
  form.set('message', 'A sufficiently long contact message.');
  form.set('website', website);
  form.set('startedAt', String(startedAt));
  return new Request('https://example.test/en/contact', {
    method: 'POST',
    body: form
  });
}

describe('Contact module', () => {
  it('owns its settings, messages, page type, and runtime contributions', () => {
    const coreRegistry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule]
    });
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, contactCmsModule]
    });

    expect(contactSettingsNamespace).toMatchObject({
      id: 'contact.presentation',
      keys: contactSettingsKeys
    });
    expect(registry.getContentType('contact')).toMatchObject({
      moduleId: 'contact',
      seoContributionId: 'contact.seo.structured-data'
    });
    expect(registry.getContributions('configuration')).toHaveLength(1);
    expect(registry.getContributions('public-route')).toHaveLength(1);
    expect(registry.getContributions('seo')).toHaveLength(1);
    expect(registry.getContributions('locale-readiness')).toHaveLength(1);
    expect(new Set(registeredMessageKeys(registry))).toEqual(
      new Set([
        ...registeredMessageKeys(coreRegistry),
        ...contactLocaleMessageKeys
      ])
    );
  });

  it('owns spam checks and mail-request construction behind an adapter', async () => {
    const delivery = { send: vi.fn(async () => undefined) };
    const action = createContactRouteAction({
      delivery,
      subjectPrefix: 'Example contact',
      async getSettings() {
        return settings;
      },
      async getMessages() {
        return fallbackContactLocaleMessages('en');
      },
      async resolveLocale(locale) {
        return locale === 'en' ? locale : undefined;
      },
      now: () => 10_000,
      minimumCompletionTimeMs: 2_500
    });

    await expect(
      action({
        request: contactRequest(9_000),
        getClientAddress: () => '192.0.2.1',
        params: { locale: 'en' }
      })
    ).resolves.toMatchObject({ success: true });
    expect(delivery.send).not.toHaveBeenCalled();

    await expect(
      action({
        request: contactRequest(1_000),
        getClientAddress: () => '192.0.2.1',
        params: { locale: 'en' }
      })
    ).resolves.toMatchObject({ success: true });
    expect(delivery.send).toHaveBeenCalledWith({
      to: 'contact@example.test',
      replyTo: 'sender@example.test',
      subject: 'Example contact — Example Sender',
      text: 'Name: Example Sender\nEmail: sender@example.test\nLanguage: en\n\nA sufficiently long contact message.'
    });
  });

  it('decorates only Contact pages and exposes route-level component data', async () => {
    const runtime = createContactApplicationRuntime({
      fallbackSettings: () => settings,
      settingsUpdatePath: (locale) => `/settings/${locale}`
    });
    const decorated = await runtime.decoratePage?.(page);
    expect(decorated?.seo.structuredData).toMatchObject({
      type: 'ContactPage',
      aboutOrganization: true
    });

    const layout = await runtime.decoratePublicLayout?.({
      locale: 'en',
      messages: {},
      navigation: [
        {
          id: 'privacy',
          locale: 'en',
          area: 'footer',
          label: 'Privacy',
          href: '/en/privacy',
          order: 0
        }
      ],
      settings: {
        siteName: 'Example',
        ...settings
      }
    });
    expect(layout?.organization).toMatchObject({
      name: 'Example Organization',
      siteName: 'Example',
      email: 'contact@example.test'
    });
    await expect(
      runtime.resolvePageData?.({
        page,
        layout,
        editMode: false
      })
    ).resolves.toMatchObject({
      settings,
      privacyHref: '/en/privacy',
      settingsUpdateUrl: '/settings/en'
    });
  });

  it('keeps News and People composable when Contact is not selected', async () => {
    expect(noContactCmsRegistry.modules.map((module) => module.id)).toEqual([
      'core',
      'news',
      'people'
    ]);
    expect(noContactCmsRegistry.getContentType('contact')).toBeUndefined();
    expect(
      noContactOperationRegistry.operations.some(
        ({ definition }) => definition.moduleId === 'contact'
      )
    ).toBe(false);
    expect(
      noContactApplicationRuntime.modules.map((module) => module.moduleId)
    ).toEqual(['news', 'people']);
    expect(await noContactApplicationRuntime.decoratePage(page)).toBe(page);
  });
});
