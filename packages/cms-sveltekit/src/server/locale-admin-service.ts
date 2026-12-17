import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  missingLocaleMessageKeys,
  type LocaleMessages
} from '@carlinacms/sveltekit/i18n/messages';
import { registeredMessageKeys } from '@carlinacms/core/cms-registry';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import {
  validateLocaleStatusChange,
  primaryLocaleChangeRefusal
} from '@carlinacms/sveltekit/i18n/locale-rules';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  localeMessages,
  mediaAssetLocalizations,
  mediaAssets,
  pageGroups,
  siteConfiguration,
  siteLocales,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  getFallbackSiteConfiguration,
  getLocaleActivationReadiness,
  getSiteConfiguration,
  getSiteLocale,
  getSiteLocales,
  normalizeLocaleCode
} from '@carlinacms/sveltekit/server/locale';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

type LocaleAdminResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      /** The stable `locales.…` code for display translation. */
      code?: string;
      details?: Record<string, unknown>;
    };

const localeMessageKeys = () =>
  registeredMessageKeys(getConfiguredCmsRegistry());

export async function listLocaleAdministration(): Promise<
  LocaleAdminResult<Record<string, unknown>>
> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  const [configuration, locales, messages] = await Promise.all([
    getSiteConfiguration(),
    getSiteLocales({ includeDrafts: true }),
    db.select().from(localeMessages)
  ]);
  const readiness = await Promise.all(
    locales.map(async (locale) => ({
      code: locale.code,
      ...(await getLocaleActivationReadiness(locale.code))
    }))
  );
  return {
    ok: true,
    status: 200,
    data: {
      configuration,
      locales,
      messageCatalogs: messages.map((row) => ({
        locale: row.locale,
        lockVersion: row.lockVersion,
        updatedAt: row.updatedAt
      })),
      readiness
    }
  };
}

export async function getLocaleMessages(
  locale: string
): Promise<LocaleAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  if (!(await getSiteLocale(locale, { includeDrafts: true })))
    return {
      ok: false,
      status: 404,
      code: 'locales.not_found',
      message: 'Configured locale not found.'
    };
  const [row] = await db
    .select()
    .from(localeMessages)
    .where(eq(localeMessages.locale, locale))
    .limit(1);
  if (!row)
    return {
      ok: false,
      status: 404,
      code: 'locales.messages_not_found',
      message: 'Locale message catalog not found.'
    };
  return {
    ok: true,
    status: 200,
    data: {
      locale,
      messages: fromJsonColumn<Partial<LocaleMessages>>(row.payload),
      lockVersion: row.lockVersion,
      updatedAt: row.updatedAt
    }
  };
}

export async function createLocale(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<LocaleAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'locales.admin_required',
      message: 'Administrator access is required to add a language.'
    };
  const code = normalizeLocaleCode(String(input.code ?? ''));
  const englishName = String(input.englishName ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 120);
  const nativeName = String(input.nativeName ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, 120);
  const ogLocale = String(input.ogLocale ?? '')
    .trim()
    .slice(0, 35);
  const direction = input.direction === 'rtl' ? 'rtl' : 'ltr';
  const expectedConfigurationVersion = Number(input.configurationLockVersion);
  if (
    !code ||
    !englishName ||
    !nativeName ||
    !/^[A-Za-z]{2,3}(?:_[A-Za-z]{2})?$/.test(ogLocale) ||
    !Number.isInteger(expectedConfigurationVersion)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'locales.create_fields_invalid',
      message:
        'Send a canonical locale code, names, direction, Open Graph locale, and current configuration lockVersion.'
    };
  }
  try {
    return await db.transaction(
      async (tx): Promise<LocaleAdminResult<Record<string, unknown>>> => {
        const [configuration] = await tx
          .select()
          .from(siteConfiguration)
          .where(eq(siteConfiguration.id, 'site'))
          .limit(1)
          .for('update');
        if (
          !configuration ||
          configuration.lockVersion !== expectedConfigurationVersion
        )
          return {
            ok: false,
            status: 409,
            code: 'locales.configuration_changed',
            message:
              'Website language configuration changed. Read it again before adding a locale.',
            details: { currentLockVersion: configuration?.lockVersion }
          };
        const [existing] = await tx
          .select({ code: siteLocales.code })
          .from(siteLocales)
          .where(eq(siteLocales.code, code))
          .limit(1);
        if (existing)
          return {
            ok: false,
            status: 409,
            code: 'locales.code_exists',
            message: 'That locale code already exists and cannot be renamed.'
          };
        const [last] = await tx
          .select({ sortOrder: siteLocales.sortOrder })
          .from(siteLocales)
          .orderBy(desc(siteLocales.sortOrder))
          .limit(1);
        const [primarySettings] = await tx
          .select()
          .from(siteSettings)
          .where(eq(siteSettings.locale, configuration.primaryLocale))
          .limit(1);
        await tx.insert(siteLocales).values({
          code,
          englishName,
          nativeName,
          direction,
          ogLocale,
          status: 'draft',
          sortOrder: (last?.sortOrder ?? -1) + 1,
          lockVersion: 1
        });
        await tx
          .insert(localeMessages)
          .values({ locale: code, payload: {}, lockVersion: 1 });
        const assets = await tx
          .select({ id: mediaAssets.id })
          .from(mediaAssets);
        if (assets.length) {
          await tx.insert(mediaAssetLocalizations).values(
            assets.map((asset) => ({
              id: randomUUID(),
              mediaId: asset.id,
              locale: code,
              alt: '',
              lockVersion: 1
            }))
          );
        }
        if (primarySettings) {
          await tx.insert(siteSettings).values({
            id: randomUUID(),
            locale: code,
            payload: {
              ...fromJsonColumn<Record<string, unknown>>(
                primarySettings.payload
              ),
              locale: code
            },
            lockVersion: 1,
            seedOwned: false,
            editedSinceSeed: true
          });
        }
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: actor.userId,
          action: 'locale.create',
          entityType: 'locale',
          entityId: code,
          payload: {
            englishName,
            nativeName,
            surface: actor.surface,
            apiKeyId: actor.apiKeyId
          },
          ipAddress: actor.ipAddress
        });
        return {
          ok: true,
          status: 201,
          data: {
            code,
            englishName,
            nativeName,
            direction,
            ogLocale,
            status: 'draft',
            sortOrder: (last?.sortOrder ?? -1) + 1,
            lockVersion: 1
          }
        };
      }
    );
  } catch (cause) {
    if (isDuplicateKeyError(cause))
      return {
        ok: false,
        status: 409,
        code: 'locales.code_exists',
        message: 'That locale code was created concurrently.'
      };
    throw cause;
  }
}

