import { randomUUID } from 'node:crypto';
import { and, asc, eq, notInArray } from 'drizzle-orm';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { db } from '@carlinacms/sveltekit/server/db';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  pagePublications,
  redirects
} from '@carlinacms/sveltekit/server/db/schema/core';
import { moduleOwnedPageKinds } from '@carlinacms/sveltekit/server/content/page-kinds';
import { redirectGuardedTransaction } from '@carlinacms/sveltekit/server/content/redirect-lock';
import {
  createsRedirectLoop,
  internalRedirectPath,
  routedRedirectSource
} from '@carlinacms/sveltekit/server/redirect-validation';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';

type RedirectResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

type Executor = Pick<NonNullable<typeof db>, 'select'>;

/**
 * Whether a live page answers at this address. The site handle answers
 * redirects before it routes, so an active redirect from the address would
 * hide the page. A page lives at `/{locale}` (the home page) or
 * `/{locale}/{slug}`; kinds a module routes under its own path are not
 * there. The source is read as routing reads it, so an escaped spelling or
 * a trailing slash finds the page too, and compared in SQL, under the
 * columns' collation, as routing finds a redirect.
 */
async function livePageAt(executor: Executor, path: string) {
  const match = /^\/([^/]+)(?:\/([^/]+))?$/u.exec(routedRedirectSource(path));
  if (!match) return false;
  const moduleKinds = [...moduleOwnedPageKinds(getConfiguredCmsRegistry())];
  const [publication] = await executor
    .select({ id: pagePublications.id })
    .from(pagePublications)
    .where(
      and(
        eq(pagePublications.locale, match[1]),
        eq(pagePublications.slug, match[2] ?? ''),
        ...(moduleKinds.length
          ? [notInArray(pagePublications.kind, moduleKinds)]
          : [])
      )
    )
    .limit(1);
  return Boolean(publication);
}

const sourceLivePage = (path: string) =>
  ({
    ok: false,
    status: 409,
    message:
      'A live page answers at this source address, and the redirect would hide it. The same goes for the address written with a trailing slash or with percent-encoded characters, even on a site that redirects those spellings itself. Change the page address instead.',
    code: 'redirects.source_live_page',
    params: { path },
    details: { code: 'redirects.source_live_page', params: { path } }
  }) as const;

export async function listRedirects(): Promise<
  RedirectResult<Array<typeof redirects.$inferSelect>>
> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'redirects.database_not_configured'
    };
  return {
    ok: true,
    status: 200,
    data: await db.select().from(redirects).orderBy(asc(redirects.fromPath))
  };
}

export async function createRedirect(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<RedirectResult<typeof redirects.$inferSelect>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'redirects.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to manage redirects.',
      code: 'redirects.admin_required'
    };
  const fromPath = internalRedirectPath(String(input.fromPath ?? ''));
  const toPath = internalRedirectPath(String(input.toPath ?? ''));
  const statusCode = Number(input.statusCode) === 301 ? 301 : 308;
  const active = input.active !== false;
  if (!fromPath || !toPath)
    return {
      ok: false,
      status: 400,
      message:
        'Both paths must be internal paths beginning with one slash and contain no query or fragment.',
      code: 'redirects.invalid_paths'
    };
  if (fromPath === toPath)
    return {
      ok: false,
      status: 400,
      message: 'A redirect cannot point to itself.',
      code: 'redirects.self'
    };
  const id = randomUUID();
  try {
    return await redirectGuardedTransaction(
      true,
      async (tx): Promise<RedirectResult<typeof redirects.$inferSelect>> => {
        const existing = await tx
          .select()
          .from(redirects)
          .orderBy(asc(redirects.id))
          .for('update');
        if (existing.some((entry) => entry.fromPath === fromPath))
          return {
            ok: false,
            status: 409,
            message: 'That source path already has a redirect.',
            code: 'redirects.source_exists',
            params: { path: fromPath }
          };
        if (createsRedirectLoop(existing, { id, fromPath, toPath, active }))
          return {
            ok: false,
            status: 400,
            message: 'This redirect would create a loop.',
            code: 'redirects.loop'
          };
        if (active && (await livePageAt(tx, fromPath)))
          return sourceLivePage(fromPath);
        const row: typeof redirects.$inferInsert = {
          id,
          fromPath,
          toPath,
          statusCode,
          active,
          lockVersion: 1,
          createdBy: actor.userId
        };
        await tx.insert(redirects).values(row);
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: actor.userId,
          action: 'redirect.create',
          entityType: 'redirect',
          entityId: id,
          payload: {
            fromPath,
            toPath,
            statusCode,
            active,
            surface: actor.surface,
            apiKeyId: actor.apiKeyId
          },
          ipAddress: actor.ipAddress
        });
        const [created] = await tx
          .select()
          .from(redirects)
          .where(eq(redirects.id, id))
          .limit(1);
        return { ok: true, status: 201, data: created };
      }
    );
  } catch (cause) {
    if (isDuplicateKeyError(cause))
      return {
        ok: false,
        status: 409,
        message: 'That source path already has a redirect.',
        code: 'redirects.source_exists',
        params: { path: fromPath }
      };
    throw cause;
  }
}

