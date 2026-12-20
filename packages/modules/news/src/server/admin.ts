import { fail, redirect } from '@sveltejs/kit';
import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  requireEditor,
  requirePublisher
} from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { getNewsConfiguration } from './configuration';
import { listArticles } from './article-service';
import type { NewsPersonProvider } from '../types';
import { listNewsAuthorProfiles } from './authors';

export async function loadNewsAdminData(
  options: {
    currentUserId?: string;
    personProvider?: NewsPersonProvider;
  } = {}
) {
  const [listed, authors, locales, configuration, news] = await Promise.all([
    listArticles(),
    listNewsAuthorProfiles(undefined, options.currentUserId),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration(),
    getNewsConfiguration()
  ]);
  const people = options.personProvider?.list
    ? await options.personProvider.list(configuration.primaryLocale)
    : [];
  if (!listed.ok) {
    return {
      groups: [],
      locales,
      primaryLocale: configuration.primaryLocale,
      newsSlug: news.slug,
      translationReviewPolicy: configuration.translationReviewPolicy,
      schedules: [],
      authors: authors.ok ? authors.data : [],
      ownAuthor: authors.ok
        ? authors.data.find((profile) => profile.isOwnProfile)
        : undefined,
      people
    };
  }

  const schedules = new Map<string, Record<string, unknown>>();
  const groups = [
    ...listed.data
      .reduce((map, item: any) => {
        const page = {
          ...item.page,
          scheduleVersion:
            item.scheduleVersion ?? item.page?.scheduleVersion ?? 0
        };
        const group = map.get(page.pageGroupId) ?? {
          id: page.pageGroupId,
          pages: {} as Record<string, typeof page>,
          entry: item.metadata
        };
        group.pages[page.locale] = page;
        if (item.schedule) schedules.set(item.schedule.id, item.schedule);
        map.set(page.pageGroupId, group);
        return map;
      }, new Map<string, any>())
      .values()
  ];
  groups.sort(
    (left: any, right: any) =>
      (right.entry?.firstPublishedAt?.getTime?.() ??
        right.entry?.updatedAt?.getTime?.() ??
        0) -
      (left.entry?.firstPublishedAt?.getTime?.() ??
        left.entry?.updatedAt?.getTime?.() ??
        0)
  );
  return {
    groups,
    locales,
    primaryLocale: configuration.primaryLocale,
    newsSlug: news.slug,
    translationReviewPolicy: configuration.translationReviewPolicy,
    schedules: [...schedules.values()],
    authors: authors.ok ? authors.data : [],
    ownAuthor: authors.ok
      ? authors.data.find((profile) => profile.isOwnProfile)
      : undefined,
    people
  };
}

const resultFailure = (result: {
  status: number;
  message: string;
  code?: string;
  details?: Record<string, unknown>;
}) => {
  const code =
    result.code ??
    (result.details && typeof result.details.code === 'string'
      ? result.details.code
      : undefined);
  return fail(result.status, {
    success: false,
    ...(code ? { code } : {}),
    message: result.message,
    details: result.details
  });
};

