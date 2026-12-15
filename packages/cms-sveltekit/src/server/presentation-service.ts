import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  fallbackBrandProfile,
  normalizeBrandProfilePayload,
  siteBrandProfileDefinition,
  validateBrandMediaAsset,
  validateBrandProfilePayload,
  type BrandMediaRole,
  type BrandProfilePayload,
  type BrandProfileValidationIssue,
  type ResolvedBrandMedia,
  type ResolvedBrandProfile
} from '@carlinacms/core/brand';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';
import {
  fallbackSiteSeo,
  normalizeSiteSeoPayload,
  siteSeoDefinition,
  validateSiteSeoPayload,
  type SiteSeoPayload,
  type SiteSeoValidationIssue
} from '@carlinacms/core/site-seo';
import {
  defaultThemePayload,
  normalizeThemePayload,
  resolveTheme,
  siteThemeDefinition,
  themeColorModes,
  validateThemePayload,
  type ResolvedTheme,
  type ThemePayload
} from '@carlinacms/core/theme';
import { themePreferenceStorageKey } from '@carlinacms/sveltekit/theme-preference';
import { resolveAdminThemePresentation } from '@carlinacms/sveltekit/admin/theme';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { db } from '@carlinacms/sveltekit/server/db';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  mediaAssets,
  mediaUsages,
  mediaVariants,
  revisions,
  siteBrandProfiles,
  siteSeoSettings,
  siteThemeSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  invalidateServerCache,
  memoizeServer
} from '@carlinacms/sveltekit/server/server-cache';

const singletonId = 'site';
const presentationCacheTtlMs = 15_000;

export type PresentationResult<T> =
  | { ok: true; status: 200; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      /** Stable display code, qualified with its domain. */
      code?: string;
      /** Values for the translated message's `{name}` placeholders. */
      params?: Readonly<Record<string, string | number>>;
      details?: Record<string, unknown>;
    };

function actorAudit(actor: SiteActor) {
  return {
    surface: actor.surface,
    apiKeyId: actor.apiKeyId
  };
}

function conflict(
  domainCode: string,
  domainLabel: string,
  currentLockVersion?: number
): PresentationResult<never> {
  return {
    ok: false,
    status: 409,
    message: `${domainLabel} changed elsewhere. Read it again before saving.`,
    code: `${domainCode}.changed_elsewhere`,
    ...(currentLockVersion === undefined
      ? {}
      : { details: { currentLockVersion } })
  };
}

function concurrentInsertConflict(
  cause: unknown,
  domainCode: string,
  domainLabel: string
): PresentationResult<never> {
  if (isDuplicateKeyError(cause)) {
    return conflict(domainCode, domainLabel);
  }
  throw cause;
}

function adminRequired(actor: SiteActor, domainCode: string) {
  return actor.isAdmin
    ? undefined
    : {
        ok: false as const,
        status: 403 as const,
        message:
          'Administrator access is required to change global presentation settings.',
        code: `${domainCode}.admin_required`
      };
}

function brandStaticFallback(
  role: BrandMediaRole,
  alt: string,
  decorative: boolean
): ResolvedBrandMedia | undefined {
  const site = getConfiguredSiteDefinition();
  if (role === 'default-social-image') return undefined;
  return {
    role,
    path: site.organization.logo.path,
    width: site.organization.logo.width,
    height: site.organization.logo.height,
    alt: decorative ? '' : alt,
    decorative,
    fallback: true
  };
}

