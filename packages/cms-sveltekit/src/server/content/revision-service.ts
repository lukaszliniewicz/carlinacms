import { and, desc, eq, inArray } from 'drizzle-orm';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import type { EditableSurfaceDefinition } from '@carlinacms/core/editable-surfaces';
import type { PageContent } from '@carlinacms/core/content-types';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { user } from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import {
  pagePublications,
  pages,
  revisions
} from '@carlinacms/sveltekit/server/db/schema/core';
import { savePageMutation } from '@carlinacms/sveltekit/server/content/page-writer';
import { pageSnapshotChanges } from '@carlinacms/sveltekit/server/content/page-changes';
import { sanitizePageSnapshot } from '@carlinacms/sveltekit/server/content/structured-content';
import type { MarkupWarning } from '@carlinacms/sveltekit/server/content/removed-markup';
import { apiPage } from '@carlinacms/sveltekit/server/api/operations';

export { sanitizePageSnapshot } from '@carlinacms/sveltekit/server/content/structured-content';

/** Current surface definitions, or a registry to resolve them for a kind. */
export type RevisionSurfaces =
  | readonly EditableSurfaceDefinition[]
  | Pick<CmsRegistry, 'getEditableSurfacesFor'>;

function surfacesForSnapshot(
  stored: PageContent,
  surfacesOrRegistry?: RevisionSurfaces
): readonly EditableSurfaceDefinition[] {
  if (Array.isArray(surfacesOrRegistry)) return surfacesOrRegistry;
  if (
    surfacesOrRegistry &&
    'getEditableSurfacesFor' in surfacesOrRegistry &&
    typeof surfacesOrRegistry.getEditableSurfacesFor === 'function'
  ) {
    return surfacesOrRegistry.getEditableSurfacesFor('page', stored.kind);
  }
  if (surfacesOrRegistry) return [];
  try {
    return getConfiguredCmsRegistry().getEditableSurfacesFor(
      'page',
      stored.kind
    );
  } catch {
    // No configured registry (for example a standalone script): the body
    // is still sanitised, and structured fields keep their stored values.
    return [];
  }
}

type RevisionActor = {
  userId: string;
  isAdmin: boolean;
  /** Publish capability; omitted legacy actors mean "same as isAdmin". */
  canPublish?: boolean;
  ipAddress: string;
  surface?: 'admin' | 'rest' | 'mcp';
};
type RevisionResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 422 | 503;
      message: string;
      /** The stable `page.…` code for display translation. */
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

const mediaId = (value?: string) =>
  value?.match(/^\/media\/([^/]+)/)?.[1] ?? null;

/** The draft save input that rebuilds a draft from a stored page snapshot. */
export function draftInputFromSnapshot(
  snapshot: PageContent,
  lockVersion: number
): Record<string, unknown> {
  return {
    h1: snapshot.h1,
    eyebrow: snapshot.eyebrow ?? '',
    introduction: snapshot.introduction,
    bodyHtml: snapshot.bodyHtml,
    structuredContent: snapshot.structuredContent,
    heroVariant: snapshot.heroVariant ?? 'split',
    heroMediaId: mediaId(snapshot.hero),
    heroAlt: snapshot.heroAlt ?? '',
    heroDecorative: snapshot.heroDecorative ?? false,
    heroFocalX: snapshot.heroFocalX ?? 50,
    heroFocalY: snapshot.heroFocalY ?? 50,
    seoTitle: snapshot.seo.title,
    metaDescription: snapshot.seo.description,
    socialTitle: snapshot.seo.socialTitle ?? '',
    socialDescription: snapshot.seo.socialDescription ?? '',
    socialMediaId:
      snapshot.seo.socialMediaId ?? mediaId(snapshot.seo.socialImage),
    socialImageAlt: snapshot.seo.socialImageAlt,
    excludeFromSearch: snapshot.seo.excludeFromSearch ?? false,
    translationBlockState: snapshot.translationBlockState,
    translationFieldState: snapshot.translationFieldState,
    lockVersion
  };
}