export function createNewsAdminActions(registry: ServerOperationRegistry) {
  return {
    saveAuthor: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const input = {
        profileId: String(data.get('profileId') ?? '') || undefined,
        lockVersion: data.get('lockVersion')
          ? Number(data.get('lockVersion'))
          : undefined,
        locale: String(data.get('locale') ?? ''),
        displayName: String(data.get('displayName') ?? ''),
        biographyHtml: String(data.get('biographyHtml') ?? ''),
        portraitMediaId: String(data.get('portraitMediaId') ?? '') || null,
        portraitAlt: String(data.get('portraitAlt') ?? ''),
        personReference: String(data.get('personReference') ?? '') || null
      };
      const result: any = await registry.invoke(
        'news.author.save',
        { input },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return { success: true, message: 'Author profile saved.' };
    },

    create: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const input = Object.fromEntries(data) as Record<string, unknown>;
      if (data.has('featured')) input.featured = true;
      const result: any = await registry.invoke(
        'news.article.create',
        { input },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      redirect(
        303,
        `/admin/edit/${String(result.data.locale)}/${String(result.data.slug)}`
      );
    },

    createTranslation: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const sourcePageId = String(data.get('sourcePageId') ?? '');
      const targetLocale = String(data.get('targetLocale') ?? '');
      const targetSlug = String(data.get('targetSlug') ?? '')
        .trim()
        .toLowerCase();
      const result: any = await registry.invoke(
        'page.translate',
        {
          pageId: sourcePageId,
          input: { locale: targetLocale, slug: targetSlug }
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      redirect(
        303,
        `/admin/edit/${targetLocale}/${targetSlug}?translation=1&target=${targetLocale}`
      );
    },

    metadata: async ({ request, locals, getClientAddress }: any) => {
      const access = requireEditor(locals);
      const data = await request.formData();
      const pageGroupId = String(data.get('pageGroupId') ?? '');
      const input = {
        lockVersion: Number(data.get('lockVersion')),
        attributionMode: String(data.get('attributionMode') ?? 'none'),
        authorName: String(data.get('authorName') ?? ''),
        authorProfileId: String(data.get('authorProfileId') ?? '') || null,
        featured: data.has('featured')
      };
      const result: any = await registry.invoke(
        'news.article.update-metadata',
        { pageGroupId, input, lockVersion: input.lockVersion },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return { success: true, message: 'Article metadata saved.' };
    },

    archive: async ({ request, locals, getClientAddress }: any) => {
      const access = requirePublisher(locals);
      if (!access.canPublish) {
        return fail(403, {
          success: false,
          message: 'Publisher access is required.'
        });
      }
      const data = await request.formData();
      const pageGroupId = String(data.get('pageGroupId') ?? '');
      const archived = data.get('archived') === 'true';
      const input = { archived, lockVersion: Number(data.get('lockVersion')) };
      const result: any = await registry.invoke(
        'news.article.archive',
        { pageGroupId, input, lockVersion: input.lockVersion },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: archived ? 'Article archived.' : 'Article restored.'
      };
    },

    unpublish: async ({ request, locals, getClientAddress }: any) => {
      const access = requirePublisher(locals);
      if (!access.canPublish) {
        return fail(403, {
          success: false,
          message: 'Publisher access is required.'
        });
      }
      const data = await request.formData();
      const result: any = await registry.invoke(
        'news.article.unpublish',
        {
          pageId: String(data.get('pageId') ?? ''),
          lockVersion: Number(data.get('lockVersion'))
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: 'Article unpublished and returned to draft.'
      };
    },

    schedule: async ({ request, locals, getClientAddress }: any) => {
      const access = requirePublisher(locals);
      if (!access.canPublish) {
        return fail(403, {
          success: false,
          message: 'Publisher access is required.'
        });
      }
      const data = await request.formData();
      const publishAt = String(
        data.get('publishAtIso') || data.get('publishAt') || ''
      );
      const input = {
        lockVersion: Number(data.get('lockVersion')),
        scheduleVersion: Number(data.get('scheduleVersion')),
        publishAt,
        reviewDecision:
          data.get('reviewDecision') === 'publish_anyway'
            ? 'publish_anyway'
            : undefined
      };
      const result: any = await registry.invoke(
        'news.article.schedule',
        {
          pageId: String(data.get('pageId') ?? ''),
          input,
          lockVersion: input.lockVersion
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return {
        success: true,
        message: `Article scheduled for ${new Date(publishAt).toLocaleString()}.`
      };
    },

    cancelSchedule: async ({ request, locals, getClientAddress }: any) => {
      const access = requirePublisher(locals);
      if (!access.canPublish) {
        return fail(403, {
          success: false,
          message: 'Publisher access is required.'
        });
      }
      const data = await request.formData();
      const result: any = await registry.invoke(
        'news.article.cancel-schedule',
        {
          pageId: String(data.get('pageId') ?? ''),
          lockVersion: Number(data.get('lockVersion')),
          scheduleVersion: Number(data.get('scheduleVersion'))
        },
        operationContextFromEditor(access, getClientAddress())
      );
      if (!result.ok) return resultFailure(result);
      return { success: true, message: 'Scheduled publication cancelled.' };
    }
  };
}