async function resolveBrand(
  payload: BrandProfilePayload,
  locale: string
): Promise<{
  profile: ResolvedBrandProfile;
  issues: BrandProfileValidationIssue[];
}> {
  const site = getConfiguredSiteDefinition();
  const definition = siteBrandProfileDefinition(site);
  const mediaIds = [
    ...new Set(
      Object.values(payload.media)
        .map((value) => value?.mediaId)
        .filter((value): value is string => Boolean(value))
    )
  ];
  const [assets, variants] =
    db && mediaIds.length
      ? await Promise.all([
          db
            .select({
              id: mediaAssets.id,
              mimeType: mediaAssets.mimeType,
              width: mediaAssets.width,
              height: mediaAssets.height
            })
            .from(mediaAssets)
            .where(inArray(mediaAssets.id, mediaIds)),
          db
            .select({
              mediaId: mediaVariants.mediaId,
              kind: mediaVariants.kind,
              format: mediaVariants.format,
              width: mediaVariants.width,
              height: mediaVariants.height
            })
            .from(mediaVariants)
            .where(inArray(mediaVariants.mediaId, mediaIds))
        ])
      : [[], []];
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const issues: BrandProfileValidationIssue[] = [];
  const resolved = new Map<BrandMediaRole, ResolvedBrandMedia>();
  for (const role of definition.roles) {
    const value = payload.media[role.id];
    const asset = value ? assetsById.get(value.mediaId) : undefined;
    if (value && asset) {
      const candidateKind =
        role.derivativeKind === 'logo' || role.derivativeKind === 'responsive'
          ? role.derivativeKind
          : undefined;
      const candidates =
        candidateKind && asset.mimeType !== 'image/svg+xml'
          ? variants
              .filter(
                (variant) =>
                  variant.mediaId === asset.id &&
                  variant.kind === candidateKind &&
                  variant.format === 'webp' &&
                  Number.isSafeInteger(variant.width) &&
                  variant.width > 0 &&
                  Number.isSafeInteger(variant.height) &&
                  variant.height > 0
              )
              .sort((first, second) => {
                if (first.width !== second.width) {
                  return first.width - second.width;
                }
                if (first.height !== second.height) {
                  return first.height - second.height;
                }
                return 0;
              })
              .map((variant) => ({
                path: `/media/${asset.id}/${variant.width}.webp`,
                width: variant.width,
                height: variant.height
              }))
          : [];
      const alphaSafeVariant =
        asset.mimeType !== 'image/svg+xml' && role.preserveAlpha
          ? variants
              .filter(
                (variant) =>
                  variant.mediaId === asset.id &&
                  variant.kind === role.derivativeKind &&
                  variant.format === 'webp'
              )
              .sort(
                (first, second) =>
                  Math.abs(first.width - 384) - Math.abs(second.width - 384)
              )[0]
          : undefined;
      resolved.set(role.id, {
        role: role.id,
        path: alphaSafeVariant
          ? `/media/${asset.id}/${alphaSafeVariant.width}.webp`
          : `/media/${asset.id}`,
        mediaId: asset.id,
        width: alphaSafeVariant?.width ?? asset.width ?? undefined,
        height: alphaSafeVariant?.height ?? asset.height ?? undefined,
        ...(candidates.length ? { candidates } : {}),
        alt: value.decorative
          ? ''
          : (value.alt[locale] ??
            value.alt[site.localization.primaryLocale] ??
            Object.values(value.alt)[0] ??
            ''),
        decorative: value.decorative,
        fallback: false
      });
      continue;
    }
    if (value && !asset) {
      issues.push({
        severity: 'warning',
        path: `media.${role.id}.mediaId`,
        code: 'missing_media_asset',
        message: `${role.label} references an unavailable media asset and is using the static fallback.`,
        params: { label: role.label }
      });
    }
    const fallback = brandStaticFallback(
      role.id,
      payload.organization.name,
      role.decorativeAllowed
    );
    if (fallback) resolved.set(role.id, fallback);
  }
  return {
    profile: {
      organization: payload.organization,
      media: Object.fromEntries(resolved)
    },
    issues
  };
}

async function storedBrandProfile() {
  if (!db) return undefined;
  const [row] = await db
    .select()
    .from(siteBrandProfiles)
    .where(eq(siteBrandProfiles.id, singletonId))
    .limit(1);
  return row;
}

