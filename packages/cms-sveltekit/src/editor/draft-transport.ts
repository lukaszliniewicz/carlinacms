import { deserialize } from '$app/forms';
import {
  translateInterfaceText,
  type TextParams
} from '@carlinacms/sveltekit/i18n/interface-text';
import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
import { serverTextParts } from '@carlinacms/sveltekit/i18n/server-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import { editorText } from './editor.text';

const common = (key: 'serverUnreachable' | 'unexpectedResponse'): string =>
  translateInterfaceText(commonText, currentInterfaceLanguage(), key);

const editorMessage = (
  key: 'serverTrouble' | 'pageNotSaved' | 'signInAgain' | 'changedElsewhere'
): string =>
  translateInterfaceText(editorText, currentInterfaceLanguage(), key);

/**
 * The request outcomes and client transports shared by the page draft
 * session. A transport turns one editor intent into one HTTP request and
 * reports what the server answered; it owns no editor state.
 */

export type ReviewDecision = '' | 'publish_anyway';
export type DraftIntent = 'save' | 'publish';
export type PairIntent =
  'save' | 'publish-source' | 'publish-target' | 'publish-both';

export interface DraftConflict {
  readonly pair: boolean;
  /** Single page: the server's version. */
  readonly lockVersion?: number;
  /** Page pair: the source and target versions, when the server sent them. */
  readonly sourceLockVersion?: number;
  readonly targetLockVersion?: number;
}

export type DraftOutcome =
  | {
      kind: 'saved';
      published: boolean;
      lockVersion: number;
      sourceLockVersion?: number;
      body: Record<string, unknown>;
    }
  | {
      kind: 'refused';
      /** The HTTP status, or 0 when the answer came without one. */
      status: number;
      body: Record<string, unknown>;
    }
  | {
      kind: 'conflict';
      conflict: DraftConflict;
      message: string;
      /** The server's stable code for the message, when it sent one. */
      code?: string;
      /** Values for the translated message's placeholders. */
      params?: TextParams;
    }
  | {
      kind: 'failed';
      message: string;
      /** The server's stable code for the message, when it sent one. */
      code?: string;
      /** Values for the translated message's placeholders. */
      params?: TextParams;
    };

export interface DraftTransport<Payload, PairPayload = never> {
  save(request: {
    intent: DraftIntent;
    payload: Payload;
    lockVersion: number;
    reviewDecision?: ReviewDecision;
    /** The editor agreed to lose the markup the server named. */
    acknowledgeRemovedMarkup?: boolean;
  }): Promise<DraftOutcome>;
  savePair?(request: {
    intent: PairIntent;
    payload: PairPayload;
    lockVersions: { source: number; target: number };
    reviewDecision?: ReviewDecision;
    acknowledgeRemovedMarkup?: boolean;
  }): Promise<DraftOutcome>;
  /** Accepted: kind `saved`, published false. */
  unpublish?(request: { lockVersion: number }): Promise<DraftOutcome>;
}

export type PagePairPayload = {
  source: Record<string, unknown>;
  target: Record<string, unknown>;
};

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

const cannotReach = (): DraftOutcome => ({
  kind: 'failed',
  message: common('serverUnreachable')
});

const unexpectedResponse = (): DraftOutcome => ({
  kind: 'failed',
  message: common('unexpectedResponse')
});

const signInAgain = (): DraftOutcome => ({
  kind: 'failed',
  message: editorMessage('signInAgain')
});

const conflictMessage = (): string => editorMessage('changedElsewhere');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const numeric = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const textual = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

const signInPath = /(?:^|\/)(?:admin\/)?(?:login|sign-in)\/?$/i;

/** A status that says nothing about the page itself: sent again, the request may succeed. */
const transientStatus = (status: number): boolean =>
  status >= 500 || status === 408 || status === 429;

/** The code and values a body carries beside its message, for display. */
const messageParts = (body: Record<string, unknown>) => serverTextParts(body);

const serverTrouble = (body: Record<string, unknown>): DraftOutcome => ({
  kind: 'failed',
  message: textual(body.message) ?? editorMessage('serverTrouble'),
  ...messageParts(body)
});

