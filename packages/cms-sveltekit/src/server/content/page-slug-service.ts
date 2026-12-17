import { randomUUID } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { db } from '@carlinacms/sveltekit/server/db';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  auditEvents,
  navigationItems,
  pagePublicationSchedules,
  pagePublications,
  pages,
  redirects
} from '@carlinacms/sveltekit/server/db/schema/core';
import { moduleOwnedPageKinds } from './page-kinds';
import { pendingPageSchedule } from './page-schedules';

export const pageSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const maximumSlugLength = 180;

type Executor = Pick<NonNullable<typeof db>, 'select'>;

export type PageSlugActor = {
  userId: string;
  isAdmin: boolean;
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
};

export type PageSlugChange = {
  pageId: string;
  locale: string;
  slug: string;
  path: string;
  previousPath: string;
  lockVersion: number;
  /** The redirect from the old address, recorded only for a live page. */
  redirect: { fromPath: string; toPath: string } | null;
  redirectsRetargeted: number;
  navigationItemsUpdated: number;
};

export type PageSlugResult =
  | { ok: true; status: 200; data: PageSlugChange }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code: string;
      params?: Readonly<Record<string, string | number>>;
      details: Record<string, unknown>;
    };

const failure = (
  status: 400 | 403 | 404 | 409 | 503,
  code: string,
  message: string,
  params?: Readonly<Record<string, string | number>>,
  details?: Record<string, unknown>
): PageSlugResult => ({
  ok: false,
  status,
  code,
  message,
  ...(params ? { params } : {}),
  details: { code, ...(params ? { params } : {}), ...(details ?? {}) }
});

/** The engine's public address of a page: `/{locale}/{slug}`. */
export const pagePath = (locale: string, slug: string) =>
  `/${locale}${slug ? `/${slug}` : ''}`;

/**
 * The active redirect that leaves from this address, if any. The site
 * handle answers redirects before it routes, so a page at such an address
 * would never be reached.
 */
export async function activeRedirectFrom(executor: Executor, path: string) {
  const [redirect] = await executor
    .select({ id: redirects.id, toPath: redirects.toPath })
    .from(redirects)
    .where(and(eq(redirects.fromPath, path), eq(redirects.active, true)))
    .limit(1);
  return redirect;
}

const slugTaken = () =>
  failure(409, 'page.slug_taken', 'That localized slug is already in use.');

/**
 * Give a page a new address in its own language. A live page moves at once:
 * its publication follows, a permanent redirect leads from the old address,
 * redirects that led to the old address lead to the new one instead, and
 * navigation links to the old address are updated. Other languages keep
 * their own addresses.
 */