async function loadBrandProfile(
  locale = getConfiguredSiteDefinition().localization.primaryLocale
): Promise<PresentationResult<Record<string, unknown>>> {
  const site = getConfiguredSiteDefinition();
  const definition = siteBrandProfileDefinition(site);
  let row: Awaited<ReturnType<typeof storedBrandProfile>>;
  let persistenceAvailable = Boolean(db);
  try {
    row = await storedBrandProfile();
  } catch {
    persistenceAvailable = false;
  }
  const stored = row
    ? fromJsonColumn<BrandProfilePayload>(row.payload)
    : undefined;
  const validation = stored
    ? validateBrandProfilePayload(definition, site, stored)
    : undefined;
  const normalized = stored
    ? normalizeBrandProfilePayload(definition, site, stored)
    : fallbackBrandProfile(site);
  const normalizedValidation = validateBrandProfilePayload(
    definition,
    site,
    normalized
  );
  const resolvedPayload =
    validation?.valid || normalizedValidation.valid
      ? normalized
      : fallbackBrandProfile(site);
  const resolved = await resolveBrand(resolvedPayload, locale).catch(() => ({
    profile: {
      organization: resolvedPayload.organization,
      media: Object.fromEntries(
        definition.roles.flatMap((role) => {
          const fallback = brandStaticFallback(
            role.id,
            resolvedPayload.organization.name,
            role.decorativeAllowed
          );
          return fallback ? [[role.id, fallback]] : [];
        })
      )
    },
    issues: []
  }));
  return {
    ok: true,
    status: 200,
    data: {
      definition,
      payload: normalized,
      resolved: resolved.profile,
      lockVersion: row?.lockVersion ?? 0,
      stored: Boolean(row && validation?.valid),
      persistenceAvailable,
      issues: [...(validation?.issues ?? []), ...resolved.issues]
    }
  };
}

export function readBrandProfile(
  locale = getConfiguredSiteDefinition().localization.primaryLocale
) {
  return memoizeServer(
    `site-presentation:brand:${locale}`,
    presentationCacheTtlMs,
    () => loadBrandProfile(locale)
  );
}

async function validateBrandAssets(payload: BrandProfilePayload) {
  const definition = siteBrandProfileDefinition(getConfiguredSiteDefinition());
  const ids = Object.values(payload.media)
    .map((value) => value?.mediaId)
    .filter((value): value is string => Boolean(value));
  const assets =
    db && ids.length
      ? await db
          .select()
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, [...new Set(ids)]))
      : [];
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const issues: BrandProfileValidationIssue[] = [];
  for (const role of definition.roles) {
    const value = payload.media[role.id];
    if (!value) continue;
    const asset = byId.get(value.mediaId);
    if (!asset) {
      issues.push({
        severity: 'error',
        path: `media.${role.id}.mediaId`,
        code: 'media_not_found',
        message: `${role.label} media asset was not found.`,
        params: { label: role.label }
      });
      continue;
    }
    issues.push(...validateBrandMediaAsset(role, asset));
  }
  return issues;
}

