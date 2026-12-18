import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type { SiteActor } from '@carlinacms/sveltekit/server/actor';
import { updateDocumentationConfiguration } from './configuration';
import {
  createDocumentationPage,
  listDocumentation,
  readDocumentationPage,
  searchDocumentation,
  updateDocumentationMetadata
} from './service';

function documentationActor(context: OperationContext): SiteActor {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? 'admin' : surface
  };
}

export interface DocumentationOperationContract {
  'documentation.page.list': {
    input: { locale?: string };
    result: Awaited<ReturnType<typeof listDocumentation>>;
  };
  'documentation.page.read': {
    input: { pageGroupId: string; locale?: string };
    result: Awaited<ReturnType<typeof readDocumentationPage>>;
  };
  'documentation.search': {
    input: { locale: string; query: string; limit?: number };
    result: Awaited<ReturnType<typeof searchDocumentation>>;
  };
  'documentation.page.create': {
    input: { input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof createDocumentationPage>>;
  };
  'documentation.page.update-metadata': {
    input: {
      pageGroupId: string;
      input: Record<string, unknown>;
      lockVersion: unknown;
    };
    result: Awaited<ReturnType<typeof updateDocumentationMetadata>>;
  };
  'documentation.configuration.update': {
    input: {
      input: Record<string, unknown>;
      lockVersion: unknown;
    };
    result: Awaited<ReturnType<typeof updateDocumentationConfiguration>>;
  };
}

export const documentationOperationRegistrations = [
  {
    id: 'documentation.page.list',
    handler: ({ locale }: { locale?: string }) =>
      listDocumentation({ locale, includeDrafts: true })
  },
  {
    id: 'documentation.page.read',
    handler: ({
      pageGroupId,
      locale
    }: {
      pageGroupId: string;
      locale?: string;
    }) =>
      readDocumentationPage({
        pageGroupId,
        locale,
        includeDrafts: true
      })
  },
  {
    id: 'documentation.search',
    handler: ({
      locale,
      query,
      limit
    }: {
      locale: string;
      query: string;
      limit?: number;
    }) => searchDocumentation({ locale, query, limit })
  },
  {
    id: 'documentation.page.create',
    handler: (
      { input }: { input: Record<string, unknown> },
      context: OperationContext
    ) => createDocumentationPage(input, documentationActor(context))
  },
  {
    id: 'documentation.page.update-metadata',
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
    ) =>
      updateDocumentationMetadata(
        pageGroupId,
        input,
        documentationActor(context)
      )
  },
  {
    id: 'documentation.configuration.update',
    handler: (
      { input }: { input: Record<string, unknown> },
      context: OperationContext
    ) => updateDocumentationConfiguration(input, documentationActor(context))
  }
] as const satisfies readonly OperationRegistration[];
