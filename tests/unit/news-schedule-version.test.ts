import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

const dbState = vi.hoisted(() => ({
  rows: new Map<unknown, Row[]>(),
  updateResult: { affectedRows: 1 } as unknown,
  // Writes to these tables change their rows, so a later read sees them.
  stateful: new Set<unknown>()
}));

/** Apply a write's values; an SQL expression stands for `column + 1`. */
const applyWrite = vi.hoisted(() => (table: unknown, values: Row) => {
  if (!dbState.stateful.has(table)) return;
  for (const row of dbState.rows.get(table) ?? [])
    for (const [key, value] of Object.entries(values))
      row[key] =
        value && typeof value === 'object' && 'queryChunks' in value
          ? Number(row[key]) + 1
          : value;
});

vi.mock('@carlinacms/sveltekit/server/db', () => {
  const chainFor = (rows: unknown[]) => {
    const promise = Promise.resolve(rows);
    const chain: Record<string, unknown> = {
      where: () => chain,
      limit: () => chain,
      orderBy: () => chain,
      for: () => chain,
      then: (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown
      ) => promise.then(resolve, reject)
    };
    return chain;
  };
  const select = () => ({
    from: (table: unknown) => chainFor(dbState.rows.get(table) ?? [])
  });
  const tx = {
    select,
    insert: (table: unknown) => ({
      values: () => {
        const promise = Promise.resolve();
        const chain: Record<string, unknown> = {
          onDuplicateKeyUpdate: ({ set }: { set: Row }) => {
            applyWrite(table, set);
            return promise;
          },
          then: (
            resolve: (value: unknown) => unknown,
            reject: (reason: unknown) => unknown
          ) => promise.then(resolve, reject)
        };
        return chain;
      }
    }),
    update: (table: unknown) => ({
      set: (values: Row) => ({
        where: () => {
          if ((dbState.updateResult as { affectedRows?: number }).affectedRows)
            applyWrite(table, values);
          return Promise.resolve(dbState.updateResult);
        }
      })
    })
  };
  return {
    db: {
      select,
      transaction: async (
        work: (transaction: typeof tx) => Promise<unknown>,
        _options?: unknown
      ) => work(tx)
    }
  };
});

vi.mock('@carlinacms/sveltekit/server/db/json', () => ({
  fromJsonColumn: (value: unknown) => value
}));
vi.mock('@carlinacms/sveltekit/server/content/validation', () => ({
  validateForPublish: vi.fn(async () => ({ errors: [], warnings: [] }))
}));
vi.mock('@carlinacms/sveltekit/server/content/repository', () => ({
  mapDbPage: (row: unknown) => row,
  getSettings: vi.fn(async () => ({
    siteName: 'Example',
    defaultHeroVariant: 'split'
  }))
}));
vi.mock('@carlinacms/sveltekit/server/content/translation-metadata', () => ({
  evaluateTranslationReview: vi.fn()
}));
vi.mock('@carlinacms/core/application-context', () => ({
  getConfiguredCmsRegistry: () => ({
    getEditableSurfacesFor: () => []
  })
}));
vi.mock('@carlinacms/sveltekit/server/locale', () => ({
  getSiteConfiguration: vi.fn(async () => ({ primaryLocale: 'en' })),
  getSiteLocale: vi.fn(async (locale: string) => ({ code: locale })),
  normalizeTranslationReviewPolicy: (value: unknown) => value ?? 'open'
}));

import {
  pages,
  pagePublicationSchedules
} from '@carlinacms/sveltekit/server/db/schema/core';
import { siteConfiguration } from '@carlinacms/sveltekit/server/db/schema/configuration';
import {
  contentEntries,
  newsAuthors
} from '@carlinacms/module-news/server/db-schema';
import {
  cancelArticleSchedule,
  listArticles,
  scheduleArticle
} from '@carlinacms/module-news/server/article-service';
import { updateNewsConfiguration } from '@carlinacms/module-news/server/configuration';
import { saveNewsAuthorProfile } from '@carlinacms/module-news/server/authors';

const publisher = {
  userId: 'user-1',
  isAdmin: false,
  canPublish: true,
  ipAddress: '127.0.0.1',
  surface: 'rest' as const
};
const admin = {
  userId: 'admin-1',
  isAdmin: true,
  ipAddress: '127.0.0.1',
  surface: 'rest' as const
};
const future = () => new Date(Date.now() + 10 * 60_000).toISOString();