export async function updateBrandProfile(
  payload: BrandProfilePayload,
  lockVersion: number,
  actor: SiteActor
): Promise<PresentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'brand.database_not_configured'
    };
  }
  const denied = adminRequired(actor, 'brand');
  if (denied) return denied;
  if (!Number.isInteger(lockVersion) || lockVersion < 0) {
    return {
      ok: false,
      status: 400,
      message: 'Read the brand profile first and send its lockVersion.',
      code: 'brand.read_first'
    };
  }
  const site = getConfiguredSiteDefinition();
  const definition = siteBrandProfileDefinition(site);
  const validation = validateBrandProfilePayload(definition, site, payload);
  const assetIssues = await validateBrandAssets(payload);
  const errors = [...validation.issues, ...assetIssues].filter(
    (issue) => issue.severity === 'error'
  );
  if (errors.length) {
    return {
      ok: false,
      status: 400,
      message: 'The brand profile is invalid.',
      code: 'brand.invalid',
      details: { issues: [...validation.issues, ...assetIssues] }
    };
  }
  const outcome = await db
    .transaction(
      async (tx): Promise<PresentationResult<{ lockVersion: number }>> => {
        const [current] = await tx
          .select()
          .from(siteBrandProfiles)
          .where(eq(siteBrandProfiles.id, singletonId))
          .limit(1)
          .for('update');
        const currentPayload = current
          ? normalizeBrandProfilePayload(
              definition,
              site,
              fromJsonColumn<BrandProfilePayload>(current.payload)
            )
          : fallbackBrandProfile(site);
        const currentVersion = current?.lockVersion ?? 0;
        if (currentVersion !== lockVersion) {
          return conflict('brand', 'Brand profile', currentVersion);
        }
        for (const field of ['name', 'countryCode', 'contactType'] as const) {
          if (
            !definition.editableOrganizationFields.includes(field) &&
            payload.organization[field] !== currentPayload.organization[field]
          ) {
            return {
              ok: false,
              status: 400,
              message: `Organization ${field} is code-owned by this implementation.`,
              code: 'brand.code_owned'
            };
          }
        }
        const nextVersion = currentVersion + 1;
        if (current) {
          const update = await tx
            .update(siteBrandProfiles)
            .set({
              payload,
              lockVersion: nextVersion,
              updatedAt: new Date()
            })
            .where(
              and(
                eq(siteBrandProfiles.id, singletonId),
                eq(siteBrandProfiles.lockVersion, currentVersion)
              )
            );
          if (affectedRowCount(update) !== 1) {
            return conflict('brand', 'Brand profile');
          }
        } else {
          await tx.insert(siteBrandProfiles).values({
            id: singletonId,
            payload,
            lockVersion: nextVersion
          });
        }
        await tx
          .delete(mediaUsages)
          .where(
            and(
              eq(mediaUsages.ownerType, 'site_brand'),
              eq(mediaUsages.ownerId, singletonId)
            )
          );
        const usages = Object.entries(payload.media).flatMap(([role, value]) =>
          value
            ? [
                {
                  id: randomUUID(),
                  mediaId: value.mediaId,
                  ownerType: 'site_brand',
                  ownerId: singletonId,
                  field: role
                }
              ]
            : []
        );
        if (usages.length) await tx.insert(mediaUsages).values(usages);
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: actor.userId,
          action: 'site.brand.update',
          entityType: 'site_brand',
          entityId: singletonId,
          payload: {
            roles: Object.keys(payload.media),
            organization: payload.organization,
            ...actorAudit(actor)
          },
          ipAddress: actor.ipAddress
        });
        return {
          ok: true,
          status: 200,
          data: { lockVersion: nextVersion }
        };
      }
    )
    .catch((cause) =>
      concurrentInsertConflict(cause, 'brand', 'Brand profile')
    );
  if (!outcome.ok) return outcome;
  invalidateServerCache('site-presentation');
  return readBrandProfile();
}

async function storedThemeSettings() {
  if (!db) return undefined;
  const [row] = await db
    .select()
    .from(siteThemeSettings)
    .where(eq(siteThemeSettings.id, singletonId))
    .limit(1);
  return row;
}

async function loadThemeSettings(): Promise<
  PresentationResult<Record<string, unknown>>
> {
  const site = getConfiguredSiteDefinition();
  const definition = siteThemeDefinition(site);
  const colorModes = themeColorModes(definition);
  let row: Awaited<ReturnType<typeof storedThemeSettings>>;
  let persistenceAvailable = Boolean(db);
  try {
    row = await storedThemeSettings();
  } catch {
    persistenceAvailable = false;
  }
  const stored = row ? fromJsonColumn<ThemePayload>(row.payload) : undefined;
  const validation = stored
    ? validateThemePayload(definition, stored)
    : undefined;
  const normalized = stored
    ? normalizeThemePayload(definition, stored)
    : defaultThemePayload(definition);
  const normalizedValidation = validateThemePayload(definition, normalized);
  const payload = normalizedValidation.valid
    ? normalizedValidation.payload
    : defaultThemePayload(definition);
  const resolved = resolveTheme(definition, payload);
  return {
    ok: true,
    status: 200,
    data: {
      definition,
      payload,
      resolved,
      preference: {
        colorModes,
        fixedMode: colorModes.length === 1 ? colorModes[0] : undefined,
        storageKey:
          colorModes.length === 1
            ? undefined
            : themePreferenceStorageKey(site.id)
      },
      lockVersion: row?.lockVersion ?? 0,
      stored: Boolean(row && validation?.valid),
      persistenceAvailable,
      issues: validation?.issues ?? resolved.contrast
    }
  };
}

export function readThemeSettings() {
  return memoizeServer(
    'site-presentation:theme',
    presentationCacheTtlMs,
    loadThemeSettings
  );
}

export function validateThemeSettings(payload: ThemePayload) {
  const site = getConfiguredSiteDefinition();
  const definition = siteThemeDefinition(site);
  return validateThemePayload(definition, payload);
}

