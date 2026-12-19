import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import {
  auditEvents,
  pageGroups,
  pages
} from '@carlinacms/sveltekit/server/db/schema/core';
import { contentEntries, newsAuthors } from './db-schema';
import { getSiteConfiguration } from '@carlinacms/sveltekit/server/locale';
import { getSettings } from '@carlinacms/sveltekit/server/content/repository';
import { newsArticlePath } from '../paths';
import { getNewsConfiguration } from './configuration';
import { normalizeAttributionMode } from './authors';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
type EditorAccess = { user: { id: string; name?: string | null } };

export type CreateArticleDraftResult =
  | {
      ok: true;
      status: 201;
      body: {
        success: true;
        id: string;
        pageGroupId: string;
        locale: string;
        slug: string;
        editUrl: string;
        message: string;
      };
    }
  | {
      ok: false;
      status: 400 | 409 | 503;
      code?: string;
      body: {
        success: false;
        message: string;
        code?: string;
        values?: Record<string, string>;
      };
    };

export async function createArticleDraft({
  input,
  access,
  ipAddress,
  surface
}: {
  input: Record<string, unknown>;
  access: EditorAccess;
  ipAddress: string;
  surface: 'admin' | 'frontend' | 'rest' | 'mcp';
}): Promise<CreateArticleDraftResult> {
  if (!db)
    return {
      ok: false,
      status: 503,
      body: {
        success: false,
        code: 'database_not_configured',
        message: 'The database is not configured.'
      }
    };

  const values = {
    h1: String(input.h1 ?? '')
      .normalize('NFC')
      .trim(),
    slug: String(input.slug ?? '')
      .trim()
      .toLowerCase(),
    introduction: String(input.introduction ?? '')
      .normalize('NFC')
      .trim(),
    authorName: String(input.authorName ?? '')
      .normalize('NFC')
      .trim(),
    authorProfileId: String(input.authorProfileId ?? '').trim()
  };
  if (!values.h1 || !values.introduction)
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message: 'The heading and introduction are required.',
        values
      }
    };
  if (
    values.h1.length > 255 ||
    values.introduction.length > 1000 ||
    values.authorName.length > 180
  )
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message: 'One or more article fields are too long.',
        values
      }
    };
  if (!slugPattern.test(values.slug))
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message:
          'Use lowercase letters, numbers and single hyphens for the address.',
        values
      }
    };
  const attributionMode = normalizeAttributionMode(
    input.attributionMode,
    values.authorProfileId ? 'profile' : values.authorName ? 'byline' : 'none'
  );
  if (attributionMode === 'byline' && !values.authorName) {
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message: 'Enter an author byline or choose another attribution mode.',
        values
      }
    };
  }
  if (attributionMode === 'profile' && !values.authorProfileId) {
    return {
      ok: false,
      status: 400,
      body: {
        success: false,
        message: 'Choose an author profile for profile attribution.',
        values
      }
    };
  }

  const [configuration, newsConfiguration] = await Promise.all([
    getSiteConfiguration(),
    getNewsConfiguration()
  ]);
  if (!newsConfiguration.enabled)
    return {
      ok: false,
      status: 409,
      code: 'news.disabled',
      body: {
        success: false,
        message: 'Enable the news module before creating an article.',
        code: 'news.disabled',
        values
      }
    };
  const primaryLocale = configuration.primaryLocale;
  const [existing] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.locale, primaryLocale), eq(pages.slug, values.slug)))
    .limit(1);
  if (existing)
    return {
      ok: false,
      status: 409,
      code: 'news.slug_taken',
      body: {
        success: false,
        message: 'That address is already in use.',
        code: 'news.slug_taken',
        values
      }
    };
  if (values.authorProfileId) {
    const [profile] = await db
      .select({ id: newsAuthors.id })
      .from(newsAuthors)
      .where(eq(newsAuthors.id, values.authorProfileId))
      .limit(1);
    if (!profile)
      return {
        ok: false,
        status: 400,
        body: {
          success: false,
          message: 'Choose an existing author profile.',
          values
        }
      };
  }

  const localizedSettings = await getSettings(primaryLocale);
  const defaultHeroVariant =
    localizedSettings.defaultHeroVariant === 'overlay' ? 'overlay' : 'split';
  const siteName = localizedSettings.siteName || 'Site';
  const groupId = randomUUID();
  const pageId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(pageGroups).values({
      id: groupId,
      defaultLocale: primaryLocale,
      sourcePageId: pageId,
      createdBy: access.user.id
    });
    await tx.insert(contentEntries).values({
      pageGroupId: groupId,
      contentType: 'article',
      authorId: access.user.id,
      attributionMode,
      authorName: values.authorName || access.user.name || null,
      authorProfileId: values.authorProfileId || null,
      featured:
        input.featured === true ||
        input.featured === 'true' ||
        input.featured === 'on'
    });
    await tx.insert(pages).values({
      id: pageId,
      seedKey: `article:${groupId}`,
      pageGroupId: groupId,
      locale: primaryLocale,
      slug: values.slug,
      kind: 'article',
      status: 'draft',
      translationStatus: 'current',
      h1: values.h1,
      introduction: values.introduction,
      bodyHtml: '',
      heroVariant: defaultHeroVariant,
      seoTitle: `${values.h1} | ${siteName}`,
      metaDescription: values.introduction,
      socialImageAlt: `${values.h1} - ${siteName}`,
      excludeFromSearch: false,
      lockVersion: 1,
      needsReview: false,
      seedOwned: false,
      editedSinceSeed: true
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(),
      actorId: access.user.id,
      action: 'article.create',
      entityType: 'article',
      entityId: pageId,
      payload: {
        locale: primaryLocale,
        pageGroupId: groupId,
        attributionMode,
        surface
      },
      ipAddress
    });
  });

  return {
    ok: true,
    status: 201,
    body: {
      success: true,
      id: pageId,
      pageGroupId: groupId,
      locale: primaryLocale,
      slug: values.slug,
      editUrl: `${newsArticlePath(primaryLocale, values.slug, newsConfiguration.slug)}?edit=1`,
      message: 'Article draft created.'
    }
  };
}
