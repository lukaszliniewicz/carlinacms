import { createHash, randomUUID } from 'node:crypto';
import { legacyMediaAltFields } from '@carlinacms/core/media-localization';
import { db } from '@carlinacms/sveltekit/server/db';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { importUpload } from '@carlinacms/sveltekit/server/media';
import { listApiMedia } from '@carlinacms/sveltekit/server/api/agent-operations';
import {
  authenticateApiRequest,
  runIdempotentOperation
} from '@carlinacms/sveltekit/server/api/auth';
import {
  contractError,
  listMediaInputSchema
} from '@carlinacms/sveltekit/server/api/contracts';

type MediaRestEvent = {
  request: Request;
  getClientAddress(): string;
};

export async function listMediaRest(
  event: MediaRestEvent & { url: URL }
): Promise<Response> {
  const auth = await authenticateApiRequest(
    event.request,
    event.getClientAddress(),
    ['media:read']
  );
  if (!auth.ok) return auth.response;
  const raw: Record<string, string> = {
    ...Object.fromEntries(event.url.searchParams)
  };
  const mimeTypes = [
    ...event.url.searchParams.getAll('mime'),
    ...event.url.searchParams.getAll('mimeTypes')
  ];
  const query = raw.q ?? raw.query;
  delete raw.q;
  delete raw.mime;
  delete raw.mimeTypes;
  const parsed = listMediaInputSchema.safeParse({
    ...raw,
    ...(query !== undefined ? { query } : {}),
    ...(mimeTypes.length ? { mimeTypes } : {})
  });
  if (!parsed.success) return contractError(parsed.error);
  const result = await listApiMedia(parsed.data);
  if (!result.ok) {
    return Response.json(
      {
        error: {
          code: 'list_failed',
          message: result.message
        }
      },
      { status: result.status }
    );
  }
  return Response.json(
    {
      data: result.assets,
      count: result.assets.length,
      nextCursor: result.nextCursor
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function uploadMediaRest(
  event: MediaRestEvent
): Promise<Response> {
  const auth = await authenticateApiRequest(
    event.request,
    event.getClientAddress(),
    ['media:write']
  );
  if (!auth.ok) return auth.response;
  const contentType =
    event.request.headers.get('content-type') ?? 'application/octet-stream';
  let file: File | null;
  if (contentType.startsWith('multipart/form-data')) {
    const form = await event.request.formData();
    const candidate = form.get('file');
    file = candidate instanceof File ? candidate : null;
  } else {
    const rawFilename =
      event.request.headers.get('x-file-name') ?? 'upload.bin';
    let filename: string;
    try {
      filename = decodeURIComponent(rawFilename).normalize('NFC');
    } catch {
      return Response.json(
        {
          error: {
            code: 'invalid_filename',
            message: 'X-File-Name must be valid URI-encoded text.'
          }
        },
        { status: 400 }
      );
    }
    file = new File([await event.request.arrayBuffer()], filename, {
      type: contentType.split(';')[0]
    });
  }
  if (!file) {
    return Response.json(
      {
        error: {
          code: 'missing_file',
          message:
            'Send a multipart file field, or a raw body with Content-Type and X-File-Name headers.'
        }
      },
      { status: 400 }
    );
  }
  if (!file.name.trim() || file.name.length > 255) {
    return Response.json(
      {
        error: {
          code: 'invalid_filename',
          message: 'Media filenames must contain 1 to 255 characters.'
        }
      },
      { status: 400 }
    );
  }
  const uploadFile = file;
  const idempotencyKey =
    event.request.headers.get('idempotency-key') ?? undefined;
  if (!idempotencyKey) {
    return Response.json(
      {
        error: {
          code: 'missing_idempotency_key',
          message: 'Send an Idempotency-Key header for every mutation.'
        }
      },
      { status: 400 }
    );
  }
  const bytes = Buffer.from(await uploadFile.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  const pathname = new URL(event.request.url).pathname;
  const result = await runIdempotentOperation<Record<string, unknown>>(
    auth.credential,
    idempotencyKey,
    `POST\n${pathname}\n${uploadFile.name}\n${uploadFile.type}\n${digest}`,
    async () => {
      try {
        const uploaded = await importUpload(
          new File([bytes], uploadFile.name, { type: uploadFile.type }),
          auth.credential.userId,
          auth.credential.isAdmin
        );
        if (db) {
          await db.insert(auditEvents).values({
            id: randomUUID(),
            actorId: auth.credential.userId,
            action: 'api.media.upload',
            entityType: 'media',
            entityId: uploaded.asset.id,
            payload: {
              apiKeyId: auth.credential.id,
              duplicate: uploaded.duplicate
            },
            ipAddress: auth.credential.ipAddress
          });
        }
        return {
          status: uploaded.duplicate ? 200 : 202,
          body: {
            data: {
              ...uploaded.asset,
              ...legacyMediaAltFields(uploaded.localizations, uploaded.asset),
              localizations: uploaded.localizations,
              src: `/media/${uploaded.asset.id}`,
              duplicate: uploaded.duplicate
            }
          }
        };
      } catch (cause) {
        return {
          status: 400,
          body: {
            error: {
              code: 'upload_failed',
              message: cause instanceof Error ? cause.message : 'Upload failed.'
            }
          }
        };
      }
    }
  );
  if (!result.ok) {
    return Response.json(
      { error: { code: result.code, message: result.message } },
      { status: result.status }
    );
  }
  return Response.json(result.body, {
    status: result.status,
    headers: result.replayed ? { 'Idempotency-Replayed': 'true' } : undefined
  });
}