/** A followed sign-in redirect arrives as the login page, not as JSON. */
const isSignInRedirect = (response: Response): boolean => {
  if (!response.redirected) return false;
  try {
    return signInPath.test(new URL(response.url).pathname);
  } catch {
    return false;
  }
};

const readJsonBody = async (
  response: Response
): Promise<Record<string, unknown> | undefined> => {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('json')) return undefined;
  try {
    const body: unknown = await response.json();
    return isRecord(body) ? body : undefined;
  } catch {
    return undefined;
  }
};

const unpublishConflict = (body: Record<string, unknown>): DraftConflict => {
  const details = isRecord(body.details) ? body.details : undefined;
  const version =
    numeric(body.lockVersion) ?? numeric(details?.currentLockVersion);
  return {
    pair: false,
    ...(version !== undefined ? { lockVersion: version } : {})
  };
};

const conflictFrom = (
  body: Record<string, unknown>,
  pair: boolean
): DraftConflict => {
  if (!pair) {
    const version = numeric(body.lockVersion);
    return {
      pair: false,
      ...(version !== undefined ? { lockVersion: version } : {})
    };
  }
  const source = numeric(body.sourceLockVersion);
  const target = numeric(body.targetLockVersion);
  return {
    pair: true,
    ...(source !== undefined ? { sourceLockVersion: source } : {}),
    ...(target !== undefined ? { targetLockVersion: target } : {})
  };
};

const savedFrom = (
  body: Record<string, unknown>,
  published: boolean
): DraftOutcome | undefined => {
  const target = isRecord(body.target) ? body.target : undefined;
  const source = isRecord(body.source) ? body.source : undefined;
  const version = numeric(body.lockVersion) ?? numeric(target?.lockVersion);
  if (version === undefined) return undefined;
  const sourceVersion = numeric(source?.lockVersion);
  return {
    kind: 'saved',
    published,
    lockVersion: version,
    ...(sourceVersion !== undefined
      ? { sourceLockVersion: sourceVersion }
      : {}),
    body
  };
};

/** Whether a page-pair intent publishes the target, the page being edited. */
const publishesTarget = (intent: PairIntent): boolean =>
  intent === 'publish-target' || intent === 'publish-both';

const pageOutcome = async (
  response: Response,
  pair: boolean,
  pairIntent?: PairIntent
): Promise<DraftOutcome> => {
  if (isSignInRedirect(response)) return signInAgain();
  const body = await readJsonBody(response);
  if (!body) return unexpectedResponse();
  if (response.status === 409 && body.conflict === true) {
    return {
      kind: 'conflict',
      conflict: conflictFrom(body, pair),
      message: textual(body.message) ?? conflictMessage(),
      ...messageParts(body)
    };
  }
  if (transientStatus(response.status)) return serverTrouble(body);
  if (!response.ok) {
    return { kind: 'refused', status: response.status, body };
  }
  if (body.success !== true) return unexpectedResponse();
  // The pair endpoint reports `published` for any publish intent; only the
  // target's publication makes the edited page live.
  const published =
    body.published === true &&
    (pairIntent === undefined || publishesTarget(pairIntent));
  return savedFrom(body, published) ?? unexpectedResponse();
};

const pairSaveBody = (request: {
  intent: PairIntent;
  payload: PagePairPayload;
  lockVersions: { source: number; target: number };
  reviewDecision?: ReviewDecision;
  acknowledgeRemovedMarkup?: boolean;
}): Record<string, unknown> => ({
  intent: request.intent,
  ...(request.reviewDecision ? { reviewDecision: request.reviewDecision } : {}),
  ...(request.acknowledgeRemovedMarkup
    ? { acknowledgeRemovedMarkup: true }
    : {}),
  source: {
    ...request.payload.source,
    lockVersion: request.lockVersions.source
  },
  target: {
    ...request.payload.target,
    lockVersion: request.lockVersions.target
  }
});

/**
 * Looks `fetch` up for each request, so a wrapper installed after the editor
 * started (monitoring, tests) still sees its requests.
 */
const fetchFor =
  (options: { readonly fetch?: FetchLike }): FetchLike =>
  (input, init) =>
    (options.fetch ?? globalThis.fetch)(input, init);

const jsonHeaders = {
  'content-type': 'application/json',
  accept: 'application/json'
} as const;