async function nextThemeRevision(
  tx: Parameters<NonNullable<typeof db>['transaction']>[0] extends (
    transaction: infer T
  ) => unknown
    ? T
    : never,
  snapshot: ThemePayload,
  actorId: string
) {
  const [latest] = await tx
    .select({
      revisionNumber: revisions.revisionNumber
    })
    .from(revisions)
    .where(
      and(
        eq(revisions.entityType, 'site_theme'),
        eq(revisions.entityId, singletonId)
      )
    )
    .orderBy(desc(revisions.revisionNumber))
    .limit(1);
  const revisionNumber = (latest?.revisionNumber ?? 0) + 1;
  await tx.insert(revisions).values({
    id: randomUUID(),
    entityType: 'site_theme',
    entityId: singletonId,
    revisionNumber,
    snapshot,
    createdBy: actorId
  });
  return revisionNumber;
}

export async function updateThemeSettings(
  payload: ThemePayload,
  lockVersion: number,
  actor: SiteActor
): Promise<PresentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'theme.database_not_configured'
    };
  }
  const denied = adminRequired(actor, 'theme');
  if (denied) return denied;
  if (!Number.isInteger(lockVersion) || lockVersion < 0) {
    return {
      ok: false,
      status: 400,
      message: 'Read the theme first and send its lockVersion.',
      code: 'theme.read_first'
    };
  }
  const definition = siteThemeDefinition(getConfiguredSiteDefinition());
  const validation = validateThemePayload(definition, payload);
  if (!validation.valid) {
    return {
      ok: false,
      status: 400,
      message: 'The theme is invalid.',
      code: 'theme.invalid',
      details: { issues: validation.issues }
    };
  }
  const normalized = validation.payload;
  const outcome = await db
    .transaction(
      async (tx): Promise<PresentationResult<{ lockVersion: number }>> => {
        const [current] = await tx
          .select()
          .from(siteThemeSettings)
          .where(eq(siteThemeSettings.id, singletonId))
          .limit(1)
          .for('update');
        const currentPayload = current
          ? validateThemePayload(
              definition,
              fromJsonColumn<ThemePayload>(current.payload)
            ).payload
          : defaultThemePayload(definition);
        const currentVersion = current?.lockVersion ?? 0;
        if (currentVersion !== lockVersion) {
          return conflict('theme', 'Theme', currentVersion);
        }
        for (const token of definition.tokens) {
          if (
            !token.editable &&
            JSON.stringify(normalized.values[token.id]) !==
              JSON.stringify(currentPayload.values[token.id])
          ) {
            return {
              ok: false,
              status: 400,
              message: `Theme token "${token.id}" is code-owned by this implementation.`,
              code: 'theme.code_owned',
              params: { label: token.label, tokenId: token.id }
            };
          }
        }
        const [latest] = await tx
          .select({
            snapshot: revisions.snapshot,
            revisionNumber: revisions.revisionNumber
          })
          .from(revisions)
          .where(
            and(
              eq(revisions.entityType, 'site_theme'),
              eq(revisions.entityId, singletonId)
            )
          )
          .orderBy(desc(revisions.revisionNumber))
          .limit(1);
        if (!latest) {
          await nextThemeRevision(tx, currentPayload, actor.userId);
        }
        const nextVersion = currentVersion + 1;
        if (current) {
          const update = await tx
            .update(siteThemeSettings)
            .set({
              payload: normalized,
              lockVersion: nextVersion,
              updatedAt: new Date()
            })
            .where(
              and(
                eq(siteThemeSettings.id, singletonId),
                eq(siteThemeSettings.lockVersion, currentVersion)
              )
            );
          if (affectedRowCount(update) !== 1) return conflict('theme', 'Theme');
        } else {
          await tx.insert(siteThemeSettings).values({
            id: singletonId,
            payload: normalized,
            lockVersion: nextVersion
          });
        }
        const revisionNumber = await nextThemeRevision(
          tx,
          normalized,
          actor.userId
        );
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: actor.userId,
          action: 'site.theme.update',
          entityType: 'site_theme',
          entityId: singletonId,
          payload: {
            revisionNumber,
            warnings: validation.issues.filter(
              (issue) => issue.severity === 'warning'
            ),
            ...actorAudit(actor)
          },
          ipAddress: actor.ipAddress
        });
        return {
          ok: true,
          status: 200,
          data: { lockVersion: nextVersion }
        };
      }
    )
    .catch((cause) => concurrentInsertConflict(cause, 'theme', 'Theme'));
  if (!outcome.ok) return outcome;
  invalidateServerCache('site-presentation');
  return readThemeSettings();
}

