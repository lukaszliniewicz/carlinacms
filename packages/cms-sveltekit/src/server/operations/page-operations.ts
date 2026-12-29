import { createCollectionOperationRegistrations } from '../collections/operations';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  getApiPage,
  listApiPages,
  previewApiPageSeo,
  validateApiPageMutation,
  type PageListInput,
  type PageSeoContextLoader
} from '@carlinacms/sveltekit/server/api/agent-operations';
import {
  createPageTranslation,
  createSourcePage,
  mutateApiPage,
  translationStatus,
  type ApiActor
} from '@carlinacms/sveltekit/server/api/operations';
import {
  deletePageDraft,
  unpublishPage
} from '@carlinacms/sveltekit/server/content/page-lifecycle-service';
import {
  savePagePairMutation,
  type PagePairIntent
} from '@carlinacms/sveltekit/server/content/page-pair-writer';
import {
  cancelPageSchedule,
  schedulePage
} from '@carlinacms/sveltekit/server/content/page-schedule-service';
import { changePageSlug } from '@carlinacms/sveltekit/server/content/page-slug-service';
import {
  getPageRevision,
  listPageRevisions,
  restorePageRevision,
  revertPageToPublished
} from '@carlinacms/sveltekit/server/content/revision-service';
import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from './context';
import type { ContentTypeLifecycle } from '@carlinacms/sveltekit/server/content/content-type-lifecycle';
import {
  createServerOperationRegistry,
  type OperationRegistration,
  type ServerOperationRegistry
} from './registry';
import {
  createEditableSurfaceOperationRegistrations,
  editableSurfaceTranslationStatus,
  listEditableSurfaces,
  readEditableSurface,
  updateEditableSurfaceMutation,
  validateEditableSurfaceMutation,
  type EditableSurfaceListInput,
  type EditableSurfaceMutationInput,
  type EditableSurfacePageInput
} from './editable-surface-operations';
import { createSiteOperationRegistrations } from './site-operations';
import { createCredentialOperationRegistrations } from './credential-operations';
import { createMediaOperationRegistrations } from './media-operations';

type PageIdInput = { pageId: string };
type PageSeoPreviewInput = PageIdInput & {
  source?: 'draft' | 'published';
};
type PageMutationInput = PageIdInput & {
  input: Record<string, unknown>;
  lockVersion?: unknown;
};
type PageLockInput = PageIdInput & { lockVersion: number };
type PageSlugInput = PageLockInput & { slug: string };
type PageScheduleInput = PageLockInput & {
  publishAt: string;
  scheduleVersion: number;
  reviewDecision?: 'publish_anyway';
};
type PageCancelScheduleInput = PageLockInput & { scheduleVersion: number };
type PageRevisionInput = PageIdInput & { revisionId: string };
type PageRevisionRestoreInput = PageRevisionInput & { lockVersion: number };
type PagePairBaseInput = {
  pageGroupId: string;
  sourcePageId: string;
  targetPageId: string;
  sourceInput: Record<string, unknown>;
  targetInput: Record<string, unknown>;
  reviewDecision?: 'publish_anyway';
  acknowledgeRemovedMarkup?: boolean;
  lockVersion: {
    source: unknown;
    target: unknown;
  };
};
type PagePairSaveInput = PagePairBaseInput & { intent: 'save' };
type PagePairPublishInput = PagePairBaseInput & {
  intent: Exclude<PagePairIntent, 'save'>;
};

/**
 * Build an operation input from the two page drafts a pair save or publish
 * carries. Shared by the staff pair endpoint and the REST and MCP pair
 * adapters so each draft's `id` and `lockVersion` are read the same way.
 */