export interface PageApiTransportOptions {
  readonly pageId: string;
  readonly pageGroupId?: string;
  readonly fetch?: FetchLike;
}

/**
 * The frontend editor's JSON transport: one page draft at
 * `/api/admin/pages/{pageId}` and, when a page group is known, a page pair at
 * `/api/admin/page-groups/{pageGroupId}`.
 */
export function createPageApiTransport(
  options: PageApiTransportOptions
): DraftTransport<Record<string, unknown>, PagePairPayload> {
  const send = fetchFor(options);
  const pageUrl = `/api/admin/pages/${encodeURIComponent(options.pageId)}`;
  const pairUrl =
    options.pageGroupId === undefined
      ? undefined
      : `/api/admin/page-groups/${encodeURIComponent(options.pageGroupId)}`;

  const transport: DraftTransport<Record<string, unknown>, PagePairPayload> = {
    async save(request) {
      let response: Response;
      try {
        response = await send(pageUrl, {
          method: 'PATCH',
          headers: jsonHeaders,
          body: JSON.stringify({
            intent: request.intent,
            ...(request.reviewDecision
              ? { reviewDecision: request.reviewDecision }
              : {}),
            ...(request.acknowledgeRemovedMarkup
              ? { acknowledgeRemovedMarkup: true }
              : {}),
            ...request.payload,
            lockVersion: request.lockVersion
          })
        });
      } catch {
        return cannotReach();
      }
      return pageOutcome(response, false);
    }
  };

  if (pairUrl !== undefined) {
    transport.savePair = async (request) => {
      let response: Response;
      try {
        response = await send(pairUrl, {
          method: 'PATCH',
          headers: jsonHeaders,
          body: JSON.stringify(pairSaveBody(request))
        });
      } catch {
        return cannotReach();
      }
      return pageOutcome(response, true, request.intent);
    };
  }

  return transport;
}

export interface AdminFormTransportOptions {
  readonly form: () => HTMLFormElement;
  readonly pageGroupId?: string;
  readonly fetch?: FetchLike;
}

type ActionResultBody = {
  type?: unknown;
  status?: unknown;
  data?: unknown;
  error?: unknown;
  location?: unknown;
};

const actionOutcome = async (
  response: Response,
  pair: boolean,
  unpublishing = false
): Promise<DraftOutcome> => {
  if (isSignInRedirect(response)) return signInAgain();
  let result: ActionResultBody;
  try {
    result = deserialize(await response.text()) as ActionResultBody;
  } catch {
    return unexpectedResponse();
  }
  if (result.type === 'redirect') return signInAgain();
  if (result.type === 'error') {
    const errorMessage = isRecord(result.error)
      ? textual(result.error.message)
      : undefined;
    return {
      kind: 'failed',
      message: errorMessage ?? editorMessage('pageNotSaved'),
      ...(isRecord(result.error) ? messageParts(result.error) : {})
    };
  }
  if (result.type === 'failure') {
    const body = isRecord(result.data) ? result.data : {};
    const status = numeric(result.status) ?? 0;
    if (unpublishing && status === 409) {
      return {
        kind: 'conflict',
        conflict: unpublishConflict(body),
        message: textual(body.message) ?? conflictMessage(),
        ...messageParts(body)
      };
    }
    if (status === 409 && body.conflict === true) {
      return {
        kind: 'conflict',
        conflict: conflictFrom(body, pair),
        message: textual(body.message) ?? conflictMessage(),
        ...messageParts(body)
      };
    }
    if (transientStatus(status)) return serverTrouble(body);
    return { kind: 'refused', status, body };
  }
  if (result.type === 'success') {
    const body = isRecord(result.data) ? result.data : undefined;
    if (!body) return unexpectedResponse();
    if (unpublishing) {
      const version = numeric(body.lockVersion);
      if (version === undefined) return unexpectedResponse();
      return { kind: 'saved', published: false, lockVersion: version, body };
    }
    return savedFrom(body, body.published === true) ?? unexpectedResponse();
  }
  return unexpectedResponse();
};

const postForm = async (
  send: FetchLike,
  url: URL,
  body: FormData
): Promise<Response | undefined> => {
  try {
    return await send(url, {
      method: 'POST',
      headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
      body
    });
  } catch {
    return undefined;
  }
};