export async function listThemeRevisions(): Promise<
  PresentationResult<Record<string, unknown>[]>
> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'theme.database_not_configured'
    };
  }
  const rows = await db
    .select()
    .from(revisions)
    .where(
      and(
        eq(revisions.entityType, 'site_theme'),
        eq(revisions.entityId, singletonId)
      )
    )
    .orderBy(desc(revisions.revisionNumber));
  return {
    ok: true,
    status: 200,
    data: rows.map((row) => ({
      id: row.id,
      revisionNumber: row.revisionNumber,
      payload: fromJsonColumn<ThemePayload>(row.snapshot),
      createdAt: row.createdAt,
      createdBy: row.createdBy
    }))
  };
}

export async function restoreThemeRevision(
  revisionId: string,
  lockVersion: number,
  actor: SiteActor
): Promise<PresentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'theme.database_not_configured'
    };
  }
  const denied = adminRequired(actor, 'theme');
  if (denied) return denied;
  if (!revisionId || !Number.isInteger(lockVersion) || lockVersion < 1) {
    return {
      ok: false,
      status: 400,
      message: 'Choose a theme revision and send the current lockVersion.',
      code: 'theme.revision_required'
    };
  }
  const definition = siteThemeDefinition(getConfiguredSiteDefinition());
  const outcome = await db.transaction(
    async (tx): Promise<PresentationResult<{ lockVersion: number }>> => {
      const [[current], [revision]] = await Promise.all([
        tx
          .select()
          .from(siteThemeSettings)
          .where(eq(siteThemeSettings.id, singletonId))
          .limit(1)
          .for('update'),
        tx
          .select()
          .from(revisions)
          .where(
            and(
              eq(revisions.id, revisionId),
              eq(revisions.entityType, 'site_theme'),
              eq(revisions.entityId, singletonId)
            )
          )
          .limit(1)
      ]);
      if (!current) {
        return {
          ok: false,
          status: 404,
          message: 'Stored theme settings were not found.',
          code: 'theme.settings_not_found'
        };
      }
      if (!revision) {
        return {
          ok: false,
          status: 404,
          message: 'Theme revision was not found.',
          code: 'theme.revision_not_found'
        };
      }
      if (current.lockVersion !== lockVersion) {
        return conflict('theme', 'Theme', current.lockVersion);
      }
      const validation = validateThemePayload(
        definition,
        fromJsonColumn<ThemePayload>(revision.snapshot)
      );
      if (!validation.valid) {
        return {
          ok: false,
          status: 400,
          message:
            'That revision is incompatible with the current theme definition.',
          code: 'theme.revision_incompatible',
          details: { issues: validation.issues }
        };
      }
      const nextVersion = current.lockVersion + 1;
      const update = await tx
        .update(siteThemeSettings)
        .set({
          payload: validation.payload,
          lockVersion: nextVersion,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(siteThemeSettings.id, singletonId),
            eq(siteThemeSettings.lockVersion, current.lockVersion)
          )
        );
      if (affectedRowCount(update) !== 1) return conflict('theme', 'Theme');
      const restoredAsRevision = await nextThemeRevision(
        tx,
        validation.payload,
        actor.userId
      );
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: 'site.theme.restore',
        entityType: 'site_theme',
        entityId: singletonId,
        payload: {
          sourceRevisionId: revision.id,
          sourceRevisionNumber: revision.revisionNumber,
          restoredAsRevision,
          ...actorAudit(actor)
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: 200,
        data: { lockVersion: nextVersion }
      };
    }
  );
  if (!outcome.ok) return outcome;
  invalidateServerCache('site-presentation');
  return readThemeSettings();
}

async function storedSiteSeo() {
  if (!db) return undefined;
  const [row] = await db
    .select()
    .from(siteSeoSettings)
    .where(eq(siteSeoSettings.id, singletonId))
    .limit(1);
  return row;
}

