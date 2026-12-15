import { eq } from 'drizzle-orm';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import {
  registeredMessageDefaults,
  registeredMessageKeys
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  fallbackLocaleMessages,
  mergeMissingLocaleMessages,
  missingLocaleMessageKeys
} from '../i18n/messages';
import { db } from './db';
import { fromJsonColumn } from './db/json';
import { localeMessages, siteLocales } from './db/schema/core';

export interface LocaleMessageReconciliation {
  locale: string;
  created: boolean;
  addedKeys: string[];
  lockVersion: number;
}

type LocaleSeedTransaction = Parameters<
  NonNullable<typeof db>['transaction']
>[0] extends (transaction: infer T) => unknown
  ? T
  : never;

/**
 * Adds newly registered interface-message keys without replacing existing
 * editor-owned translations. Run this after schema migrations and whenever a
 * site seed is invoked so enabling or upgrading a module cannot make strict
 * public rendering fail on an older locale catalog.
 */
export async function reconcileRegisteredLocaleMessages(): Promise<
  LocaleMessageReconciliation[]
> {
  if (!db) {
    throw new Error(
      'DATABASE_URL is required to reconcile registered locale messages.'
    );
  }

  return db.transaction((tx) => reconcileLocaleMessagesInTransaction(tx));
}

/**
 * The reconciliation step of {@link reconcileRegisteredLocaleMessages}, for a
 * caller that already holds a transaction, such as the site baseline. Message
 * keys always come from the configured registry; the site definition supplies
 * the fallback language.
 */
export async function reconcileLocaleMessagesInTransaction(
  tx: LocaleSeedTransaction,
  site: SiteDefinition = getConfiguredSiteDefinition()
): Promise<LocaleMessageReconciliation[]> {
  const registry = getConfiguredCmsRegistry();
  const requiredKeys = registeredMessageKeys(registry);

  const locales = await tx.select({ code: siteLocales.code }).from(siteLocales);
  const reconciled: LocaleMessageReconciliation[] = [];

  for (const { code } of locales) {
    const defaults = {
      ...fallbackLocaleMessages(code, site.localization.fallbackLocale),
      ...registeredMessageDefaults(
        registry,
        code,
        site.localization.fallbackLocale
      )
    };
    const unavailable = missingLocaleMessageKeys(defaults, requiredKeys);
    if (unavailable.length) {
      throw new Error(
        `Registered locale-message defaults are incomplete for ${code}: ${unavailable.join(', ')}.`
      );
    }

    const [current] = await tx
      .select()
      .from(localeMessages)
      .where(eq(localeMessages.locale, code))
      .limit(1)
      .for('update');
    if (!current) {
      await tx.insert(localeMessages).values({
        locale: code,
        payload: defaults,
        lockVersion: 1
      });
      reconciled.push({
        locale: code,
        created: true,
        addedKeys: [...requiredKeys],
        lockVersion: 1
      });
      continue;
    }

    const payload = fromJsonColumn<Record<string, string | undefined>>(
      current.payload
    );
    const merged = mergeMissingLocaleMessages(
      payload,
      Object.fromEntries(
        Object.entries(defaults).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      )
    );
    if (merged.addedKeys.length) {
      const lockVersion = current.lockVersion + 1;
      await tx
        .update(localeMessages)
        .set({
          payload: merged.messages,
          lockVersion,
          updatedAt: new Date()
        })
        .where(eq(localeMessages.locale, code));
      reconciled.push({
        locale: code,
        created: false,
        addedKeys: merged.addedKeys,
        lockVersion
      });
    } else {
      reconciled.push({
        locale: code,
        created: false,
        addedKeys: [],
        lockVersion: current.lockVersion
      });
    }
  }

  return reconciled;
}
