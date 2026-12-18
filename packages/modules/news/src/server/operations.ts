import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import {
  addArticle,
  archiveArticle,
  cancelArticleSchedule,
  listArticles,
  scheduleArticle,
  unpublishArticle,
  updateArticleMetadata
} from './article-service';
import { updateNewsConfiguration } from './configuration';
import { listNewsAuthorProfiles, saveNewsAuthorProfile } from './authors';

type ArticleActor = Parameters<typeof addArticle>[1];

function articleActor(context: OperationContext): ArticleActor {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    canPublish: actor.canPublish ?? actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? 'admin' : surface
  };
}

export interface NewsOperationContract {
  'news.article.list': {
    input: Record<string, never>;
    result: Awaited<ReturnType<typeof listArticles>>;
  };
  'news.author.list': {
    input: { locale?: string };
    result: Awaited<ReturnType<typeof listNewsAuthorProfiles>>;
  };
  'news.author.save': {
    input: { input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof saveNewsAuthorProfile>>;
  };
  'news.article.create': {
    input: { input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof addArticle>>;
  };
  'news.article.update-metadata': {
    input: {
      pageGroupId: string;
      input: Record<string, unknown>;
      lockVersion: unknown;
    };
    result: Awaited<ReturnType<typeof updateArticleMetadata>>;
  };
  'news.article.archive': {
    input: {
      pageGroupId: string;
      input: Record<string, unknown>;
      lockVersion: unknown;
    };
    result: Awaited<ReturnType<typeof archiveArticle>>;
  };
  'news.article.unpublish': {
    input: { pageId: string; lockVersion: number };
    result: Awaited<ReturnType<typeof unpublishArticle>>;
  };
  'news.article.schedule': {
    input: {
      pageId: string;
      input: Record<string, unknown>;
      lockVersion: unknown;
    };
    result: Awaited<ReturnType<typeof scheduleArticle>>;
  };
  'news.article.cancel-schedule': {
    input: {
      pageId: string;
      lockVersion: unknown;
      scheduleVersion: unknown;
    };
    result: Awaited<ReturnType<typeof cancelArticleSchedule>>;
  };
  'news.configuration.update': {
    input: { input: Record<string, unknown>; lockVersion: unknown };
    result: Awaited<ReturnType<typeof updateNewsConfiguration>>;
  };
}

export const newsOperationRegistrations = [
  {
    id: 'news.article.list',
    handler: () => listArticles()
  },
  {
    id: 'news.author.list',
    handler: ({ locale }: { locale?: string }, context: OperationContext) =>
      listNewsAuthorProfiles(locale, operationActor(context).userId)
  },
  {
    id: 'news.author.save',
    handler: (
      { input }: { input: Record<string, unknown> },
      context: OperationContext
    ) => saveNewsAuthorProfile(input, articleActor(context))
  },
  {
    id: 'news.article.create',
    handler: (
      { input }: { input: Record<string, unknown> },
      context: OperationContext
    ) => addArticle(input, articleActor(context))
  },
  {
    id: 'news.article.update-metadata',
    handler: (
      {
        pageGroupId,
        input
      }: {
        pageGroupId: string;
        input: Record<string, unknown>;
        lockVersion: unknown;
      },
      context: OperationContext
    ) => updateArticleMetadata(pageGroupId, input, articleActor(context))
  },
  {
    id: 'news.article.archive',
    handler: (
      {
        pageGroupId,
        input
      }: {
        pageGroupId: string;
        input: Record<string, unknown>;
        lockVersion: unknown;
      },
      context: OperationContext
    ) => archiveArticle(pageGroupId, input, articleActor(context))
  },
  {
    id: 'news.article.unpublish',
    handler: (
      { pageId, lockVersion }: { pageId: string; lockVersion: number },
      context: OperationContext
    ) => unpublishArticle(pageId, lockVersion, articleActor(context))
  },
  {
    id: 'news.article.schedule',
    handler: (
      {
        pageId,
        input
      }: {
        pageId: string;
        input: Record<string, unknown>;
        lockVersion: unknown;
      },
      context: OperationContext
    ) => scheduleArticle(pageId, input, articleActor(context))
  },
  {
    id: 'news.article.cancel-schedule',
    handler: (
      {
        pageId,
        lockVersion,
        scheduleVersion
      }: {
        pageId: string;
        lockVersion: unknown;
        scheduleVersion: unknown;
      },
      context: OperationContext
    ) =>
      cancelArticleSchedule(
        pageId,
        { lockVersion, scheduleVersion },
        articleActor(context)
      )
  },
  {
    id: 'news.configuration.update',
    handler: (
      { input }: { input: Record<string, unknown>; lockVersion: unknown },
      context: OperationContext
    ) => updateNewsConfiguration(input, articleActor(context))
  }
] as const satisfies readonly OperationRegistration[];