export async function updateRedirect(
  id: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<RedirectResult<typeof redirects.$inferSelect>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'redirects.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to manage redirects.',
      code: 'redirects.admin_required'
    };
  const expectedVersion = Number(input.lockVersion);
  return redirectGuardedTransaction(
    true,
    async (tx): Promise<RedirectResult<typeof redirects.$inferSelect>> => {
      const all = await tx
        .select()
        .from(redirects)
        .orderBy(asc(redirects.id))
        .for('update');
      const current = all.find((entry) => entry.id === id);
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'Redirect not found.',
          code: 'redirects.not_found'
        };
      if (current.lockVersion !== expectedVersion)
        return {
          ok: false,
          status: 409,
          message:
            'This redirect changed elsewhere. Read it again before saving.',
          code: 'redirects.changed_elsewhere',
          details: { currentLockVersion: current.lockVersion }
        };
      const fromPath =
        input.fromPath === undefined
          ? current.fromPath
          : internalRedirectPath(String(input.fromPath));
      const toPath =
        input.toPath === undefined
          ? current.toPath
          : internalRedirectPath(String(input.toPath));
      const statusCode =
        input.statusCode === undefined
          ? current.statusCode
          : Number(input.statusCode) === 301
            ? 301
            : 308;
      const active =
        input.active === undefined ? current.active : input.active === true;
      if (!fromPath || !toPath)
        return {
          ok: false,
          status: 400,
          message: 'Both paths must be valid internal paths.',
          code: 'redirects.invalid_paths'
        };
      if (fromPath === toPath)
        return {
          ok: false,
          status: 400,
          message: 'A redirect cannot point to itself.',
          code: 'redirects.self'
        };
      if (all.some((entry) => entry.id !== id && entry.fromPath === fromPath))
        return {
          ok: false,
          status: 409,
          message: 'That source path already has a redirect.',
          code: 'redirects.source_exists',
          params: { path: fromPath }
        };
      if (createsRedirectLoop(all, { id, fromPath, toPath, active }))
        return {
          ok: false,
          status: 400,
          message: 'This redirect would create a loop.',
          code: 'redirects.loop'
        };
      // Also refused when only the target changes: an active redirect from a
      // live page is fixed by turning it off or removing it.
      if (active && (await livePageAt(tx, fromPath)))
        return sourceLivePage(fromPath);
      const values = {
        fromPath,
        toPath,
        statusCode,
        active,
        lockVersion: current.lockVersion + 1,
        updatedAt: new Date()
      };
      const saved = await tx
        .update(redirects)
        .set(values)
        .where(
          and(
            eq(redirects.id, id),
            eq(redirects.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(saved) !== 1)
        return {
          ok: false,
          status: 409,
          message:
            'This redirect changed elsewhere. Read it again before saving.',
          code: 'redirects.changed_elsewhere'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'redirect.update',
        entityType: 'redirect',
        entityId: id,
        payload: {
          fromPath,
          toPath,
          statusCode,
          active,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return { ok: true, status: 200, data: { ...current, ...values } };
    }
  );
}

export async function deleteRedirect(
  id: string,
  lockVersion: number,
  actor: SiteActor
): Promise<RedirectResult<{ id: string; fromPath: string }>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'redirects.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to remove redirects.',
      code: 'redirects.admin_required'
    };
  // The guard serialises deletion with address changes: a rename that reads
  // the table either sees this redirect before it is removed and retargets it,
  // or bumps its version first, which refuses a deletion that read the old
  // one.
  return redirectGuardedTransaction(
    true,
    async (tx): Promise<RedirectResult<{ id: string; fromPath: string }>> => {
      const [current] = await tx
        .select()
        .from(redirects)
        .where(eq(redirects.id, id))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'Redirect not found.',
          code: 'redirects.not_found'
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          message:
            'This redirect changed elsewhere. Read it again before removing it.',
          code: 'redirects.changed_elsewhere',
          details: { currentLockVersion: current.lockVersion }
        };
      const removed = await tx
        .delete(redirects)
        .where(
          and(eq(redirects.id, id), eq(redirects.lockVersion, lockVersion))
        );
      if (affectedRowCount(removed) !== 1)
        return {
          ok: false,
          status: 409,
          message:
            'This redirect changed elsewhere. Read it again before removing it.',
          code: 'redirects.changed_elsewhere'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'redirect.delete',
        entityType: 'redirect',
        entityId: id,
        payload: {
          fromPath: current.fromPath,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { id, fromPath: current.fromPath }
      };
    }
  );
}
