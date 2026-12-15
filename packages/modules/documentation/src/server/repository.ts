import { eq, inArray } from 'drizzle-orm';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { getAllPages } from '@carlinacms/sveltekit/server/content/repository';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { documentationEntries } from './db-schema';
import type {
  DocumentationAudience,
  DocumentationEntryMetadata,
  DocumentationRecord
} from '../types';
import { documentationAudienceValues } from '../types';

const audienceSet = new Set<string>(documentationAudienceValues);

const stringArray = (value: unknown): string[] => {
  const parsed = fromJsonColumn<unknown>(value);
  if (!Array.isArray(parsed)) return [];
  return [
    ...new Set(
      parsed
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.normalize('NFC').trim())
        .filter(Boolean)
    )
  ];
};

export function mapDocumentationEntry(
  row: typeof documentationEntries.$inferSelect
): DocumentationEntryMetadata {
  return {
    pageGroupId: row.pageGroupId,
    parentPageGroupId: row.parentPageGroupId ?? undefined,
    sortOrder: row.sortOrder,
    navigationHidden: row.navigationHidden,
    audiences: stringArray(row.audiences).filter(
      (value): value is DocumentationAudience => audienceSet.has(value)
    ),
    minimumVersion: row.minimumVersion ?? undefined,
    relatedTools: stringArray(row.relatedTools),
    lockVersion: row.lockVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

export async function getDocumentationEntries(): Promise<
  DocumentationEntryMetadata[]
> {
  if (!db) return [];
  return memoizeRequest('documentation:entries', async () => {
    const rows = await db!.select().from(documentationEntries);
    return rows.map(mapDocumentationEntry);
  });
}

export async function getDocumentationEntry(
  pageGroupId: string
): Promise<DocumentationEntryMetadata | undefined> {
  if (!db) return undefined;
  const [row] = await db
    .select()
    .from(documentationEntries)
    .where(eq(documentationEntries.pageGroupId, pageGroupId))
    .limit(1);
  return row ? mapDocumentationEntry(row) : undefined;
}

export async function getDocumentationRecords(
  options: {
    locale?: string;
    includeDrafts?: boolean;
  } = {}
): Promise<DocumentationRecord[]> {
  if (!db) return [];
  const pages = (
    await getAllPages(options.locale, options.includeDrafts === true)
  ).filter(
    (page): page is CorePageContent<'documentation'> =>
      page.kind === 'documentation'
  );
  if (!pages.length) return [];
  const groupIds = [...new Set(pages.map((page) => page.pageGroupId))];
  const rows = await db
    .select()
    .from(documentationEntries)
    .where(inArray(documentationEntries.pageGroupId, groupIds));
  const entries = new Map(
    rows.map((row) => [row.pageGroupId, mapDocumentationEntry(row)])
  );
  return pages.flatMap((page) => {
    const metadata = entries.get(page.pageGroupId);
    return metadata ? [{ page, metadata }] : [];
  });
}

export async function getDocumentationRecord(
  pageGroupId: string,
  locale: string,
  includeDrafts = false
): Promise<DocumentationRecord | undefined> {
  const records = await getDocumentationRecords({ locale, includeDrafts });
  return records.find((record) => record.page.pageGroupId === pageGroupId);
}

export async function getDocumentationVariants(
  pageGroupId: string,
  includeDrafts = false
): Promise<DocumentationRecord[]> {
  const records = await getDocumentationRecords({ includeDrafts });
  return records.filter((record) => record.page.pageGroupId === pageGroupId);
}
