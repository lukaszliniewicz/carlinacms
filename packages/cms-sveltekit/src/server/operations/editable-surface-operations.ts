import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  projectStructuredContent,
  type EditableCollectionFieldDefinition,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type StructuredContentPayload,
  type StructuredSurfaceContent
} from '@carlinacms/core/editable-surfaces';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import {
  getApiPage,
  validateApiPageMutation
} from '@carlinacms/sveltekit/server/api/agent-operations';
import {
  mutateApiPage,
  translationStatus,
  type ApiActor
} from '@carlinacms/sveltekit/server/api/operations';
import type {
  TranslationFieldState,
  TranslationUnitStatus
} from '@carlinacms/core/content-types';
import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from './context';
import type { ContentTypeLifecycle } from '@carlinacms/sveltekit/server/content/content-type-lifecycle';
import type { OperationRegistration } from './registry';

export type EditableSurfaceListInput = {
  pageId?: string;
};

export type EditableSurfacePageInput = {
  pageId: string;
  surfaceId: string;
};

export type EditableSurfaceMutationInput = EditableSurfacePageInput & {
  content: StructuredSurfaceContent;
  lockVersion: number;
  translationFieldState?: TranslationFieldState;
  acknowledgeRemovedMarkup?: boolean;
};

const roleRank = {
  public: 0,
  editor: 1,
  admin: 2
} as const;

const readableField = (
  field: EditableFieldDefinition,
  role: 'editor' | 'admin'
) => roleRank[role] >= roleRank[field.permissions.read];

function fieldCapabilities(
  field: EditableFieldDefinition,
  role: 'editor' | 'admin'
): Record<string, unknown> {
  const writable =
    field.permissions.write === 'editor' ||
    (field.permissions.write === 'admin' && role === 'admin');
  return {
    path: field.path,
    kind: field.kind,
    label: field.label,
    localization: field.localization,
    writable,
    value: writable && field.capabilities.value,
    visibility: writable && field.capabilities.visibility,
    order: writable && field.capabilities.order,
    count: writable && field.capabilities.count,
    ...(field.kind === 'reference' ? { targets: field.targets } : {}),
    ...(field.kind === 'collection'
      ? {
          itemLabel: field.itemLabel,
          minimumItems: field.minItems ?? null,
          maximumItems: field.maxItems ?? null,
          fields: field.fields
            .filter((itemField) => readableField(itemField, role))
            .map((itemField) => fieldCapabilities(itemField, role))
        }
      : {})
  };
}

export function editableSurfaceContract(
  surface: EditableSurfaceDefinition,
  role: 'editor' | 'admin'
) {
  const fields = surface.fields
    .filter((field) => readableField(field, role))
    .map((field) => fieldCapabilities(field, role));
  const collections = surface.fields.filter(
    (field): field is EditableCollectionFieldDefinition =>
      field.kind === 'collection'
  );
  return {
    id: surface.id,
    moduleId: surface.moduleId,
    schemaVersion: surface.schemaVersion,
    label: surface.label,
    description: surface.description,
    appliesTo: surface.appliesTo,
    fields,
    structuralLimits: collections.map((field) => ({
      path: field.path,
      countEditable: field.capabilities.count,
      orderEditable: field.capabilities.order,
      minimumItems: field.minItems ?? null,
      maximumItems: field.maxItems ?? null,
      stableItemIdsRequired: true
    })),
    translationGuidance: surface.translationGuidance ?? null,
    agentGuidance: surface.agentGuidance ?? null
  };
}