async function loadSiteSeoSettings(): Promise<
  PresentationResult<Record<string, unknown>>
> {
  const site = getConfiguredSiteDefinition();
  const definition = siteSeoDefinition(site);
  let row: Awaited<ReturnType<typeof storedSiteSeo>>;
  let persistenceAvailable = Boolean(db);
  try {
    row = await storedSiteSeo();
  } catch {
    persistenceAvailable = false;
  }
  const stored = row ? fromJsonColumn<SiteSeoPayload>(row.payload) : undefined;
  const validation = stored
    ? validateSiteSeoPayload(definition, site, stored)
    : undefined;
  const normalized = stored
    ? normalizeSiteSeoPayload(site, stored)
    : fallbackSiteSeo(site);
  const normalizedValidation = validateSiteSeoPayload(
    definition,
    site,
    normalized
  );
  const payload = normalizedValidation.valid
    ? normalized
    : fallbackSiteSeo(site);
  return {
    ok: true,
    status: 200,
    data: {
      definition,
      payload,
      lockVersion: row?.lockVersion ?? 0,
      stored: Boolean(row && validation?.valid),
      persistenceAvailable,
      issues: validation?.issues ?? []
    }
  };
}

export function readSiteSeoSettings() {
  return memoizeServer(
    'site-presentation:seo',
    presentationCacheTtlMs,
    loadSiteSeoSettings
  );
}

function lockedSeoIssues(current: SiteSeoPayload, next: SiteSeoPayload) {
  const definition = siteSeoDefinition(getConfiguredSiteDefinition());
  const issues: SiteSeoValidationIssue[] = [];
  if (
    !definition.indexingEditable &&
    current.indexingEnabled !== next.indexingEnabled
  ) {
    issues.push({
      severity: 'error',
      path: 'indexingEnabled',
      code: 'code_owned',
      message: 'Indexing state is code-owned by this implementation.'
    });
  }
  for (const locale of Object.keys(current.localizations)) {
    const before = current.localizations[locale];
    const after = next.localizations[locale];
    if (!after) continue;
    for (const [editable, fields] of [
      [definition.siteNameEditable, ['siteName']],
      [definition.titleTemplateEditable, ['titleTemplate']],
      [definition.defaultDescriptionEditable, ['defaultDescription']],
      [
        definition.socialDefaultsEditable,
        ['defaultSocialTitle', 'defaultSocialDescription']
      ]
    ] as const) {
      if (editable) continue;
      for (const field of fields) {
        if (before[field] !== after[field]) {
          issues.push({
            severity: 'error',
            path: `localizations.${locale}.${field}`,
            code: 'code_owned',
            message: `${field} is code-owned by this implementation.`
          });
        }
      }
    }
  }
  return issues;
}

