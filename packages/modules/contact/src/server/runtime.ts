import { eq } from 'drizzle-orm';
import type {
  ApplicationModuleRuntime,
  ModuleLocaleReadinessContribution
} from '@carlinacms/core/application-runtime';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { siteSettings } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  contactOrganizationProfile,
  contactSettingsKeys,
  readContactSettings
} from '../settings';
import {
  withContactLocaleMessages,
  type ContactLocaleMessages
} from '../messages';
import { contactEditorNoticeCode, type ContactSettings } from '../types';

export interface ContactRuntimeConfiguration {
  fallbackSettings?(locale: string): Partial<ContactSettings>;
  fallbackMessages?(locale: string): Partial<ContactLocaleMessages>;
  settingsUpdatePath?(locale: string): string;
}

function decorateContactPage(
  page: CorePageContent<string>
): CorePageContent<string> {
  if (page.kind !== 'contact') return page;
  return {
    ...page,
    seo: {
      ...page.seo,
      structuredData: {
        type: 'ContactPage',
        idSuffix: 'page',
        aboutOrganization: true
      }
    }
  };
}

export function createContactApplicationRuntime(
  configuration: ContactRuntimeConfiguration = {}
): ApplicationModuleRuntime {
  return {
    moduleId: 'contact',

    async decoratePublicLayout(state) {
      const fallback = configuration.fallbackSettings?.(state.locale) ?? {};
      const contactSettings = {
        ...fallback,
        ...readContactSettings(state.settings)
      } as ContactSettings;
      return {
        ...state,
        messages: withContactLocaleMessages(
          state.messages,
          state.locale,
          'en',
          configuration.fallbackMessages?.(state.locale)
        ),
        organization: contactOrganizationProfile({
          ...contactSettings,
          siteName: String(state.settings.siteName ?? '')
        })
      };
    },

    async decoratePage(page) {
      return decorateContactPage(page);
    },

    async resolvePageData({ page, layout }) {
      if (page.kind !== 'contact') return undefined;
      const fallback = configuration.fallbackSettings?.(page.locale) ?? {};
      const settings = {
        ...fallback,
        ...readContactSettings(layout?.settings ?? {})
      } as ContactSettings;
      const navigation = layout?.navigation ?? [];
      const privacyHref =
        navigation.find(
          (item) =>
            item.area === 'footer' && /\/(privacy|datenschutz)$/.test(item.href)
        )?.href ?? `/${page.locale}/privacy`;
      return {
        settings,
        privacyHref,
        startedAt: Date.now(),
        settingsUpdateUrl: configuration.settingsUpdatePath?.(page.locale),
        // The editor chrome turns `code` into a message in the interface
        // language. The English fields stay for callers that render the
        // notice themselves.
        editorNotice: {
          code: contactEditorNoticeCode,
          eyebrow: 'Shared contact information',
          heading: 'The contact card and form text are edited separately',
          description:
            'Keep the page body for supporting copy. Address, telephone, email and form labels use Contact settings.',
          href: `/admin/settings?target=${encodeURIComponent(page.locale)}#localized-settings`,
          label: 'Edit contact settings'
        }
      };
    },

    async localeReadiness(locale): Promise<ModuleLocaleReadinessContribution> {
      let payload: Record<string, unknown> = {
        ...(configuration.fallbackSettings?.(locale) ?? {})
      };
      if (db) {
        const [record] = await db
          .select({
            payload: siteSettings.payload
          })
          .from(siteSettings)
          .where(eq(siteSettings.locale, locale))
          .limit(1);
        if (record) {
          payload = {
            ...payload,
            ...fromJsonColumn<Record<string, unknown>>(record.payload)
          };
        }
      }
      const missingKeys = contactSettingsKeys.filter(
        (key) => !String(payload[key] ?? '').trim()
      );
      return {
        moduleId: 'contact',
        coverageKey: 'contactSettings',
        coverage: {
          available: contactSettingsKeys.length - missingKeys.length,
          expected: contactSettingsKeys.length,
          missingKeys
        },
        blocking: missingKeys.length > 0,
        missing: missingKeys.length ? ['contactSettings'] : [],
        warnings: missingKeys.length
          ? [
              `${missingKeys.length} required Contact setting${missingKeys.length === 1 ? ' is' : 's are'} missing.`
            ]
          : []
      };
    }
  };
}

export const contactApplicationRuntime = createContactApplicationRuntime();