function actorRole(context: OperationContext) {
  return operationActor(context).isAdmin
    ? ('admin' as const)
    : ('editor' as const);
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

const activeRegistry = (registry?: CmsRegistry) =>
  registry ?? getConfiguredCmsRegistry();

async function pageAndSurface(
  pageId: string,
  surfaceId: string,
  registry: CmsRegistry
) {
  const result = await getApiPage(pageId);
  if (!result.ok) return result;
  const surface = registry
    .getEditableSurfacesFor('page', result.page.kind)
    .find((candidate) => candidate.id === surfaceId);
  if (!surface) {
    return {
      ok: false as const,
      status: 404,
      message: 'The page does not expose that editable surface.'
    };
  }
  return {
    ok: true as const,
    status: 200,
    page: result.page,
    surface
  };
}

export function mergeEditableSurfaceContent(
  payload: StructuredContentPayload | undefined,
  surface: EditableSurfaceDefinition,
  content: StructuredSurfaceContent
): StructuredContentPayload {
  return {
    formatVersion: 1,
    surfaces: {
      ...(payload?.surfaces ?? {}),
      [surface.id]: {
        ...content,
        schemaVersion: content.schemaVersion ?? surface.schemaVersion
      }
    }
  };
}

export async function listEditableSurfaces(
  input: EditableSurfaceListInput,
  context: OperationContext,
  registry?: CmsRegistry
) {
  const cmsRegistry = activeRegistry(registry);
  let surfaces = cmsRegistry.editableSurfaces;
  let page:
    | {
        id: string;
        kind: string;
        lockVersion: number;
      }
    | undefined;
  if (input.pageId) {
    const result = await getApiPage(input.pageId);
    if (!result.ok) return result;
    surfaces = cmsRegistry.getEditableSurfacesFor('page', result.page.kind);
    page = {
      id: result.page.id,
      kind: result.page.kind,
      lockVersion: result.page.lockVersion
    };
  }
  return {
    ok: true as const,
    status: 200,
    ...(page ? { page } : {}),
    surfaces: surfaces.map((surface) =>
      editableSurfaceContract(surface, actorRole(context))
    )
  };
}

export async function readEditableSurface(
  input: EditableSurfacePageInput,
  context: OperationContext,
  registry?: CmsRegistry
) {
  const cmsRegistry = activeRegistry(registry);
  const result = await pageAndSurface(
    input.pageId,
    input.surfaceId,
    cmsRegistry
  );
  if (!result.ok) return result;
  const projected = projectStructuredContent(
    result.page.structuredContent,
    [result.surface],
    actorRole(context)
  );
  return {
    ok: true as const,
    status: 200,
    page: {
      id: result.page.id,
      pageGroupId: result.page.pageGroupId,
      locale: result.page.locale,
      kind: result.page.kind,
      sourcePageId: result.page.sourcePageId ?? null,
      lockVersion: result.page.lockVersion
    },
    surface: editableSurfaceContract(result.surface, actorRole(context)),
    content: projected?.surfaces[result.surface.id] ?? null
  };
}

export async function editableSurfaceTranslationStatus(
  input: EditableSurfacePageInput,
  context: OperationContext,
  registry?: CmsRegistry
) {
  const read = await readEditableSurface(input, context, registry);
  if (!read.ok) return read;
  const status = await translationStatus(input.pageId);
  if (!status) {
    return {
      ok: false as const,
      status: 404,
      message: 'Page not found.'
    };
  }
  const prefix = `/structured/surfaces/${encodeURIComponent(
    input.surfaceId
  )}/values/`;
  const fields = Object.fromEntries(
    Object.entries(status.fields).filter(([path]) => path.startsWith(prefix))
  );
  const counts: Record<TranslationUnitStatus, number> = {
    copied: 0,
    translated: 0,
    reviewed: 0,
    outdated: 0,
    missing: 0
  };
  for (const state of Object.values(fields)) {
    counts[state?.status ?? 'missing'] += 1;
  }
  return {
    ok: true as const,
    status: 200,
    page: read.page,
    surface: read.surface,
    translation: {
      sourcePageId: status.sourcePageId ?? null,
      pageStatus: status.status,
      needsReview: status.needsReview,
      reviewPolicy: status.reviewPolicy,
      counts,
      total: Object.keys(fields).length,
      fields
    }
  };
}

async function proposedSurfaceMutation(
  input: EditableSurfaceMutationInput,
  context: OperationContext,
  registry?: CmsRegistry
) {
  const cmsRegistry = activeRegistry(registry);
  const result = await pageAndSurface(
    input.pageId,
    input.surfaceId,
    cmsRegistry
  );
  if (!result.ok) return result;
  if (input.lockVersion !== result.page.lockVersion) {
    return {
      ok: false as const,
      status: 409,
      message: 'The draft changed. Read the surface again before continuing.',
      details: {
        code: 'page.changed_elsewhere',
        currentLockVersion: result.page.lockVersion
      }
    };
  }
  return {
    ok: true as const,
    status: 200,
    surface: result.surface,
    payload: mergeEditableSurfaceContent(
      result.page.structuredContent,
      result.surface,
      input.content
    )
  };
}

export async function validateEditableSurfaceMutation(
  input: EditableSurfaceMutationInput,
  context: OperationContext,
  registry?: CmsRegistry
) {
  const proposal = await proposedSurfaceMutation(input, context, registry);
  if (!proposal.ok) return proposal;
  const result = await validateApiPageMutation(
    input.pageId,
    {
      structuredContent: proposal.payload,
      translationFieldState: input.translationFieldState,
      acknowledgeRemovedMarkup: input.acknowledgeRemovedMarkup,
      lockVersion: input.lockVersion
    },
    actorRole(context)
  );
  return result.ok
    ? {
        ...result,
        surfaceId: proposal.surface.id
      }
    : result;
}

export async function updateEditableSurfaceMutation(
  input: EditableSurfaceMutationInput,
  context: OperationContext,
  contentTypeLifecycle?: ContentTypeLifecycle,
  registry?: CmsRegistry
) {
  const proposal = await proposedSurfaceMutation(input, context, registry);
  if (!proposal.ok) return proposal;
  const result = await mutateApiPage(
    input.pageId,
    {
      structuredContent: proposal.payload,
      translationFieldState: input.translationFieldState,
      acknowledgeRemovedMarkup: input.acknowledgeRemovedMarkup,
      lockVersion: input.lockVersion
    },
    'save',
    apiActor(context),
    contentTypeLifecycle,
    {
      auditAction: 'editable-surface.update',
      auditContext: {
        editableSurfaceId: proposal.surface.id
      }
    }
  );
  if (!result.ok) return result;
  return {
    ...result,
    body: {
      ...result.body,
      surfaceId: proposal.surface.id,
      content:
        result.body.page.structuredContent?.surfaces[proposal.surface.id] ??
        null
    }
  };
}

export function createEditableSurfaceOperationRegistrations(
  contentTypeLifecycle?: ContentTypeLifecycle,
  registry?: CmsRegistry
) {
  return [
    {
      id: 'editable-surface.list',
      handler: (input: EditableSurfaceListInput, context: OperationContext) =>
        listEditableSurfaces(input, context, registry)
    },
    {
      id: 'editable-surface.read',
      handler: (input: EditableSurfacePageInput, context: OperationContext) =>
        readEditableSurface(input, context, registry)
    },
    {
      id: 'editable-surface.translation-status',
      handler: (input: EditableSurfacePageInput, context: OperationContext) =>
        editableSurfaceTranslationStatus(input, context, registry)
    },
    {
      id: 'editable-surface.validate',
      handler: (
        input: EditableSurfaceMutationInput,
        context: OperationContext
      ) => validateEditableSurfaceMutation(input, context, registry)
    },
    {
      id: 'editable-surface.update',
      handler: (
        input: EditableSurfaceMutationInput,
        context: OperationContext
      ) =>
        updateEditableSurfaceMutation(
          input,
          context,
          contentTypeLifecycle,
          registry
        )
    }
  ] as const satisfies readonly OperationRegistration[];
}