export async function updateSiteSeoSettings(
  payload: SiteSeoPayload,
  lockVersion: number,
  actor: SiteActor
): Promise<PresentationResult<Record<string, unknown>>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'seo.database_not_configured'
    };
  }
  const denied = adminRequired(actor, 'seo');
  if (denied) return denied;
  if (!Number.isInteger(lockVersion) || lockVersion < 0) {
    return {
      ok: false,
      status: 400,
      message: 'Read the site SEO settings first and send their lockVersion.',
      code: 'seo.read_first'
    };
  }
  const site = getConfiguredSiteDefinition();
  const definition = siteSeoDefinition(site);
  const validation = validateSiteSeoPayload(definition, site, payload);
  if (!validation.valid) {
    return {
      ok: false,
      status: 400,
      message: 'The site SEO settings are invalid.',
      code: 'seo.invalid',
      details: { issues: validation.issues }
    };
  }
  const outcome = await db
    .transaction(
      async (tx): Promise<PresentationResult<{ lockVersion: number }>> => {
        const [current] = await tx
          .select()
          .from(siteSeoSettings)
          .where(eq(siteSeoSettings.id, singletonId))
          .limit(1)
          .for('update');
        const currentPayload = current
          ? normalizeSiteSeoPayload(
              site,
              fromJsonColumn<SiteSeoPayload>(current.payload)
            )
          : fallbackSiteSeo(site);
        const currentVersion = current?.lockVersion ?? 0;
        if (currentVersion !== lockVersion) {
          return conflict('seo', 'Site SEO settings', currentVersion);
        }
        const locked = lockedSeoIssues(currentPayload, payload);
        if (locked.length) {
          return {
            ok: false,
            status: 400,
            message: 'The update changes code-owned site SEO settings.',
            code: 'seo.code_owned',
            details: { issues: locked }
          };
        }
        const nextVersion = currentVersion + 1;
        if (current) {
          const update = await tx
            .update(siteSeoSettings)
            .set({
              payload,
              lockVersion: nextVersion,
              updatedAt: new Date()
            })
            .where(
              and(
                eq(siteSeoSettings.id, singletonId),
                eq(siteSeoSettings.lockVersion, currentVersion)
              )
            );
          if (affectedRowCount(update) !== 1) {
            return conflict('seo', 'Site SEO settings');
          }
        } else {
          await tx.insert(siteSeoSettings).values({
            id: singletonId,
            payload,
            lockVersion: nextVersion
          });
        }
        await tx.insert(auditEvents).values({
          id: randomUUID(),
          actorId: actor.userId,
          action: 'site.seo.update',
          entityType: 'site_seo',
          entityId: singletonId,
          payload: {
            indexingEnabled: payload.indexingEnabled,
            locales: Object.keys(payload.localizations),
            ...actorAudit(actor)
          },
          ipAddress: actor.ipAddress
        });
        return {
          ok: true,
          status: 200,
          data: { lockVersion: nextVersion }
        };
      }
    )
    .catch((cause) =>
      concurrentInsertConflict(cause, 'seo', 'Site SEO settings')
    );
  if (!outcome.ok) return outcome;
  invalidateServerCache('site-presentation');
  return readSiteSeoSettings();
}

export async function readSitePresentation(locale: string) {
  const [brand, theme, seo] = await Promise.all([
    readBrandProfile(locale),
    readThemeSettings(),
    readSiteSeoSettings()
  ]);
  const themeData = theme.ok ? theme.data : undefined;
  const site = getConfiguredSiteDefinition();
  return {
    brand: brand.ok ? brand.data : undefined,
    theme: themeData,
    editorTheme: themeData
      ? resolveAdminThemePresentation(
          themeData.resolved as ResolvedTheme,
          site.id
        )
      : undefined,
    seo: seo.ok ? seo.data : undefined
  };
}

export interface PublicSitePresentation {
  brand?: {
    resolved: ResolvedBrandProfile;
  };
  theme?: {
    resolved: Pick<ResolvedTheme, 'cssText'>;
    preference: {
      storageKey?: string;
    };
  };
  seo?: {
    payload: SiteSeoPayload;
  };
}

function projectPublicBrand(brand: ResolvedBrandProfile): ResolvedBrandProfile {
  return {
    organization: { ...brand.organization },
    media: Object.fromEntries(
      Object.entries(brand.media).flatMap(([role, value]) => {
        if (!value) return [];
        const { mediaId: _mediaId, ...publicMedia } = value;
        return [[role, publicMedia]];
      })
    )
  };
}

/**
 * Resolves the bounded presentation needed by anonymous rendering without
 * serializing editable definitions, raw inputs, validation issues, storage
 * state, concurrency versions, or the editor theme.
 */
export function projectPublicSitePresentation(
  presentation: Awaited<ReturnType<typeof readSitePresentation>>
): PublicSitePresentation {
  const resolvedBrand = presentation.brand?.resolved as
    ResolvedBrandProfile | undefined;
  const theme = presentation.theme as
    | {
        resolved: ResolvedTheme;
        preference: { storageKey?: string };
      }
    | undefined;
  const seoPayload = presentation.seo?.payload as SiteSeoPayload | undefined;
  return {
    brand: resolvedBrand
      ? {
          resolved: projectPublicBrand(resolvedBrand)
        }
      : undefined,
    theme: theme
      ? {
          resolved: {
            cssText: theme.resolved.cssText
          },
          preference: {
            storageKey: theme.preference.storageKey
          }
        }
      : undefined,
    seo: seoPayload ? { payload: seoPayload } : undefined
  };
}

export async function readPublicSitePresentation(locale: string) {
  return projectPublicSitePresentation(await readSitePresentation(locale));
}
