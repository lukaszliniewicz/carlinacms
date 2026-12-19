import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type {
  NewsAttributionMode,
  NewsAuthorAttribution,
  NewsAuthorProfile,
  NewsPersonProvider
} from '../types';
import { db } from '@carlinacms/sveltekit/server/db';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  auditEvents,
  mediaAssets,
  mediaUsages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { user } from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { sanitizeRichText } from '@carlinacms/sveltekit/server/content/sanitize';
import {
  getSiteConfiguration,
  getSiteLocale
} from '@carlinacms/sveltekit/server/locale';
import { memoizeRequest } from '@carlinacms/sveltekit/server/request-cache';
import { newsAuthorLocalizations, newsAuthors } from './db-schema';

export interface NewsAuthorActor {
  userId: string;
  isAdmin: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
}

type AuthorResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 503;
      message: string;
      code?: string;
      details?: Record<string, unknown>;
    };

export type AttributionSource = {
  attributionMode?: string | null;
  authorName?: string | null;
  authorProfileId?: string | null;
};

export interface NewsAuthorAttributionRequest {
  source: AttributionSource;
  locale: string;
}

export function projectNewsAuthorAttribution(input: {
  profileId: string;
  fallbackName?: string;
  localized?: {
    displayName?: string | null;
    biographyHtml?: string | null;
    portraitAlt?: string | null;
  };
  person?: Awaited<ReturnType<NewsPersonProvider['resolve']>>;
  portrait?: {
    id: string;
    width?: number | null;
    height?: number | null;
    credit?: string | null;
  };
}): NewsAuthorAttribution | undefined {
  if (input.person?.displayName) {
    return {
      profileId: input.profileId,
      displayName: input.person.displayName,
      biographyHtml: input.person.biographyHtml,
      image: input.person.image,
      imageWidth: input.person.imageWidth,
      imageHeight: input.person.imageHeight,
      alt: input.person.alt,
      credit: input.person.credit,
      url: input.person.url
    };
  }
  const displayName = input.localized?.displayName || input.fallbackName;
  if (!displayName) return undefined;
  return {
    profileId: input.profileId,
    displayName,
    biographyHtml: input.localized?.biographyHtml ?? undefined,
    image: input.portrait ? `/media/${input.portrait.id}` : undefined,
    imageWidth: input.portrait?.width ?? undefined,
    imageHeight: input.portrait?.height ?? undefined,
    alt: input.localized?.portraitAlt ?? undefined,
    credit: input.portrait?.credit ?? undefined
  };
}

const text = (value: unknown, limit: number) =>
  String(value ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, limit);

export function normalizeAttributionMode(
  value: unknown,
  fallback: NewsAttributionMode = 'none'
): NewsAttributionMode {
  return value === 'byline' || value === 'profile' || value === 'none'
    ? value
    : fallback;
}

async function validatePortrait(mediaId: string | null | undefined) {
  if (!db || !mediaId) return undefined;
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1);
  return asset?.mimeType.startsWith('image/') ? asset : undefined;
}