export function pagePairOperationInput<TIntent extends PagePairIntent>(args: {
  readonly pageGroupId: string;
  readonly source: Record<string, unknown>;
  readonly target: Record<string, unknown>;
  readonly intent: TIntent;
  readonly reviewDecision?: 'publish_anyway';
  readonly acknowledgeRemovedMarkup?: boolean;
}): PagePairBaseInput & { intent: TIntent } {
  return {
    pageGroupId: args.pageGroupId,
    sourcePageId: String(args.source.id ?? ''),
    targetPageId: String(args.target.id ?? ''),
    sourceInput: args.source,
    targetInput: args.target,
    ...(args.reviewDecision ? { reviewDecision: args.reviewDecision } : {}),
    ...(args.acknowledgeRemovedMarkup
      ? { acknowledgeRemovedMarkup: true }
      : {}),
    intent: args.intent,
    lockVersion: {
      source: args.source.lockVersion,
      target: args.target.lockVersion
    }
  };
}

export type { PagePairIntent };

export interface PageOperationContract {
  'page.list': {
    input: { input: PageListInput };
    result: Awaited<ReturnType<typeof listApiPages>>;
  };
  'page.read': {
    input: PageIdInput;
    result: Awaited<ReturnType<typeof getApiPage>>;
  };
  'page.translation-status': {
    input: PageIdInput;
    result: Awaited<ReturnType<typeof translationStatus>>;
  };
  'page.list-revisions': {
    input: PageIdInput;
    result: Awaited<ReturnType<typeof listPageRevisions>>;
  };
  'page.read-revision': {
    input: PageRevisionInput;
    result: Awaited<ReturnType<typeof getPageRevision>>;
  };
  'page.preview-seo': {
    input: PageSeoPreviewInput;
    result: Awaited<ReturnType<typeof previewApiPageSeo>>;
  };
  'page.validate': {
    input: PageMutationInput;
    result: Awaited<ReturnType<typeof validateApiPageMutation>>;
  };
  'editable-surface.list': {
    input: EditableSurfaceListInput;
    result: Awaited<ReturnType<typeof listEditableSurfaces>>;
  };
  'editable-surface.read': {
    input: EditableSurfacePageInput;
    result: Awaited<ReturnType<typeof readEditableSurface>>;
  };
  'editable-surface.translation-status': {
    input: EditableSurfacePageInput;
    result: Awaited<ReturnType<typeof editableSurfaceTranslationStatus>>;
  };
  'editable-surface.validate': {
    input: EditableSurfaceMutationInput;
    result: Awaited<ReturnType<typeof validateEditableSurfaceMutation>>;
  };
  'editable-surface.update': {
    input: EditableSurfaceMutationInput;
    result: Awaited<ReturnType<typeof updateEditableSurfaceMutation>>;
  };
  'page.create': {
    input: { input: Record<string, unknown> };
    result: Awaited<ReturnType<typeof createSourcePage>>;
  };
  'page.translate': {
    input: PageMutationInput;
    result: Awaited<ReturnType<typeof createPageTranslation>>;
  };
  'page.update': {
    input: PageMutationInput;
    result: Awaited<ReturnType<typeof mutateApiPage>>;
  };
  'page.update-pair': {
    input: PagePairSaveInput;
    result: Awaited<ReturnType<typeof savePagePairMutation>>;
  };
  'page.publish': {
    input: PageMutationInput;
    result: Awaited<ReturnType<typeof mutateApiPage>>;
  };
  'page.publish-pair': {
    input: PagePairPublishInput;
    result: Awaited<ReturnType<typeof savePagePairMutation>>;
  };
  'page.unpublish': {
    input: PageLockInput;
    result: Awaited<ReturnType<typeof unpublishPage>>;
  };
  'page.change-slug': {
    input: PageSlugInput;
    result: Awaited<ReturnType<typeof changePageSlug>>;
  };
  'page.schedule': {
    input: PageScheduleInput;
    result: Awaited<ReturnType<typeof schedulePage>>;
  };
  'page.cancel-schedule': {
    input: PageCancelScheduleInput;
    result: Awaited<ReturnType<typeof cancelPageSchedule>>;
  };
  'page.delete-draft': {
    input: PageLockInput;
    result: Awaited<ReturnType<typeof deletePageDraft>>;
  };
  'page.restore-revision': {
    input: PageRevisionRestoreInput;
    result: Awaited<ReturnType<typeof restorePageRevision>>;
  };
  'page.revert-to-published': {
    input: PageLockInput;
    result: Awaited<ReturnType<typeof revertPageToPublished>>;
  };
}