/**
 * Writes a snapshot back as the draft. Its blocks keep the layout they were
 * published with. Markup a draft may never hold still goes, and since going
 * back was the request, that is reported afterwards instead of refused.
 */
const snapshotMutation = (snapshot: PageContent, lockVersion: number) => ({
  input: {
    ...draftInputFromSnapshot(snapshot, lockVersion),
    acknowledgeRemovedMarkup: true
  },
  storedVersion: {
    bodyHtml: snapshot.bodyHtml,
    structuredContent: snapshot.structuredContent
  }
});

/** What to say when the snapshot did not come back whole. */
function removedMarkupOf(body: Record<string, unknown>) {
  const removedMarkup = body.removedMarkup as
    readonly MarkupWarning[] | undefined;
  if (!removedMarkup?.length) return undefined;
  const blocks = [
    ...new Set(removedMarkup.map((entry) => `“${entry.params?.block}”`))
  ].join(', ');
  return {
    removedMarkup,
    code: 'page.version_restored_without_markup',
    message: `The draft is back to that version, except for markup a draft may not hold, removed from: ${blocks}.`,
    params: { blocks }
  };
}

async function userNamesById(
  userIds: readonly (string | null | undefined)[]
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [
    ...new Set(
      userIds.filter((id): id is string => typeof id === 'string' && id !== '')
    )
  ];
  if (!db || ids.length === 0) return names;
  const rows = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, ids));
  for (const row of rows) names.set(row.id, row.name);
  return names;
}

export async function listPageRevisions(
  pageId: string,
  surfaceFieldLabel?: (
    surfaceId: string,
    fieldPath: string
  ) => string | undefined
): Promise<RevisionResult<Array<Record<string, unknown>>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  const [page] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!page)
    return {
      ok: false,
      status: 404,
      code: 'page.not_found',
      message: 'Page not found.',
      details: { code: 'page.not_found' }
    };
  const rows = await db
    .select()
    .from(revisions)
    .where(
      and(eq(revisions.entityType, 'page'), eq(revisions.entityId, pageId))
    )
    .orderBy(desc(revisions.revisionNumber));
  const names = await userNamesById(rows.map((row) => row.createdBy));
  const snapshots = rows.map((row) =>
    fromJsonColumn<PageContent>(row.snapshot)
  );
  return {
    ok: true,
    status: 200,
    data: rows.map((row, index) => ({
      id: row.id,
      revisionNumber: row.revisionNumber,
      locale: row.locale,
      heading: snapshots[index]?.h1,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      createdByName: row.createdBy ? (names.get(row.createdBy) ?? null) : null,
      changes: pageSnapshotChanges(
        snapshots[index + 1],
        // A stored snapshot always carries the fields the list reads.
        snapshots[index] as PageContent,
        surfaceFieldLabel
      )
    }))
  };
}

const revisionNotFound = () => ({
  ok: false as const,
  status: 404 as const,
  code: 'page.revision_not_found',
  message: 'Page revision not found.',
  details: { code: 'page.revision_not_found' }
});

export async function getPageRevision(
  pageId: string,
  revisionId: string,
  surfacesOrRegistry?: RevisionSurfaces
): Promise<RevisionResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  const [row] = await db
    .select()
    .from(revisions)
    .where(
      and(
        eq(revisions.id, revisionId),
        eq(revisions.entityType, 'page'),
        eq(revisions.entityId, pageId)
      )
    )
    .limit(1);
  if (!row) return revisionNotFound();
  const names = await userNamesById([row.createdBy]);
  const stored = fromJsonColumn<PageContent>(row.snapshot);
  return {
    ok: true,
    status: 200,
    data: {
      id: row.id,
      revisionNumber: row.revisionNumber,
      locale: row.locale,
      snapshot: sanitizePageSnapshot(
        stored,
        surfacesForSnapshot(stored, surfacesOrRegistry)
      ),
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      createdByName: row.createdBy ? (names.get(row.createdBy) ?? null) : null
    }
  };
}

