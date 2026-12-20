import {
  OpenverseApiError,
  searchOpenverseImages
} from '@carlinacms/sveltekit/server/openverse';
import { importOpenverseMedia } from '@carlinacms/sveltekit/server/openverse-media-service';
import {
  deleteMediaAsset,
  getMediaAsset
} from '@carlinacms/sveltekit/server/media-admin-service';
import {
  listApiMedia,
  updateApiMedia,
  uploadApiMedia,
  type MediaListInput
} from '@carlinacms/sveltekit/server/api/agent-operations';
import { importUpload } from '@carlinacms/sveltekit/server/media';
import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from './context';
import type { OperationRegistration } from './registry';

export type MediaUpdateInput = {
  id: string;
  input: Record<string, unknown>;
};

export type MediaUploadInput =
  { file: File } | { filename: string; mimeType: string; dataBase64: string };

export type MediaUploadResult =
  | { ok: true; status: number; data: Record<string, unknown> }
  | { ok: false; status: number; message: string };

export type MediaOpenverseSearchResult =
  | {
      ok: true;
      status: 200;
      data: Awaited<ReturnType<typeof searchOpenverseImages>>;
    }
  | {
      ok: false;
      status: number;
      message: string;
      code: string;
      fallback?: 'direct-anonymous';
    };

export interface MediaOperationContract {
  'media.list': {
    input: MediaListInput;
    result: Awaited<ReturnType<typeof listApiMedia>>;
  };
  'media.read': {
    input: { id: string };
    result: Awaited<ReturnType<typeof getMediaAsset>>;
  };
  'media.upload': {
    input: MediaUploadInput;
    result: MediaUploadResult;
  };
  'media.update': {
    input: MediaUpdateInput;
    result: Awaited<ReturnType<typeof updateApiMedia>>;
  };
  'media.delete': {
    input: { id: string; lockVersion: number };
    result: Awaited<ReturnType<typeof deleteMediaAsset>>;
  };
  'media.openverse.search': {
    input: {
      query: string;
      page: number;
      credentials?: { clientId?: string; clientSecret?: string };
    };
    result: MediaOpenverseSearchResult;
  };
  'media.openverse.import': {
    input: {
      id: string;
      credentials?: { clientId?: string; clientSecret?: string };
      fallbackCandidate?: Record<string, unknown>;
    };
    result: Awaited<ReturnType<typeof importOpenverseMedia>>;
  };
}

function apiActor(context: OperationContext) {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : 'admin-session',
    canPublish: actor.canPublish ?? actor.isAdmin,
    isAdmin: actor.isAdmin,
    ipAddress: actor.ipAddress,
    surface
  };
}

function siteActor(context: OperationContext) {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? ('admin' as const) : surface,
    ...(context.surface === 'mcp' && context.operatorAttested === true
      ? { operatorAttested: true as const }
      : {})
  };
}

export function createMediaOperationRegistrations(): readonly OperationRegistration[] {
  return [
    {
      id: 'media.list',
      handler: (input: MediaListInput) => listApiMedia(input)
    },
    {
      id: 'media.read',
      handler: ({ id }: { id: string }) => getMediaAsset(id)
    },
    {
      id: 'media.upload',
      handler: async (input: MediaUploadInput, context: OperationContext) => {
        const actor = apiActor(context);
        if ('file' in input) {
          try {
            const uploaded = await importUpload(
              input.file,
              actor.userId,
              actor.isAdmin
            );
            return {
              ok: true as const,
              status: uploaded.duplicate ? 200 : 202,
              data: {
                ...uploaded.asset,
                localizations: uploaded.localizations,
                src: `/media/${uploaded.asset.id}`,
                duplicate: uploaded.duplicate
              }
            };
          } catch (cause) {
            return {
              ok: false as const,
              status: 400,
              message: cause instanceof Error ? cause.message : 'Upload failed.'
            };
          }
        }
        return uploadApiMedia(
          {
            filename: input.filename,
            mimeType: input.mimeType,
            dataBase64: input.dataBase64
          },
          actor
        );
      }
    },
    {
      id: 'media.update',
      handler: ({ id, input }: MediaUpdateInput, context: OperationContext) =>
        updateApiMedia(id, input, apiActor(context))
    },
    {
      id: 'media.delete',
      handler: (
        { id, lockVersion }: { id: string; lockVersion: number },
        context: OperationContext
      ) => deleteMediaAsset(id, lockVersion, siteActor(context))
    },
    {
      id: 'media.openverse.search',
      handler: async ({
        query,
        page,
        credentials
      }: MediaOperationContract['media.openverse.search']['input']) => {
        try {
          return {
            ok: true as const,
            status: 200,
            data: await searchOpenverseImages(query, page, credentials)
          };
        } catch (cause) {
          return {
            ok: false as const,
            status:
              cause instanceof OpenverseApiError && cause.status === 429
                ? 429
                : cause instanceof OpenverseApiError
                  ? 502
                  : 400,
            message:
              cause instanceof Error
                ? cause.message
                : 'Openverse search failed.',
            code:
              cause instanceof OpenverseApiError && cause.status === 429
                ? 'openverse.rate_limited'
                : 'openverse.failed',
            ...(cause instanceof OpenverseApiError &&
            cause.allowsAnonymousBrowserFallback
              ? { fallback: 'direct-anonymous' as const }
              : {})
          };
        }
      }
    },
    {
      id: 'media.openverse.import',
      handler: (
        {
          id,
          credentials,
          fallbackCandidate
        }: MediaOperationContract['media.openverse.import']['input'],
        context: OperationContext
      ) =>
        importOpenverseMedia(id, siteActor(context), {
          ...(credentials ? { credentials } : {}),
          ...(fallbackCandidate ? { fallbackCandidate } : {})
        })
    }
  ];
}