function apiActor(context: OperationContext): ApiActor {
  const actor = operationActor(context);
  return {
    userId: actor.userId,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : 'admin-session',
    canPublish: actor.canPublish ?? actor.isAdmin,
    isAdmin: actor.isAdmin,
    ipAddress: actor.ipAddress,
    surface: operationActorSurface(context)
  };
}

function lifecycleActor(context: OperationContext) {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    canPublish: actor.canPublish ?? actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? 'admin' : surface,
    ...('operatorAttested' in context && context.operatorAttested
      ? { operatorAttested: true as const }
      : {})
  };
}

function pagePairActor(context: OperationContext) {
  const actor = operationActor(context);
  return {
    access: {
      user: { id: actor.userId },
      isAdmin: actor.isAdmin,
      canPublish: actor.canPublish ?? actor.isAdmin
    },
    ipAddress: actor.ipAddress
  };
}

export function createPageOperationRegistrations(
  contentTypeLifecycle?: ContentTypeLifecycle,
  decoratePage?: <
    T extends import('@carlinacms/core/content-types').CorePageContent<string>
  >(
    page: T
  ) => Promise<T>,
  loadSeoContext?: PageSeoContextLoader,
  cmsRegistry?: CmsRegistry
) {
  // Surface ids are unique in the registry, so the label for a changed
  // field can be resolved without knowing the page kind here. Surfaces
  // declared for every page kind are looked up first; the full surface
  // list then covers surfaces declared for one page kind only.
  const surfaceFieldLabel = cmsRegistry
    ? (surfaceId: string, fieldPath: string) => {
        const surface =
          cmsRegistry
            .getEditableSurfacesFor('page')
            .find((item) => item.id === surfaceId) ??
          cmsRegistry.editableSurfaces?.find((item) => item.id === surfaceId);
        return surface?.fields.find((field) => field.path === fieldPath)?.label;
      }
    : undefined;
  return [
    ...createSiteOperationRegistrations(),
    ...createCredentialOperationRegistrations(),
    ...createMediaOperationRegistrations(),
    ...createCollectionOperationRegistrations(cmsRegistry),
    {
      id: 'page.list',
      handler: ({ input }: { input: PageListInput }) => listApiPages(input)
    },
    {
      id: 'page.read',
      handler: ({ pageId }: PageIdInput) => getApiPage(pageId, decoratePage)
    },
    {
      id: 'page.translation-status',
      handler: ({ pageId }: PageIdInput) => translationStatus(pageId)
    },
    {
      id: 'page.list-revisions',
      handler: ({ pageId }: PageIdInput) =>
        listPageRevisions(pageId, surfaceFieldLabel)
    },
    {
      id: 'page.read-revision',
      handler: ({ pageId, revisionId }: PageRevisionInput) =>
        getPageRevision(pageId, revisionId, cmsRegistry)
    },
    {
      id: 'page.preview-seo',
      handler: ({ pageId, source }: PageSeoPreviewInput) =>
        previewApiPageSeo(pageId, decoratePage, loadSeoContext, source)
    },
    {
      id: 'page.validate',
      handler: (
        { pageId, input }: PageMutationInput,
        context: OperationContext
      ) =>
        validateApiPageMutation(
          pageId,
          input,
          operationActor(context).isAdmin ? 'admin' : 'editor'
        )
    },
    {
      id: 'page.create',
      handler: (
        { input }: { input: Record<string, unknown> },
        context: OperationContext
      ) => createSourcePage(input, apiActor(context))
    },
    {
      id: 'page.translate',
      handler: (
        { pageId, input }: PageMutationInput,
        context: OperationContext
      ) => createPageTranslation(pageId, input, apiActor(context))
    },
    {
      id: 'page.update',
      handler: (
        { pageId, input }: PageMutationInput,
        context: OperationContext
      ) =>
        mutateApiPage(
          pageId,
          input,
          'save',
          apiActor(context),
          contentTypeLifecycle
        )
    },
    {
      id: 'page.update-pair',
      handler: (input: PagePairSaveInput, context: OperationContext) =>
        savePagePairMutation({
          ...input,
          ...pagePairActor(context),
          contentTypeLifecycle
        })
    },
    {
      id: 'page.publish',
      handler: (
        { pageId, input }: PageMutationInput,
        context: OperationContext
      ) =>
        mutateApiPage(
          pageId,
          input,
          'publish',
          apiActor(context),
          contentTypeLifecycle
        )
    },
    {
      id: 'page.publish-pair',
      handler: (input: PagePairPublishInput, context: OperationContext) =>
        savePagePairMutation({
          ...input,
          ...pagePairActor(context),
          contentTypeLifecycle
        })
    },
    {
      id: 'page.unpublish',
      handler: (
        { pageId, lockVersion }: PageLockInput,
        context: OperationContext
      ) =>
        unpublishPage(
          pageId,
          lockVersion,
          lifecycleActor(context),
          contentTypeLifecycle
        )
    },
    {
      id: 'page.change-slug',
      handler: (
        { pageId, slug, lockVersion }: PageSlugInput,
        context: OperationContext
      ) =>
        changePageSlug(pageId, { slug, lockVersion }, lifecycleActor(context))
    },
    {
      id: 'page.schedule',
      handler: (
        {
          pageId,
          publishAt,
          lockVersion,
          scheduleVersion,
          reviewDecision
        }: PageScheduleInput,
        context: OperationContext
      ) =>
        schedulePage(
          pageId,
          {
            publishAt,
            lockVersion,
            scheduleVersion,
            ...(reviewDecision ? { reviewDecision } : {})
          },
          lifecycleActor(context)
        )
    },
    {
      id: 'page.cancel-schedule',
      handler: (
        { pageId, lockVersion, scheduleVersion }: PageCancelScheduleInput,
        context: OperationContext
      ) =>
        cancelPageSchedule(
          pageId,
          { lockVersion, scheduleVersion },
          lifecycleActor(context)
        )
    },
    {
      id: 'page.delete-draft',
      handler: (
        { pageId, lockVersion }: PageLockInput,
        context: OperationContext
      ) => deletePageDraft(pageId, lockVersion, lifecycleActor(context))
    },
    {
      id: 'page.restore-revision',
      handler: (
        { pageId, revisionId, lockVersion }: PageRevisionRestoreInput,
        context: OperationContext
      ) =>
        restorePageRevision(
          pageId,
          revisionId,
          lockVersion,
          lifecycleActor(context)
        )
    },
    {
      id: 'page.revert-to-published',
      handler: (
        { pageId, lockVersion }: PageLockInput,
        context: OperationContext
      ) => revertPageToPublished(pageId, lockVersion, lifecycleActor(context))
    },
    ...createEditableSurfaceOperationRegistrations(
      contentTypeLifecycle,
      cmsRegistry
    )
  ] as const satisfies readonly OperationRegistration[];
}

export const pageOperationRegistrations = createPageOperationRegistrations();

export function createPageOperationRegistry(
  cmsRegistry: CmsRegistry,
  contentTypeLifecycle?: ContentTypeLifecycle,
  decoratePage?: <
    T extends import('@carlinacms/core/content-types').CorePageContent<string>
  >(
    page: T
  ) => Promise<T>,
  loadSeoContext?: PageSeoContextLoader
): ServerOperationRegistry {
  return createServerOperationRegistry(
    cmsRegistry,
    createPageOperationRegistrations(
      contentTypeLifecycle,
      decoratePage,
      loadSeoContext,
      cmsRegistry
    )
  );
}

export function invokePageOperation<TId extends keyof PageOperationContract>(
  id: TId,
  input: PageOperationContract[TId]['input'],
  context: OperationContext,
  registry: ServerOperationRegistry
): Promise<PageOperationContract[TId]['result']> {
  return registry.invoke<PageOperationContract[TId]['result']>(
    id,
    input,
    context
  );
}