function articlePage(overrides: Row = {}): Row {
  return {
    id: 'page-1',
    pageGroupId: 'group-1',
    locale: 'en',
    slug: 'hello',
    kind: 'article',
    status: 'draft',
    sourcePageId: null,
    h1: 'Hello',
    introduction: 'Introduction',
    bodyHtml: '<p>Body</p>',
    heroVariant: 'split',
    heroAlt: '',
    heroDecorative: false,
    heroFocalX: 50,
    heroFocalY: 50,
    seoTitle: 'Hello',
    metaDescription: 'Introduction',
    socialTitle: '',
    socialDescription: '',
    socialMediaId: null,
    socialImageAlt: '',
    excludeFromSearch: false,
    lockVersion: 4,
    translationBlockState: null,
    translationFieldState: null,
    publishedAt: null,
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides
  };
}

function entryRow(overrides: Row = {}): Row {
  return {
    pageGroupId: 'group-1',
    contentType: 'article',
    archivedAt: null,
    ...overrides
  };
}

beforeEach(() => {
  dbState.rows.clear();
  dbState.stateful.clear();
  dbState.updateResult = { affectedRows: 1 };
});

describe('News article schedule versions', () => {
  it('reports scheduleVersion for pending and finished schedules in the article list', async () => {
    dbState.rows.set(pages, [
      articlePage(),
      articlePage({ id: 'page-2', pageGroupId: 'group-2', slug: 'other' })
    ]);
    dbState.rows.set(contentEntries, [
      entryRow(),
      entryRow({ pageGroupId: 'group-2' })
    ]);
    dbState.rows.set(pagePublicationSchedules, [
      {
        id: 'schedule-1',
        pageId: 'page-1',
        version: 5,
        completedAt: null,
        cancelledAt: new Date('2026-01-02T10:00:00.000Z')
      }
    ]);

    const result = await listArticles();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const first = result.data.find(
      (item) => (item.page as Row).id === 'page-1'
    ) as { page: Row; schedule: unknown; scheduleVersion: number };
    expect(first.page.scheduleVersion).toBe(5);
    expect(first.scheduleVersion).toBe(5);
    expect(first.schedule).toBeNull();

    const second = result.data.find(
      (item) => (item.page as Row).id === 'page-2'
    ) as { page: Row; schedule: unknown; scheduleVersion: number };
    expect(second.page.scheduleVersion).toBe(0);
    expect(second.scheduleVersion).toBe(0);
    expect(second.schedule).toBeNull();
  });

  it('refuses a stale scheduleVersion when scheduling an article', async () => {
    dbState.rows.set(pages, [articlePage()]);
    dbState.rows.set(pagePublicationSchedules, [
      { pageId: 'page-1', version: 4 }
    ]);

    const result = await scheduleArticle(
      'page-1',
      { lockVersion: 4, scheduleVersion: 3, publishAt: future() },
      publisher
    );

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.schedule_changed_elsewhere',
      message:
        'The scheduled publication changed elsewhere. Read the article again before scheduling or cancelling.',
      details: {
        code: 'page.schedule_changed_elsewhere',
        currentScheduleVersion: 4
      }
    });
  });

  it('refuses a stale scheduleVersion when cancelling an article schedule', async () => {
    dbState.rows.set(pages, [articlePage()]);
    dbState.rows.set(pagePublicationSchedules, [
      { pageId: 'page-1', version: 4 }
    ]);

    const result = await cancelArticleSchedule(
      'page-1',
      { lockVersion: 4, scheduleVersion: 3 },
      publisher
    );

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: 'page.schedule_changed_elsewhere',
      message:
        'The scheduled publication changed elsewhere. Read the article again before scheduling or cancelling.',
      details: {
        code: 'page.schedule_changed_elsewhere',
        currentScheduleVersion: 4
      }
    });
  });

  it('stores and returns the next scheduleVersion after scheduling and cancellation', async () => {
    dbState.rows.set(pages, [articlePage()]);
    dbState.rows.set(contentEntries, [entryRow()]);
    const schedule: Row = {
      pageId: 'page-1',
      version: 3,
      completedAt: null,
      cancelledAt: null
    };
    dbState.rows.set(pagePublicationSchedules, [schedule]);
    dbState.stateful.add(pagePublicationSchedules);

    const scheduled = await scheduleArticle(
      'page-1',
      { lockVersion: 4, scheduleVersion: 3, publishAt: future() },
      publisher
    );
    expect(scheduled).toMatchObject({
      ok: true,
      status: 200,
      data: { pageId: 'page-1', scheduleVersion: 4 }
    });
    expect(schedule.version).toBe(4);

    await expect(
      cancelArticleSchedule(
        'page-1',
        { lockVersion: 4, scheduleVersion: 3 },
        publisher
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 409,
      code: 'page.schedule_changed_elsewhere'
    });

    const cancelled = await cancelArticleSchedule(
      'page-1',
      { lockVersion: 4, scheduleVersion: 4 },
      publisher
    );
    expect(cancelled).toMatchObject({
      ok: true,
      status: 200,
      data: {
        pageId: 'page-1',
        scheduleVersion: 5,
        cancelledAt: expect.any(Date)
      }
    });
    expect(schedule.version).toBe(5);
  });

  it('refuses to cancel when nothing is pending, as for pages', async () => {
    dbState.rows.set(pages, [articlePage()]);
    dbState.rows.set(pagePublicationSchedules, [
      {
        pageId: 'page-1',
        version: 5,
        completedAt: new Date(),
        cancelledAt: null
      }
    ]);
    dbState.updateResult = { affectedRows: 0 };
    expect(
      await cancelArticleSchedule(
        'page-1',
        { lockVersion: 4, scheduleVersion: 5 },
        publisher
      )
    ).toMatchObject({ ok: false, status: 409, code: 'page.not_scheduled' });
  });

  it('codes a stale article lock conflict as transient', async () => {
    dbState.rows.set(pages, [articlePage()]);

    const result = await scheduleArticle(
      'page-1',
      { lockVersion: 3, scheduleVersion: 0, publishAt: future() },
      publisher
    );

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.article_changed_elsewhere',
      message:
        'This article changed elsewhere. Read it again before scheduling.',
      details: {
        code: 'news.article_changed_elsewhere',
        currentLockVersion: 4
      }
    });
  });

  it('codes a refusal as non-transient', async () => {
    dbState.rows.set(pages, [articlePage()]);
    dbState.rows.set(contentEntries, [
      entryRow({ archivedAt: new Date('2026-01-02T10:00:00.000Z') })
    ]);
    dbState.rows.set(pagePublicationSchedules, [
      { pageId: 'page-1', version: 3 }
    ]);

    const result = await scheduleArticle(
      'page-1',
      { lockVersion: 4, scheduleVersion: 3, publishAt: future() },
      publisher
    );

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.article_archived',
      message: 'Restore this article before scheduling it.',
      details: { code: 'news.article_archived' }
    });
  });

  it('codes configuration and author conflicts', async () => {
    dbState.rows.set(siteConfiguration, [
      {
        id: 'site',
        lockVersion: 2,
        legacyModuleEnabled: true,
        legacyModuleSlug: 'news',
        translationReviewPolicy: 'open',
        primaryLocale: 'en'
      }
    ]);

    const staleConfiguration = await updateNewsConfiguration(
      { lockVersion: 1, newsEnabled: true, newsSlug: 'news' },
      admin
    );
    expect(staleConfiguration).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.configuration_changed_elsewhere',
      details: { code: 'news.configuration_changed_elsewhere' }
    });

    dbState.rows.set(pages, [
      { id: 'page-other', slug: 'taken', kind: 'standard' }
    ]);
    const takenSlug = await updateNewsConfiguration(
      { lockVersion: 2, newsEnabled: true, newsSlug: 'taken' },
      admin
    );
    expect(takenSlug).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.slug_taken',
      details: { code: 'news.slug_taken' }
    });

    dbState.rows.set(newsAuthors, [
      { id: 'author-1', userId: 'user-1', lockVersion: 2 }
    ]);
    const staleAuthor = await saveNewsAuthorProfile(
      {
        profileId: 'author-1',
        lockVersion: 1,
        locale: 'en',
        displayName: 'Ada Editor'
      },
      publisher
    );
    expect(staleAuthor).toMatchObject({
      ok: false,
      status: 409,
      code: 'news.author_changed_elsewhere',
      details: {
        code: 'news.author_changed_elsewhere',
        currentLockVersion: 2
      }
    });
  });
});