export async function listNewsAuthorProfiles(
  locale?: string,
  currentUserId?: string
): Promise<AuthorResult<NewsAuthorProfile[]>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'database_not_configured'
    };
  }
  if (locale && !(await getSiteLocale(locale, { includeDrafts: true }))) {
    return { ok: false, status: 400, message: 'Unknown configured locale.' };
  }
  const profiles = await db
    .select()
    .from(newsAuthors)
    .orderBy(newsAuthors.createdAt);
  if (!profiles.length) return { ok: true, status: 200, data: [] };
  const profileIds = profiles.map((profile) => profile.id);
  const portraitIds = profiles.flatMap((profile) =>
    profile.portraitMediaId ? [profile.portraitMediaId] : []
  );
  const [localizations, assets] = await Promise.all([
    db
      .select()
      .from(newsAuthorLocalizations)
      .where(
        and(
          inArray(newsAuthorLocalizations.authorId, profileIds),
          ...(locale ? [eq(newsAuthorLocalizations.locale, locale)] : [])
        )
      ),
    portraitIds.length
      ? db
          .select()
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, portraitIds))
      : []
  ]);
  const byProfile = new Map<string, typeof localizations>();
  for (const localization of localizations) {
    const items = byProfile.get(localization.authorId) ?? [];
    items.push(localization);
    byProfile.set(localization.authorId, items);
  }
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  return {
    ok: true,
    status: 200,
    data: profiles.map((profile) => {
      const asset = profile.portraitMediaId
        ? assetById.get(profile.portraitMediaId)
        : undefined;
      return {
        id: profile.id,
        portraitMediaId: profile.portraitMediaId ?? undefined,
        portrait: profile.portraitMediaId
          ? `/media/${profile.portraitMediaId}`
          : undefined,
        portraitWidth: asset?.width ?? undefined,
        portraitHeight: asset?.height ?? undefined,
        portraitCredit: asset?.credit ?? undefined,
        personReference: profile.personReference ?? undefined,
        lockVersion: profile.lockVersion,
        localizations: (byProfile.get(profile.id) ?? []).map((item) => ({
          locale: item.locale,
          displayName: item.displayName,
          biographyHtml: item.biographyHtml ?? undefined,
          portraitAlt: item.portraitAlt ?? undefined
        })),
        isOwnProfile: profile.userId === currentUserId
      };
    })
  };
}