export async function updateLocale(
  code: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<LocaleAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'locales.admin_required',
      message: 'Administrator access is required to change languages.'
    };
  const lockVersion = Number(input.lockVersion);
  const status = input.status === 'active' ? 'active' : 'draft';
  const readiness =
    status === 'active'
      ? await getLocaleActivationReadiness(code)
      : { ready: true, missing: [], missingMessageKeys: [] };
  return db.transaction(
    async (tx): Promise<LocaleAdminResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(siteLocales)
        .where(eq(siteLocales.code, code))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          code: 'locales.not_found',
          message: 'Configured locale not found.'
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          code: 'locales.changed_elsewhere',
          message:
            'Language settings changed elsewhere. Read them again before saving.',
          details: { currentLockVersion: current.lockVersion }
        };
      const [configuration] = await tx
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1);
      const primaryLocale =
        configuration?.primaryLocale ??
        getFallbackSiteConfiguration().primaryLocale;
      const statusError = validateLocaleStatusChange({
        code,
        primaryLocale,
        status,
        activationReady: readiness.ready
      });
      if (statusError)
        return {
          ok: false,
          status: 400,
          code:
            readiness.ready && code === primaryLocale
              ? 'locales.primary_must_stay_active'
              : 'locales.not_ready',
          message: readiness.ready
            ? statusError
            : `Activation requires: ${[...readiness.missing, ...readiness.missingMessageKeys].join(', ')}.`
        };
      const englishName =
        input.englishName === undefined
          ? current.englishName
          : String(input.englishName).normalize('NFC').trim().slice(0, 120);
      const nativeName =
        input.nativeName === undefined
          ? current.nativeName
          : String(input.nativeName).normalize('NFC').trim().slice(0, 120);
      const ogLocale =
        input.ogLocale === undefined
          ? current.ogLocale
          : String(input.ogLocale).trim().slice(0, 35);
      const direction =
        input.direction === undefined
          ? current.direction
          : input.direction === 'rtl'
            ? 'rtl'
            : 'ltr';
      const sortOrder =
        input.sortOrder === undefined
          ? current.sortOrder
          : Number(input.sortOrder);
      if (
        !englishName ||
        !nativeName ||
        !/^[A-Za-z]{2,3}(?:_[A-Za-z]{2})?$/.test(ogLocale) ||
        !Number.isInteger(sortOrder)
      )
        return {
          ok: false,
          status: 400,
          code: 'locales.update_fields_invalid',
          message:
            'Language names, Open Graph locale, and integer order are required.'
        };
      const values = {
        englishName,
        nativeName,
        ogLocale,
        direction,
        sortOrder,
        status,
        lockVersion: current.lockVersion + 1,
        updatedAt: new Date()
      };
      const saved = await tx
        .update(siteLocales)
        .set(values)
        .where(
          and(
            eq(siteLocales.code, code),
            eq(siteLocales.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          code: 'locales.changed_elsewhere',
          message:
            'Language settings changed elsewhere. Read them again before saving.'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'locale.update',
        entityType: 'locale',
        entityId: code,
        payload: { status, surface: actor.surface, apiKeyId: actor.apiKeyId },
        ipAddress: actor.ipAddress
      });
      return { ok: true, status: 200, data: { code, ...values } };
    }
  );
}

