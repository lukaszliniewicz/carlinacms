import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  navigationItems
} from '@carlinacms/sveltekit/server/db/schema/core';
import { safeUrl } from '@carlinacms/sveltekit/server/content/validation';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  siteNavigationArea,
  siteNavigationAreas
} from '@carlinacms/core/site-definition';

type NavigationArea = string;
type NavigationResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

const mapItem = (row: typeof navigationItems.$inferSelect) => ({
  id: row.id,
  translationGroupId: row.translationGroupId,
  locale: row.locale,
  area: row.area as NavigationArea,
  label: row.label,
  href: row.href,
  external: row.external,
  order: row.sortOrder,
  status: row.status,
  lockVersion: row.lockVersion,
  updatedAt: row.updatedAt
});

function normalizedLink(
  input: Record<string, unknown>,
  current?: typeof navigationItems.$inferSelect
) {
  const label =
    input.label === undefined
      ? (current?.label ?? '')
      : String(input.label).normalize('NFC').trim().slice(0, 120);
  const href =
    input.href === undefined
      ? (current?.href ?? '')
      : String(input.href).trim().slice(0, 500);
  return { label, href, external: /^https?:\/\//i.test(href) };
}

function configuredArea(area: string) {
  return siteNavigationArea(getConfiguredSiteDefinition(), area);
}

export async function listNavigation(
  locale?: string,
  area?: NavigationArea
): Promise<NavigationResult<ReturnType<typeof mapItem>[]>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'menus.database_not_configured'
    };
  if (locale && !(await getSiteLocale(locale, { includeDrafts: true })))
    return {
      ok: false,
      status: 400,
      message: 'Unknown configured locale.',
      code: 'menus.unknown_language'
    };
  if (area && !configuredArea(area))
    return {
      ok: false,
      status: 400,
      message: 'Unknown navigation area.',
      code: 'menus.unknown_area'
    };
  const conditions = [
    locale ? eq(navigationItems.locale, locale) : undefined,
    area ? eq(navigationItems.area, area) : undefined
  ].filter(Boolean);
  const rows = await db
    .select()
    .from(navigationItems)
    .where(
      conditions.length
        ? and(
            ...(conditions as [
              ReturnType<typeof eq>,
              ...ReturnType<typeof eq>[]
            ])
          )
        : undefined
    )
    .orderBy(
      asc(navigationItems.locale),
      asc(navigationItems.area),
      asc(navigationItems.sortOrder)
    );
  return { ok: true, status: 200, data: rows.map(mapItem) };
}

export async function createNavigationItem(
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<NavigationResult<ReturnType<typeof mapItem>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'menus.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to change website navigation.',
      code: 'menus.admin_required'
    };
  const locale = String(input.locale ?? '');
  const area = String(input.area ?? '');
  const areaDefinition = configuredArea(area);
  if (!areaDefinition)
    return {
      ok: false,
      status: 400,
      message: 'Choose a navigation area declared by this site.',
      code: 'menus.choose_area'
    };
  if (!(await getSiteLocale(locale, { includeDrafts: true })))
    return {
      ok: false,
      status: 400,
      message: 'Choose a configured language.',
      code: 'menus.choose_language'
    };
  const link = normalizedLink(input);
  if (!link.label || !safeUrl.safeParse(link.href).success)
    return {
      ok: false,
      status: 400,
      message:
        'A label and valid internal or external destination are required.',
      code: 'menus.invalid_link'
    };
  if (link.external && areaDefinition.allowExternal === false) {
    return {
      ok: false,
      status: 400,
      message: `${areaDefinition.label} does not allow external links.`,
      code: 'menus.external_not_allowed',
      params: { label: areaDefinition.label, area: areaDefinition.id }
    };
  }
  if (areaDefinition.maxItems !== undefined) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(navigationItems)
      .where(
        and(eq(navigationItems.locale, locale), eq(navigationItems.area, area))
      );
    if (Number(count) >= areaDefinition.maxItems) {
      return {
        ok: false,
        status: 409,
        message: `${areaDefinition.label} allows at most ${areaDefinition.maxItems} items.`,
        code: 'menus.menu_full',
        params: {
          label: areaDefinition.label,
          area: areaDefinition.id,
          maximum: areaDefinition.maxItems
        }
      };
    }
  }
  const [last] = await db
    .select({ sortOrder: navigationItems.sortOrder })
    .from(navigationItems)
    .where(
      and(eq(navigationItems.locale, locale), eq(navigationItems.area, area))
    )
    .orderBy(desc(navigationItems.sortOrder))
    .limit(1);
  const id = randomUUID();
  const row: typeof navigationItems.$inferInsert = {
    id,
    translationGroupId:
      String(input.translationGroupId ?? '')
        .trim()
        .slice(0, 100) || randomUUID(),
    locale,
    area,
    ...link,
    sortOrder: (last?.sortOrder ?? -1) + 1,
    status: 'published',
    lockVersion: 1,
    seedOwned: false,
    editedSinceSeed: true
  };
  await db.transaction(async (tx) => {
    await tx.insert(navigationItems).values(row);
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: actor.userId,
      action: 'navigation.create',
      entityType: 'navigation_item',
      entityId: id,
      payload: {
        locale,
        area,
        surface: actor.surface,
        apiKeyId: actor.apiKeyId
      },
      ipAddress: actor.ipAddress
    });
  });
  const [created] = await db
    .select()
    .from(navigationItems)
    .where(eq(navigationItems.id, id))
    .limit(1);
  return { ok: true, status: 201, data: mapItem(created) };
}