export async function saveNewsAuthorProfile(
  input: Record<string, unknown>,
  actor: NewsAuthorActor
): Promise<AuthorResult<NewsAuthorProfile>> {
  if (!db) {
    return {
      ok: false,
      status: 503,
      message: 'The database is not configured.',
      code: 'database_not_configured'
    };
  }
  const locale = text(input.locale, 35);
  if (!locale || !(await getSiteLocale(locale, { includeDrafts: true }))) {
    return { ok: false, status: 400, message: 'Choose a configured locale.' };
  }
  const displayName = text(input.displayName, 180);
  const biographyHtml = sanitizeRichText(String(input.biographyHtml ?? ''));
  const portraitAlt = text(input.portraitAlt, 500);
  const personReference = text(input.personReference, 191) || null;
  const requestedPortrait =
    input.portraitMediaId === undefined
      ? undefined
      : text(input.portraitMediaId, 36) || null;
  if (!displayName) {
    return {
      ok: false,
      status: 400,
      message: 'The author display name is required.'
    };
  }

  const requestedId = text(input.profileId, 36);
  const [byId] = requestedId
    ? await db
        .select()
        .from(newsAuthors)
        .where(eq(newsAuthors.id, requestedId))
        .limit(1)
    : [];
  const [owned] = !requestedId
    ? await db
        .select()
        .from(newsAuthors)
        .where(eq(newsAuthors.userId, actor.userId))
        .limit(1)
    : [];
  const current = byId ?? owned;
  if (requestedId && !current) {
    return { ok: false, status: 404, message: 'Author profile not found.' };
  }
  if (current && current.userId !== actor.userId && !actor.isAdmin) {
    return {
      ok: false,
      status: 403,
      message: 'Administrator access is required to edit another author.'
    };
  }
  if (current) {
    const expectedVersion = Number(input.lockVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return {
        ok: false,
        status: 400,
        message: 'Read this author profile first and send its lockVersion.'
      };
    }
    if (current.lockVersion !== expectedVersion) {
      return {
        ok: false,
        status: 409,
        code: 'news.author_changed_elsewhere',
        message:
          'This author profile changed elsewhere. Read it again before saving.',
        details: {
          code: 'news.author_changed_elsewhere',
          currentLockVersion: current.lockVersion
        }
      };
    }
  }
  const portraitMediaId =
    requestedPortrait === undefined
      ? (current?.portraitMediaId ?? null)
      : requestedPortrait;
  const portrait = await validatePortrait(portraitMediaId);
  if (portraitMediaId && !portrait) {
    return {
      ok: false,
      status: 400,
      message: 'Choose an image from the media library.'
    };
  }
  if (portraitMediaId && !portraitAlt) {
    return {
      ok: false,
      status: 400,
      message:
        'Portrait alternative text is required when a portrait is selected.'
    };
  }

  const profileId = current?.id ?? randomUUID();
  const nextVersion = current ? current.lockVersion + 1 : 1;
  const now = new Date();
  const outcome = await db.transaction(
    async (tx): Promise<AuthorResult<NewsAuthorProfile>> => {
      if (current) {
        const saved = await tx
          .update(newsAuthors)
          .set({
            personReference,
            portraitMediaId,
            lockVersion: nextVersion,
            updatedAt: now
          })
          .where(
            and(
              eq(newsAuthors.id, current.id),
              eq(newsAuthors.lockVersion, current.lockVersion)
            )
          );
        if (affectedRowCount(saved) !== 1) {
          return {
            ok: false,
            status: 409,
            code: 'news.author_changed_elsewhere',
            message:
              'This author profile changed elsewhere. Read it again before saving.',
            details: { code: 'news.author_changed_elsewhere' }
          };
        }
      } else {
        await tx.insert(newsAuthors).values({
          id: profileId,
          userId: actor.userId,
          personReference,
          portraitMediaId,
          lockVersion: 1,
          createdAt: now,
          updatedAt: now
        });
      }

      const [localized] = await tx
        .select({
          id: newsAuthorLocalizations.id
        })
        .from(newsAuthorLocalizations)
        .where(
          and(
            eq(newsAuthorLocalizations.authorId, profileId),
            eq(newsAuthorLocalizations.locale, locale)
          )
        )
        .limit(1);
      if (localized) {
        await tx
          .update(newsAuthorLocalizations)
          .set({
            displayName,
            biographyHtml: biographyHtml || null,
            portraitAlt: portraitAlt || null,
            updatedAt: now
          })
          .where(eq(newsAuthorLocalizations.id, localized.id));
      } else {
        await tx.insert(newsAuthorLocalizations).values({
          id: randomUUID(),
          authorId: profileId,
          locale,
          displayName,
          biographyHtml: biographyHtml || null,
          portraitAlt: portraitAlt || null,
          createdAt: now,
          updatedAt: now
        });
      }
      await tx
        .delete(mediaUsages)
        .where(
          and(
            eq(mediaUsages.ownerType, 'news_author'),
            eq(mediaUsages.ownerId, profileId),
            eq(mediaUsages.field, 'portrait')
          )
        );
      if (portraitMediaId) {
        await tx.insert(mediaUsages).values({
          id: randomUUID(),
          mediaId: portraitMediaId,
          ownerType: 'news_author',
          ownerId: profileId,
          field: 'portrait'
        });
      }
      await tx.insert(auditEvents).values({
        id: randomUUID(),
        actorId: actor.userId,
        action: current ? 'news.author.update' : 'news.author.create',
        entityType: 'news_author',
        entityId: profileId,
        payload: {
          locale,
          hasPortrait: Boolean(portraitMediaId),
          linkedPerson: Boolean(personReference),
          surface: actor.surface,
          apiKeyId: actor.apiKeyId
        },
        ipAddress: actor.ipAddress
      });
      return {
        ok: true,
        status: current ? 200 : 201,
        data: {
          id: profileId,
          portraitMediaId: portraitMediaId ?? undefined,
          portrait: portraitMediaId ? `/media/${portraitMediaId}` : undefined,
          portraitWidth: portrait?.width ?? undefined,
          portraitHeight: portrait?.height ?? undefined,
          portraitCredit: portrait?.credit ?? undefined,
          personReference: personReference ?? undefined,
          lockVersion: nextVersion,
          localizations: [
            {
              locale,
              displayName,
              biographyHtml: biographyHtml || undefined,
              portraitAlt: portraitAlt || undefined
            }
          ],
          isOwnProfile: current?.userId === actor.userId || !current
        }
      };
    }
  );
  return outcome;
}