export async function changePageSlug(
  pageId: string,
  input: { slug: unknown; lockVersion: number },
  actor: PageSlugActor
): Promise<PageSlugResult> {
  if (!db)
    return failure(
      503,
      'page.database_not_configured',
      'The database is not configured.'
    );
  if (!(actor.canPublish ?? actor.isAdmin))
    return failure(
      403,
      'page.change_slug_not_allowed',
      'Publisher access is required to change a page address.'
    );
  const slug = String(input.slug ?? '')
    .trim()
    .toLowerCase();
  if (!pageSlugPattern.test(slug) || slug.length > maximumSlugLength)
    return failure(
      400,
      'page.slug_invalid',
      'Use lowercase letters, numbers and single hyphens for the address.'
    );
  const registry = getConfiguredCmsRegistry();
  try {
    return await db.transaction(async (tx): Promise<PageSlugResult> => {
      const [page] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, pageId))
        .limit(1)
        .for('update');
      if (!page) return failure(404, 'page.not_found', 'Page not found.');
      if (page.lockVersion !== input.lockVersion)
        return failure(
          409,
          'page.changed_elsewhere',
          'This page changed elsewhere. Read it again before changing its address.',
          undefined,
          { currentLockVersion: page.lockVersion }
        );
      if (page.kind === 'home' || !page.slug)
        return failure(
          409,
          'page.home_slug_fixed',
          'The home page address cannot change.'
        );
      if (moduleOwnedPageKinds(registry).has(page.kind))
        return failure(
          409,
          'page.change_slug_kind_unsupported',
          'This kind of content changes its address from its own screen.'
        );
      if (page.slug === slug)
        return failure(
          400,
          'page.slug_unchanged',
          'The page already uses this address.'
        );
      const [pageOwner, publicationOwner] = await Promise.all([
        tx
          .select({ id: pages.id })
          .from(pages)
          .where(
            and(
              eq(pages.locale, page.locale),
              eq(pages.slug, slug),
              ne(pages.id, page.id)
            )
          )
          .limit(1),
        tx
          .select({ id: pagePublications.id })
          .from(pagePublications)
          .where(
            and(
              eq(pagePublications.locale, page.locale),
              eq(pagePublications.slug, slug),
              ne(pagePublications.pageId, page.id)
            )
          )
          .limit(1)
      ]);
      if (pageOwner.length || publicationOwner.length) return slugTaken();

      const oldPath = pagePath(page.locale, page.slug);
      const newPath = pagePath(page.locale, slug);
      // The redirect writers lock the whole table, and so does this change,
      // after the page row: no redirect can appear between these checks and
      // the writes below.
      const existing = await tx
        .select()
        .from(redirects)
        .orderBy(asc(redirects.id))
        .for('update');
      // Compared in SQL, under the column's collation, as routing finds it.
      const redirectFrom = async (path: string) =>
        (
          await tx
            .select()
            .from(redirects)
            .where(eq(redirects.fromPath, path))
            .limit(1)
        )[0];
      const claim = await redirectFrom(newPath);
      // An active redirect from the new address would hide the page there.
      // One that leads back to this page's address (a rename undone) gives
      // way; one that leads elsewhere keeps someone else's old links working.
      if (claim?.active && claim.toPath !== oldPath)
        return failure(
          409,
          'page.slug_redirected',
          'A redirect already leaves from this address. Remove it on the redirects screen first.',
          { path: newPath }
        );

      const now = new Date();
      const nextVersion = page.lockVersion + 1;
      const saved = await tx
        .update(pages)
        // A seed run must not move the page back to its seeded address.
        .set({
          slug,
          lockVersion: nextVersion,
          editedSinceSeed: true,
          updatedAt: now
        })
        .where(
          and(eq(pages.id, page.id), eq(pages.lockVersion, page.lockVersion))
        );
      if (affectedRowCount(saved) !== 1)
        return failure(
          409,
          'page.changed_elsewhere',
          'This page changed elsewhere. Read it again before changing its address.'
        );

      const [publication] = await tx
        .select()
        .from(pagePublications)
        .where(eq(pagePublications.pageId, page.id))
        .limit(1)
        .for('update');
      if (publication) {
        const snapshot = {
          ...fromJsonColumn<Record<string, unknown>>(publication.snapshot),
          slug
        };
        await tx
          .update(pagePublications)
          .set({ slug, snapshot })
          .where(eq(pagePublications.id, publication.id));
      }

      // A pending schedule of the current draft stays current: the worker
      // would otherwise read the version bump as a newer draft.
      const [pending] = await tx
        .select({
          id: pagePublicationSchedules.id,
          snapshot: pagePublicationSchedules.snapshot
        })
        .from(pagePublicationSchedules)
        .where(pendingPageSchedule(page.id))
        .limit(1)
        .for('update');
      const pendingSnapshot = pending
        ? fromJsonColumn<Record<string, unknown>>(pending.snapshot)
        : undefined;
      if (pending && pendingSnapshot?.lockVersion === page.lockVersion)
        await tx
          .update(pagePublicationSchedules)
          .set({
            snapshot: { ...pendingSnapshot, slug, lockVersion: nextVersion },
            updatedAt: now
          })
          .where(eq(pagePublicationSchedules.id, pending.id));

      if (claim?.toPath === oldPath)
        await tx.delete(redirects).where(eq(redirects.id, claim.id));
      // Links that already led to the old address reach the page in one hop.
      const retargeted = existing.filter(
        (entry) => entry.toPath === oldPath && entry.id !== claim?.id
      );
      for (const entry of retargeted) {
        await tx
          .update(redirects)
          .set({
            toPath: newPath,
            lockVersion: entry.lockVersion + 1,
            updatedAt: now
          })
          .where(eq(redirects.id, entry.id));
      }
      // A page nobody could visit leaves no links behind to keep working.
      let redirect: PageSlugChange['redirect'] = null;
      if (publication) {
        redirect = { fromPath: oldPath, toPath: newPath };
        const previous = await redirectFrom(oldPath);
        if (previous) {
          await tx
            .update(redirects)
            .set({
              toPath: newPath,
              statusCode: 308,
              active: true,
              lockVersion: previous.lockVersion + 1,
              updatedAt: now
            })
            .where(eq(redirects.id, previous.id));
        } else {
          await tx.insert(redirects).values({
            id: randomUUID(),
            fromPath: oldPath,
            toPath: newPath,
            statusCode: 308,
            active: true,
            lockVersion: 1,
            createdBy: actor.userId
          });
        }
      }

      const links = await tx
        .select({
          id: navigationItems.id,
          lockVersion: navigationItems.lockVersion
        })
        .from(navigationItems)
        .where(
          and(
            eq(navigationItems.locale, page.locale),
            eq(navigationItems.href, oldPath),
            eq(navigationItems.external, false)
          )
        )
        .for('update');
      for (const link of links) {
        await tx
          .update(navigationItems)
          .set({
            href: newPath,
            lockVersion: link.lockVersion + 1,
            editedSinceSeed: true,
            updatedAt: now
          })
          .where(eq(navigationItems.id, link.id));
      }

      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'page.change-slug',
        entityType: 'page',
        entityId: page.id,
        payload: {
          locale: page.locale,
          fromSlug: page.slug,
          toSlug: slug,
          redirectCreated: Boolean(redirect),
          redirectsRetargeted: retargeted.length,
          navigationItemsUpdated: links.length,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: {
          pageId: page.id,
          locale: page.locale,
          slug,
          path: newPath,
          previousPath: oldPath,
          lockVersion: nextVersion,
          redirect,
          redirectsRetargeted: retargeted.length,
          navigationItemsUpdated: links.length
        }
      };
    });
  } catch (cause) {
    if (isDuplicateKeyError(cause)) return slugTaken();
    throw cause;
  }
}
