import type { CollectionDefinition } from '@carlinacms/core/collections';
import { getSiteConfiguration } from '../locale';

/** The detail path of a record, or null without a route or slug. */
export function collectionRecordPath(
  collection: CollectionDefinition,
  locale: string,
  slug: string | null | undefined
): string | null {
  return collection.route && slug
    ? `/${locale}/${collection.route.segment}/${slug}`
    : null;
}

/** The locale a collection's records are stored in for a reading locale. */
export async function storageLocale(
  collection: CollectionDefinition,
  locale: string
): Promise<string> {
  return collection.localized
    ? locale
    : (await getSiteConfiguration()).primaryLocale;
}