/**
 * The admin editor's transport: the same form submission `use:enhance` makes,
 * answered by the route's named actions, plus the JSON page-pair endpoint.
 */
export function createAdminFormTransport(
  options: AdminFormTransportOptions
): DraftTransport<Record<string, unknown>, PagePairPayload> {
  const send = fetchFor(options);
  const pairUrl =
    options.pageGroupId === undefined
      ? undefined
      : `/api/admin/page-groups/${encodeURIComponent(options.pageGroupId)}`;

  const formUrl = (): URL => {
    const element = options.form();
    return new URL(element.action || location.href);
  };

  const submit = async (url: URL, body: FormData): Promise<DraftOutcome> => {
    const response = await postForm(send, url, body);
    if (!response) return cannotReach();
    return actionOutcome(response, false);
  };

  const transport: DraftTransport<Record<string, unknown>, PagePairPayload> = {
    async save(request) {
      const form = options.form();
      const data = new FormData(form);
      // The payload names the values the editor holds itself, which a
      // collapsed or filtered section may not render as fields.
      for (const [key, value] of Object.entries(request.payload)) {
        data.set(
          key,
          typeof value === 'string' ? value : JSON.stringify(value)
        );
      }
      data.set('intent', request.intent);
      data.set('lockVersion', String(request.lockVersion));
      if (request.reviewDecision) {
        data.set('reviewDecision', request.reviewDecision);
      } else {
        data.delete('reviewDecision');
      }
      if (request.acknowledgeRemovedMarkup)
        data.set('acknowledgeRemovedMarkup', 'true');
      return submit(formUrl(), data);
    }
  };

  if (pairUrl !== undefined) {
    transport.savePair = async (request) => {
      let response: Response;
      try {
        response = await send(pairUrl, {
          method: 'PATCH',
          headers: jsonHeaders,
          body: JSON.stringify(pairSaveBody(request))
        });
      } catch {
        return cannotReach();
      }
      return pageOutcome(response, true, request.intent);
    };
  }

  transport.unpublish = async (request) => {
    // The action reads only these two fields; the draft stays unsent.
    const pageId = String(
      new FormData(options.form()).get('pageId') ?? ''
    ).trim();
    const data = new FormData();
    data.set('pageId', pageId);
    data.set('lockVersion', String(request.lockVersion));
    const url = new URL('?/unpublish', formUrl());
    const response = await postForm(send, url, data);
    if (!response) return cannotReach();
    return actionOutcome(response, false, true);
  };

  return transport;
}

/**
 * Reads the action data SvelteKit renders after the administration editor's
 * form was submitted without JavaScript, so the editor can show its result.
 * Only "Save draft" and "Unpublish to draft" submit without JavaScript; a
 * refused save carries the submitted `values`, an unpublish none.
 */
export function adminFormResult(data: unknown):
  | {
      request: 'save' | 'unpublish';
      outcome: DraftOutcome;
      /** The version the refused form was based on. */
      submittedLockVersion?: number;
    }
  | undefined {
  if (!isRecord(data)) return undefined;
  if (data.success === true) {
    const version = numeric(data.lockVersion);
    if (version === undefined) return undefined;
    return {
      request: data.unpublished === true ? 'unpublish' : 'save',
      outcome: {
        kind: 'saved',
        published: data.published === true,
        lockVersion: version,
        body: data
      }
    };
  }
  const values = isRecord(data.values) ? data.values : undefined;
  if (!values) {
    // The page was loaded again after the refusal, so the editor already
    // holds the newest version and an unpublish can simply be repeated.
    return {
      request: 'unpublish',
      outcome: { kind: 'refused', status: 0, body: data }
    };
  }
  const submitted = Number(values.lockVersion);
  return {
    request: 'save',
    outcome:
      data.conflict === true
        ? {
            kind: 'conflict',
            conflict: conflictFrom(data, false),
            message: textual(data.message) ?? conflictMessage(),
            ...messageParts(data)
          }
        : { kind: 'refused', status: 0, body: data },
    ...(Number.isInteger(submitted) && submitted > 0
      ? { submittedLockVersion: submitted }
      : {})
  };
}