export async function restorePageRevision(
  pageId: string,
  revisionId: string,
  lockVersion: number,
  actor: RevisionActor
): Promise<RevisionResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      code: 'page.restore_not_allowed',
      message: 'Administrator access is required to restore a revision.',
      details: { code: 'page.restore_not_allowed' }
    };
  const revision = await getPageRevision(pageId, revisionId);
  if (!revision.ok) return revision;
  const [stored] = await db
    .select({ snapshot: revisions.snapshot })
    .from(revisions)
    .where(eq(revisions.id, revisionId))
    .limit(1);
  // The page can be deleted between the two reads.
  if (!stored) return revisionNotFound();
  // The stored snapshot, not the cleaned one shown as a preview, so the
  // writer can say what it takes out.
  const snapshot = fromJsonColumn<PageContent>(stored.snapshot);
  const result = await savePageMutation({
    pageId,
    ...snapshotMutation(snapshot, lockVersion),
    intent: 'save',
    access: { user: { id: actor.userId }, isAdmin: true, canPublish: true },
    ipAddress: actor.ipAddress,
    surface: actor.surface ?? 'rest'
  });
  if (!result.ok) {
    const bodyCode =
      typeof result.body.code === 'string' ? result.body.code : undefined;
    return {
      ok: false,
      status: result.status,
      message: String(
        result.body.message ?? 'The revision could not be restored.'
      ),
      code: bodyCode ?? 'page.restore_failed',
      details: bodyCode
        ? result.body
        : { ...result.body, code: 'page.restore_failed' }
    };
  }
  const [restored] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  return {
    ok: true,
    status: 200,
    data: {
      revisionId,
      revisionNumber: revision.data.revisionNumber,
      page: apiPage(restored),
      ...(removedMarkupOf(result.body) ?? {
        code: 'page.revision_restored',
        message:
          'The revision was restored as a draft. The published page was not changed.'
      })
    }
  };
}

export async function revertPageToPublished(
  pageId: string,
  lockVersion: number,
  actor: RevisionActor
): Promise<RevisionResult<Record<string, unknown>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      code: 'page.database_not_configured',
      message: 'The database is not configured.',
      details: { code: 'page.database_not_configured' }
    };
  const [page] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (!page)
    return {
      ok: false,
      status: 404,
      code: 'page.not_found',
      message: 'Page not found.',
      details: { code: 'page.not_found' }
    };
  const [publication] = await db
    .select()
    .from(pagePublications)
    .where(eq(pagePublications.pageId, pageId))
    .limit(1);
  if (!publication)
    return {
      ok: false,
      status: 409,
      code: 'page.not_published',
      message:
        'This page has never been published, so there is no published version to go back to.',
      // The details code predates the qualified display codes and stays
      // exactly as agents have always received it.
      details: { code: 'not_published' }
    };
  const snapshot = fromJsonColumn<PageContent>(publication.snapshot);
  const result = await savePageMutation({
    pageId,
    ...snapshotMutation(snapshot, lockVersion),
    intent: 'save',
    access: {
      user: { id: actor.userId },
      isAdmin: actor.isAdmin,
      canPublish: actor.canPublish ?? actor.isAdmin
    },
    ipAddress: actor.ipAddress,
    surface: actor.surface ?? 'rest',
    auditAction: 'page.revert-to-published',
    // A draft that matches the live publication is not unpublished.
    statusAfterSave: 'published'
  });
  if (!result.ok) {
    const bodyCode =
      typeof result.body.code === 'string' ? result.body.code : undefined;
    return {
      ok: false,
      status: result.status,
      message: String(
        result.body.message ??
          'The draft could not be reverted to the published page.'
      ),
      code: bodyCode ?? 'page.revert_failed',
      details: bodyCode
        ? result.body
        : { ...result.body, code: 'page.revert_failed' }
    };
  }
  const [reverted] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  return {
    ok: true,
    status: 200,
    data: {
      page: apiPage(reverted),
      ...(removedMarkupOf(result.body) ?? {
        code: 'page.draft_matches_published',
        message: 'The draft now matches the published page.'
      })
    }
  };
}