export async function updateNavigationItem(
  id: string,
  input: Record<string, unknown>,
  actor: SiteActor
): Promise<NavigationResult<ReturnType<typeof mapItem>>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'menus.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to change website navigation.',
      code: 'menus.admin_required'
    };
  const expectedVersion = Number(input.lockVersion);
  return db.transaction(
    async (tx): Promise<NavigationResult<ReturnType<typeof mapItem>>> => {
      const [current] = await tx
        .select()
        .from(navigationItems)
        .where(eq(navigationItems.id, id))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'Navigation item not found.',
          code: 'menus.not_found'
        };
      if (current.lockVersion !== expectedVersion)
        return {
          ok: false,
          status: 409,
          message: 'Navigation changed elsewhere. Read it again before saving.',
          code: 'menus.changed_elsewhere',
          details: { currentLockVersion: current.lockVersion }
        };
      const link = normalizedLink(input, current);
      if (!link.label || !safeUrl.safeParse(link.href).success)
        return {
          ok: false,
          status: 400,
          message:
            'A label and valid internal or external destination are required.',
          code: 'menus.invalid_link'
        };
      const areaDefinition = configuredArea(current.area);
      if (!areaDefinition)
        return {
          ok: false,
          status: 409,
          message:
            'This navigation item belongs to an area no longer declared by the site.',
          code: 'menus.area_not_declared'
        };
      if (link.external && areaDefinition.allowExternal === false) {
        return {
          ok: false,
          status: 400,
          message: `${areaDefinition.label} does not allow external links.`,
          code: 'menus.external_not_allowed',
          params: { label: areaDefinition.label, area: areaDefinition.id }
        };
      }
      const nextVersion = current.lockVersion + 1;
      const values = {
        ...link,
        status: 'published',
        lockVersion: nextVersion,
        editedSinceSeed: true,
        updatedAt: new Date()
      };
      const update = await tx
        .update(navigationItems)
        .set(values)
        .where(
          and(
            eq(navigationItems.id, id),
            eq(navigationItems.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(update) !== 1)
        return {
          ok: false,
          status: 409,
          message: 'Navigation changed elsewhere. Read it again before saving.',
          code: 'menus.changed_elsewhere'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'navigation.update',
        entityType: 'navigation_item',
        entityId: id,
        payload: {
          locale: current.locale,
          area: current.area,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: mapItem({ ...current, ...values })
      };
    }
  );
}

export async function reorderNavigation(
  locale: string,
  area: NavigationArea,
  items: Array<{ id: string; lockVersion: number }>,
  actor: SiteActor
): Promise<
  NavigationResult<Array<{ id: string; order: number; lockVersion: number }>>
> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'menus.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to change website navigation.',
      code: 'menus.admin_required'
    };
  if (!configuredArea(area))
    return {
      ok: false,
      status: 400,
      message: 'Unknown navigation area.',
      code: 'menus.unknown_area'
    };
  if (!(await getSiteLocale(locale, { includeDrafts: true })))
    return {
      ok: false,
      status: 400,
      message: 'Unknown configured locale.',
      code: 'menus.unknown_language'
    };
  if (
    !items.length ||
    new Set(items.map((item) => item.id)).size !== items.length ||
    items.some(
      (item) => !Number.isInteger(item.lockVersion) || item.lockVersion < 1
    )
  ) {
    return {
      ok: false,
      status: 400,
      message:
        'Send every menu item once with its current lockVersion, in the desired order.',
      code: 'menus.invalid_order'
    };
  }
  return db.transaction(
    async (
      tx
    ): Promise<
      NavigationResult<
        Array<{ id: string; order: number; lockVersion: number }>
      >
    > => {
      const current = await tx
        .select()
        .from(navigationItems)
        .where(
          and(
            eq(navigationItems.locale, locale),
            eq(navigationItems.area, area)
          )
        )
        .orderBy(asc(navigationItems.id))
        .for('update');
      if (
        current.length !== items.length ||
        current.some((row) => !items.some((item) => item.id === row.id))
      )
        return {
          ok: false,
          status: 409,
          message: 'This menu changed. Read it again before reordering.',
          code: 'menus.menu_changed'
        };
      const byId = new Map(current.map((row) => [row.id, row]));
      for (const item of items) {
        const row = byId.get(item.id);
        if (!row || row.lockVersion !== item.lockVersion)
          return {
            ok: false,
            status: 409,
            message:
              'A menu item changed. Read the menu again before reordering.',
            code: 'menus.item_changed',
            details: { id: item.id, currentLockVersion: row?.lockVersion }
          };
      }
      const data: Array<{ id: string; order: number; lockVersion: number }> =
        [];
      for (const [index, item] of items.entries()) {
        const row = byId.get(item.id)!;
        if (row.sortOrder === index) {
          data.push({ id: row.id, order: index, lockVersion: row.lockVersion });
          continue;
        }
        const nextVersion = row.lockVersion + 1;
        const update = await tx
          .update(navigationItems)
          .set({
            sortOrder: index,
            lockVersion: nextVersion,
            editedSinceSeed: true,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(navigationItems.id, row.id),
              eq(navigationItems.lockVersion, row.lockVersion)
            )
          );
        if (affectedRowCount(update) !== 1)
          return {
            ok: false,
            status: 409,
            message: 'This menu changed. Read it again before reordering.',
            code: 'menus.menu_changed'
          };
        data.push({ id: row.id, order: index, lockVersion: nextVersion });
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'navigation.reorder',
        entityType: 'navigation_item',
        payload: {
          locale,
          area,
          orderedIds: items.map((item) => item.id),
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return { ok: true, status: 200, data };
    }
  );
}

export function configuredNavigationAreas() {
  return siteNavigationAreas(getConfiguredSiteDefinition());
}

export async function deleteNavigationItem(
  id: string,
  lockVersion: number,
  actor: SiteActor
): Promise<NavigationResult<{ id: string; label: string }>> {
  if (!db)
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'menus.database_not_configured'
    };
  if (!actor.isAdmin)
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to remove website navigation.',
      code: 'menus.admin_required'
    };
  return db.transaction(
    async (tx): Promise<NavigationResult<{ id: string; label: string }>> => {
      const [current] = await tx
        .select()
        .from(navigationItems)
        .where(eq(navigationItems.id, id))
        .limit(1)
        .for('update');
      if (!current)
        return {
          ok: false,
          status: 404,
          message: 'Navigation item not found.',
          code: 'menus.not_found'
        };
      if (current.lockVersion !== lockVersion)
        return {
          ok: false,
          status: 409,
          message:
            'Navigation changed elsewhere. Read it again before removing this item.',
          code: 'menus.changed_elsewhere',
          details: { currentLockVersion: current.lockVersion }
        };
      const removed = await tx
        .delete(navigationItems)
        .where(
          and(
            eq(navigationItems.id, id),
            eq(navigationItems.lockVersion, lockVersion)
          )
        );
      if (affectedRowCount(removed) !== 1)
        return {
          ok: false,
          status: 409,
          message:
            'Navigation changed elsewhere. Read it again before removing this item.',
          code: 'menus.changed_elsewhere'
        };
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'navigation.delete',
        entityType: 'navigation_item',
        entityId: id,
        payload: {
          label: current.label,
          locale: current.locale,
          area: current.area,
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return { ok: true, status: 200, data: { id, label: current.label } };
    }
  );
}