async function loadProfileAttribution(
  profileId: string,
  locale: string,
  fallbackName: string | undefined,
  personProvider?: NewsPersonProvider
): Promise<NewsAuthorAttribution | undefined> {
  if (!db) return fallbackName ? { displayName: fallbackName } : undefined;
  const database = db;
  return memoizeRequest(`news:author:${profileId}:${locale}`, async () => {
    const [profile] = await database
      .select()
      .from(newsAuthors)
      .where(eq(newsAuthors.id, profileId))
      .limit(1);
    if (!profile)
      return fallbackName ? { displayName: fallbackName } : undefined;

    const person =
      profile.personReference && personProvider
        ? await personProvider.resolve(profile.personReference, locale)
        : undefined;

    const configuration = await getSiteConfiguration();
    const localizations = await database
      .select()
      .from(newsAuthorLocalizations)
      .where(eq(newsAuthorLocalizations.authorId, profileId));
    const localized =
      localizations.find((item) => item.locale === locale) ??
      localizations.find(
        (item) => item.locale === configuration.primaryLocale
      ) ??
      localizations[0];
    const [asset, authUser] = await Promise.all([
      profile.portraitMediaId
        ? database
            .select()
            .from(mediaAssets)
            .where(eq(mediaAssets.id, profile.portraitMediaId))
            .limit(1)
            .then((rows) => rows[0])
        : Promise.resolve(undefined),
      profile.userId
        ? database
            .select({ name: user.name })
            .from(user)
            .where(eq(user.id, profile.userId))
            .limit(1)
            .then((rows) => rows[0])
        : Promise.resolve(undefined)
    ]);
    return projectNewsAuthorAttribution({
      profileId,
      fallbackName: fallbackName || authUser?.name,
      localized,
      person,
      portrait: profile.portraitMediaId
        ? {
            id: profile.portraitMediaId,
            width: asset?.width,
            height: asset?.height,
            credit: asset?.credit
          }
        : undefined
    });
  });
}

/**
 * Resolve author attribution for a result set with a bounded number of
 * database queries. Person-provider lookups remain provider-owned, but are
 * deduplicated per profile and locale.
 */
