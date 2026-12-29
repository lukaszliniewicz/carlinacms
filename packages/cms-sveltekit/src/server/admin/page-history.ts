import { json } from '@sveltejs/kit';
import {
  OperationInvocationError,
  operationContextFromEditor,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  pageOperationInvoker,
  resultCodeParts
} from '@carlinacms/sveltekit/server/admin/pages';
import { requireEditor } from '@carlinacms/sveltekit/server/permissions';

type HistoryEvent = {
  params: { id: string; revisionId?: string };
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
};

type RevisionOperationResult = {
  ok: boolean;
  status: number;
  data?: Record<string, unknown>;
  message?: string;
  code?: string;
  params?: Readonly<Record<string, string | number>>;
  details?: Record<string, unknown>;
};

function failureResponse(result: RevisionOperationResult): Response {
  return json(
    {
      success: false,
      message: result.message ?? 'The request could not be completed.',
      ...(result.code ? { code: result.code } : {}),
      ...(result.params ? { params: result.params } : {}),
      ...(result.details ? { details: result.details } : {})
    },
    { status: result.status }
  );
}

function invocationFailure(cause: unknown): Response {
  if (cause instanceof OperationInvocationError) {
    return json(
      { success: false, message: cause.message },
      { status: cause.status }
    );
  }
  throw cause;
}

async function jsonBody(
  event: HistoryEvent
): Promise<Record<string, unknown> | null> {
  const input = await event.request.json().catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return input as Record<string, unknown>;
}

function missingJsonBodyResponse(): Response {
  return json(
    {
      success: false,
      code: 'page.current_version_required',
      message: 'A JSON body with a lock version is required.'
    },
    { status: 400 }
  );
}

export function createAdminPageRevisionsHandler(
  registry: ServerOperationRegistry
) {
  const invoke = pageOperationInvoker(registry);
  return async (event: HistoryEvent) => {
    const access = requireEditor(event.locals);
    try {
      const result = await invoke(
        'page.list-revisions',
        { pageId: event.params.id },
        operationContextFromEditor(access, event.getClientAddress(), 'frontend')
      );
      if (!result.ok) return failureResponse(result);
      return json({ revisions: result.data }, { status: result.status });
    } catch (cause) {
      return invocationFailure(cause);
    }
  };
}

export function createAdminPageRevisionHandler(
  registry: ServerOperationRegistry
) {
  const invoke = pageOperationInvoker(registry);
  return async (event: HistoryEvent) => {
    const access = requireEditor(event.locals);
    try {
      const result = await invoke(
        'page.read-revision',
        {
          pageId: event.params.id,
          revisionId: event.params.revisionId ?? ''
        },
        operationContextFromEditor(access, event.getClientAddress(), 'frontend')
      );
      if (!result.ok) return failureResponse(result);
      return json({ revision: result.data }, { status: result.status });
    } catch (cause) {
      return invocationFailure(cause);
    }
  };
}

export function createAdminPageRevisionRestoreHandler(
  registry: ServerOperationRegistry
) {
  const invoke = pageOperationInvoker(registry);
  return async (event: HistoryEvent) => {
    const access = requireEditor(event.locals);
    const input = await jsonBody(event);
    if (!input) return missingJsonBodyResponse();
    try {
      // The operation itself requires an administrator, so an editor is
      // refused by the registry before the handler runs.
      const result = await invoke(
        'page.restore-revision',
        {
          pageId: event.params.id,
          revisionId: event.params.revisionId ?? '',
          lockVersion: input.lockVersion as number
        },
        operationContextFromEditor(access, event.getClientAddress(), 'frontend')
      );
      if (!result.ok) return failureResponse(result);
      return json(
        {
          page: result.data.page,
          message: result.data.message,
          ...resultCodeParts(result.data),
          ...(result.data.removedMarkup
            ? { removedMarkup: result.data.removedMarkup }
            : {})
        },
        { status: result.status }
      );
    } catch (cause) {
      return invocationFailure(cause);
    }
  };
}

export function createAdminPageRevertHandler(
  registry: ServerOperationRegistry
) {
  const invoke = pageOperationInvoker(registry);
  return async (event: HistoryEvent) => {
    const access = requireEditor(event.locals);
    const input = await jsonBody(event);
    if (!input) return missingJsonBodyResponse();
    try {
      const result = await invoke(
        'page.revert-to-published',
        {
          pageId: event.params.id,
          lockVersion: input.lockVersion as number
        },
        operationContextFromEditor(access, event.getClientAddress(), 'frontend')
      );
      if (!result.ok) return failureResponse(result);
      return json(
        {
          page: result.data.page,
          message: result.data.message,
          ...resultCodeParts(result.data),
          ...(result.data.removedMarkup
            ? { removedMarkup: result.data.removedMarkup }
            : {})
        },
        { status: result.status }
      );
    } catch (cause) {
      return invocationFailure(cause);
    }
  };
}