export async function updateLocaleMessages(
  locale: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<LocaleAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'locales.admin_required',
      message: 'Administrator access is required to change interface messages.'
    };
  const lockVersion = Number(input.lockVersion);
  const submitted =
    input.messages && typeof input.messages === 'object'
      ? (input.messages as Record<string, unknown>)
      : {};
  const requiredKeys = localeMessageKeys();
  const unknown = Object.keys(submitted).filter(
    (key) => !requiredKeys.includes(key)
  );
  if (unknown.length)
    return {
      ok: false,
      status: 400,
      code: 'locales.unknown_message_keys',
      message: `Unknown interface message keys: ${unknown.join(', ')}`
    };
  return db.transaction(
    async (tx): Promise<LocaleAdminResult<Record<string, unknown>>> => {
      const [current] = await tx
        .select()
        .from(localeMessages)
        .where(eq(localeMessages.locale, locale))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          code: 'locales.messages_not_found',
          message: 'Locale message catalog not found.'
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          code: 'locales.messages_changed_elsewhere',
          message:
            'Interface messages changed elsewhere. Read them again before saving.',
          details: { currentLockVersion: current.lockVersion }
        };
      const payload: Partial<LocaleMessages> = {
        ...fromJsonColumn<Partial<LocaleMessages>>(current.payload)
      };
      for (const [key, value] of Object.entries(submitted))
        payload[key as keyof LocaleMessages] = String(value ?? '')
          .normalize('NFC')
          .trim()
          .slice(0, 2000);
      const [localeRow] = await tx
        .select()
        .from(siteLocales)
        .where(eq(siteLocales.code, locale))
        .limit(1);
      const missing = missingLocaleMessageKeys(payload, requiredKeys);
      if (localeRow?.status === 'active' && missing.length)
        return {
          ok: false,
          status: 400,
          code: 'locales.active_messages_incomplete',
          message: `Active languages require every interface message. Missing: ${missing.join(', ')}`
        };
      const nextVersion = current.lockVersion + 1;
      const saved = await tx
        .update(localeMessages)
        .set({ payload, lockVersion: nextVersion, updatedAt: new Date() })
        .where(
          and(
            eq(localeMessages.locale, locale),
            eq(localeMessages.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          code: 'locales.messages_changed_elsewhere',
          message:
            'Interface messages changed elsewhere. Read them again before saving.'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'locale.messages.update',
        entityType: 'locale_messages',
        entityId: locale,
        payload: {
          fields: Object.keys(submitted),
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { locale, messages: payload, lockVersion: nextVersion }
      };
    }
  );
}

export async function setPrimaryLocale(
  code: string,
  lockVersion: number,
  actor: SiteActor
): Promise<LocaleAdminResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'locales.database_not_configured',
      message: 'The database is not configured.'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'locales.primary_admin_required',
      message:
        'Administrator access is required to change the primary language.'
    };
  return db.transaction(
    async (tx): Promise<LocaleAdminResult<Record<string, unknown>>> => {
      const [configuration] = await tx
        .select()
        .from(siteConfiguration)
        .where(eq(siteConfiguration.id, 'site'))
        .limit(1)
        .for('update');
      if (!configuration)
        return {
          ok: false,
          status: 404,
          code: 'locales.configuration_not_found',
          message: 'Site configuration not found.'
        };
      if (configuration.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          code: 'locales.configuration_changed',
          message:
            'Global language settings changed elsewhere. Read them again before saving.',
          details: { currentLockVersion: configuration.lockVersion }
        };
      const [locale] = await tx
        .select()
        .from(siteLocales)
        .where(eq(siteLocales.code, code))
        .limit(1);
      if (!locale)
        return {
          ok: false,
          status: 400,
          code: 'locales.primary_unknown',
          message: 'Choose a configured language.'
        };
      const [group] = await tx
        .select({ id: pageGroups.id })
        .from(pageGroups)
        .limit(1);
      const refusal = primaryLocaleChangeRefusal({
        currentPrimaryLocale: configuration.primaryLocale,
        nextPrimaryLocale: code,
        nextStatus: locale.status === 'active' ? 'active' : 'draft',
        localizedContentGroupsExist: Boolean(group)
      });
      if (refusal) return { ok: false, status: 400, ...refusal };
      const nextVersion = configuration.lockVersion + 1;
      const saved = await tx
        .update(siteConfiguration)
        .set({
          primaryLocale: code,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(siteConfiguration.id, 'site'),
            eq(siteConfiguration.lockVersion, configuration.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          code: 'locales.configuration_changed',
          message:
            'Global language settings changed elsewhere. Read them again before saving.'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'locale.primary.update',
        entityType: 'site_configuration',
        entityId: 'site',
        payload: {
          primaryLocale: code,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          ...configuration,
          primaryLocale: code,
          lockVersion: nextVersion
        }
      };
    }
  );
}