export async function resolveNewsAuthorAttributions(
  requests: readonly NewsAuthorAttributionRequest[],
  personProvider?: NewsPersonProvider
): Promise<Array<NewsAuthorAttribution | undefined>> {
  if (!requests.length) return [];
  if (!db) {
    return Promise.all(
      requests.map(({ source, locale }) =>
        resolveNewsAuthorAttribution(source, locale, personProvider)
      )
    );
  }

  const profileIds = [
    ...new Set(
      requests.flatMap(({ source }) => {
        const mode = normalizeAttributionMode(
          source.attributionMode,
          source.authorName ? 'byline' : 'none'
        );
        return mode === 'profile' && source.authorProfileId
          ? [source.authorProfileId]
          : [];
      })
    )
  ];
  if (!profileIds.length) {
    return requests.map(({ source }) => {
      const mode = normalizeAttributionMode(
        source.attributionMode,
        source.authorName ? 'byline' : 'none'
      );
      const fallbackName = text(source.authorName, 180) || undefined;
      return mode === 'byline' && fallbackName
        ? { displayName: fallbackName }
        : undefined;
    });
  }

  const database = db;
  const profiles = await database
    .select()
    .from(newsAuthors)
    .where(inArray(newsAuthors.id, profileIds));
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const portraitIds = [
    ...new Set(
      profiles.flatMap((profile) =>
        profile.portraitMediaId ? [profile.portraitMediaId] : []
      )
    )
  ];
  const userIds = [
    ...new Set(
      profiles.flatMap((profile) => (profile.userId ? [profile.userId] : []))
    )
  ];
  const [configuration, localizations, assets, authUsers] = await Promise.all([
    getSiteConfiguration(),
    database
      .select()
      .from(newsAuthorLocalizations)
      .where(inArray(newsAuthorLocalizations.authorId, profileIds)),
    portraitIds.length
      ? database
          .select()
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, portraitIds))
      : [],
    userIds.length
      ? database
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, userIds))
      : []
  ]);
  const localizationsByProfile = new Map<string, typeof localizations>();
  for (const localization of localizations) {
    const items = localizationsByProfile.get(localization.authorId) ?? [];
    items.push(localization);
    localizationsByProfile.set(localization.authorId, items);
  }
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const userById = new Map(
    authUsers.map((authUser) => [authUser.id, authUser])
  );

  const personRequests = new Map<
    string,
    Promise<Awaited<ReturnType<NewsPersonProvider['resolve']>>>
  >();
  if (personProvider) {
    for (const { source, locale } of requests) {
      const mode = normalizeAttributionMode(
        source.attributionMode,
        source.authorName ? 'byline' : 'none'
      );
      if (mode !== 'profile') continue;
      if (!source.authorProfileId) continue;
      const profile = profileById.get(source.authorProfileId);
      if (!profile?.personReference) continue;
      const key = `${profile.id}:${locale}`;
      if (!personRequests.has(key)) {
        personRequests.set(
          key,
          personProvider.resolve(profile.personReference, locale)
        );
      }
    }
  }
  const people = new Map<
    string,
    Awaited<ReturnType<NewsPersonProvider['resolve']>>
  >();
  await Promise.all(
    [...personRequests].map(async ([key, request]) => {
      people.set(key, await request);
    })
  );

  return requests.map(({ source, locale }) => {
    const mode = normalizeAttributionMode(
      source.attributionMode,
      source.authorName ? 'byline' : 'none'
    );
    const fallbackName = text(source.authorName, 180) || undefined;
    if (mode === 'none') return undefined;
    if (mode === 'byline') {
      return fallbackName ? { displayName: fallbackName } : undefined;
    }
    const profile = source.authorProfileId
      ? profileById.get(source.authorProfileId)
      : undefined;
    if (!profile) {
      return fallbackName ? { displayName: fallbackName } : undefined;
    }
    const profileLocalizations = localizationsByProfile.get(profile.id) ?? [];
    const localized =
      profileLocalizations.find((item) => item.locale === locale) ??
      profileLocalizations.find(
        (item) => item.locale === configuration.primaryLocale
      ) ??
      profileLocalizations[0];
    const asset = profile.portraitMediaId
      ? assetById.get(profile.portraitMediaId)
      : undefined;
    return projectNewsAuthorAttribution({
      profileId: profile.id,
      fallbackName:
        fallbackName ||
        (profile.userId
          ? (userById.get(profile.userId)?.name ?? undefined)
          : undefined),
      localized,
      person: people.get(`${profile.id}:${locale}`),
      portrait: profile.portraitMediaId
        ? {
            id: profile.portraitMediaId,
            width: asset?.width,
            height: asset?.height,
            credit: asset?.credit
          }
        : undefined
    });
  });
}

export async function resolveNewsAuthorAttribution(
  source: AttributionSource,
  locale: string,
  personProvider?: NewsPersonProvider
): Promise<NewsAuthorAttribution | undefined> {
  const mode = normalizeAttributionMode(
    source.attributionMode,
    source.authorName ? 'byline' : 'none'
  );
  const fallbackName = text(source.authorName, 180) || undefined;
  if (mode === 'none') return undefined;
  if (mode === 'byline') {
    return fallbackName ? { displayName: fallbackName } : undefined;
  }
  return source.authorProfileId
    ? loadProfileAttribution(
        source.authorProfileId,
        locale,
        fallbackName,
        personProvider
      )
    : fallbackName
      ? { displayName: fallbackName }
      : undefined;
}
