import { createHash, randomUUID } from 'node:crypto';
import type { PublicProtocolPolicyDefinition } from '@carlinacms/core/cms-registry';
import {
  createGuardedPublicProtocolContext,
  type OperationContext
} from './context';
import {
  isCanonicalServerOperationRegistry,
  type RegisteredOperation,
  type ServerOperationRegistry
} from './registry';

/**
 * Absolute cap for an individual public-protocol request body. Route-level
 * limits may be smaller, but never larger; this bounds buffering before JSON
 * parsing and keeps a misconfigured public endpoint from becoming an
 * unbounded memory sink. One MiB covers the platform's browser forms and
 * signed webhook envelopes while leaving larger uploads to media APIs.
 */
export const PUBLIC_PROTOCOL_MAX_BODY_BYTES = 1 * 1024 * 1024;

/**
 * Server-only ports for a deliberately mounted public integration. Implementors
 * must use durable/shared infrastructure; in-memory limits and replay stores
 * are unsafe in production and intentionally have no default implementation.
 */
export interface PublicProtocolGuardPorts {
  readonly canonicalOrigin: {
    readonly isSameOrigin: (request: Request) => boolean | Promise<boolean>;
  };
  readonly abuseLimiter: {
    readonly check: (input: {
      readonly protocolId: string;
      readonly partition: string;
      readonly correlationId: string;
    }) => Promise<{
      readonly allowed: boolean;
      readonly retryAfterSeconds?: number;
    }>;
  };
  /**
   * Optional provider-neutral proof verifier for browser-form policies that
   * reserve an abuse-proof field. The token is never exposed to the operation,
   * payload fingerprint, replay body, or audit facts.
   */
  readonly abuseProof?: {
    readonly verify: (input: {
      readonly request: Request;
      readonly protocolId: string;
      readonly partition: string;
      readonly correlationId: string;
      readonly token?: string;
    }) => Promise<PublicProtocolAbuseProofResult>;
  };
  readonly idempotency: {
    readonly claim: (input: {
      readonly protocolId: string;
      readonly partition: string;
      readonly key: string;
      readonly payloadHash: string;
    }) => Promise<PublicProtocolIdempotencyClaim>;
    readonly complete: (input: {
      readonly claimToken: string;
      readonly response: PublicProtocolStoredResponse;
    }) => Promise<void>;
    /**
     * Release an unexpired claim for a transient retry without storing a
     * response. Implementations must rotate/fence the claim token before
     * resolving so the worker that requested the release cannot complete it.
     */
    readonly releaseForRetry?: (input: {
      readonly claimToken: string;
    }) => Promise<void>;
    /** Claimed entries must have a bounded expiry and an operator reconciliation path. */
  };
  /**
   * The browser-form adapter supplies only the submitted token. The guard
   * owns when this port is called and fails closed when it is unavailable.
   */
  readonly csrf?: {
    readonly validate: (input: {
      readonly request: Request;
      readonly submittedToken: string;
    }) => boolean | Promise<boolean>;
  };
  readonly audit: {
    /** Deliberately redacted facts only: never request bodies, headers, or PII. */
    readonly write: (event: PublicProtocolAuditEvent) => void | Promise<void>;
  };
  readonly durableHandoff: {
    /** Verifies a transactionally committed handoff proof without exposing its payload. */
    readonly verify: (input: {
      readonly proof: PublicProtocolDurableHandoffProof;
      readonly protocolId: string;
      readonly correlationId: string;
    }) => boolean | Promise<boolean>;
  };
}

export type PublicProtocolIdempotencyClaim =
  | {
      readonly kind: 'claimed';
      readonly claimToken: string;
      readonly correlationId: string;
      readonly receivedAt?: string;
    }
  | {
      readonly kind: 'replay';
      readonly response: PublicProtocolStoredResponse;
      readonly correlationId: string;
      readonly receivedAt?: string;
    }
  | {
      readonly kind: 'conflict';
      readonly correlationId: string;
      readonly receivedAt?: string;
    }
  | {
      readonly kind: 'in-progress';
      readonly correlationId: string;
      readonly receivedAt?: string;
    };

export type PublicProtocolAbuseProofResult =
  | { readonly outcome: 'accepted' }
  | { readonly outcome: 'rejected' }
  | { readonly outcome: 'unavailable' };

/** Only a deliberately public-safe response may be retained for replay. */
export type PublicProtocolJson =
  | null
  | boolean
  | number
  | string
  | readonly PublicProtocolJson[]
  | { readonly [key: string]: PublicProtocolJson };

export interface PublicProtocolStoredSuccessResponse {
  readonly status: number;
  readonly body: {
    readonly result: {
      readonly code: string;
      /** Optional opaque public reference; UUID v4 only, never a domain value. */
      readonly reference?: string;
    };
  };
}

export type PublicProtocolStoredResponse =
  | PublicProtocolStoredSuccessResponse
  | {
      readonly status: 400;
      readonly body: {
        readonly error: {
          readonly code: 'request_rejected';
          readonly message: 'Request could not be processed.';
        };
      };
    }
  | {
      readonly status: 422;
      readonly body: {
        readonly error: {
          readonly code: 'validation_failed';
          readonly message: 'Some fields need attention.';
          /** Field names map only to localized-client machine codes. */
          readonly fields: Readonly<Record<string, string>>;
        };
      };
    };

export interface PublicProtocolDurableHandoffProof {
  readonly id: string;
  readonly kind: string;
}

export interface PublicProtocolAuditEvent {
  readonly protocolId: string;
  readonly correlationId: string;
  readonly outcome:
    | 'accepted'
    | 'replayed'
    | 'rejected'
    | 'rate-limited'
    | 'idempotency-conflict'
    | 'idempotency-in-progress'
    | 'durable-handoff-unproven'
    | 'completed'
    | 'retry-released';
  readonly facts: PublicProtocolAuditFacts;
}

/**
 * Closed, redacted facts emitted by the universal guard. Values are deliberately
 * limited to booleans plus the bounded body-size measurement; request bodies,
 * headers, signatures, addresses, and arbitrary strings never enter the audit
 * contract.
 */
export interface PublicProtocolAuditFacts {
  readonly abuseProtection?: boolean;
  readonly abuseProof?: boolean;
  readonly bodyBytes?: number;
  readonly bodyWithinLimit?: boolean;
  readonly contentTypeAccepted?: boolean;
  readonly csrf?: boolean;
  readonly csrfMode?: boolean;
  readonly fetchSite?: boolean;
  readonly fieldValidation?: boolean;
  readonly malformedJson?: boolean;
  readonly malformedForm?: boolean;
  readonly honeypot?: boolean;
  readonly methodAllowed?: boolean;
  readonly sameOrigin?: boolean;
  readonly signature?: boolean;
  readonly signatureVerified?: boolean;
  /** The claim was released for a server-classified transient retry. */
  readonly transientRetry?: boolean;
}

export interface PublicProtocolSignatureEvidence {
  /** Set only after the adapter verified the raw request body signature. */
  readonly verified: true;
  readonly protocolId: string;
  readonly keyId?: string;
}

export interface PublicProtocolGuardRequest {
  readonly request: Request;
  /** The active operation ID; its frozen policy is resolved from this registry. */
  readonly operationId: string;
  readonly registry: ServerOperationRegistry;
  /** A non-secret, stable abuse/idempotency partition selected by the adapter. */
  readonly partition: string;
  readonly idempotencyKey?: string;
  readonly maxBodyBytes: number;
  readonly acceptedContentTypes: readonly string[];
  /** The adapter must report whether this request used cookie/session auth. */
  readonly cookieAuthenticated: boolean;
  readonly signature?: PublicProtocolSignatureEvidence;
}

export interface PublicProtocolFormEntry {
  /** A decoded non-reserved domain field name. */
  readonly name: string;
  /** A decoded non-reserved domain field value. */
  readonly value: string;
}

export interface PreparedPublicProtocolRequest {
  readonly ok: true;
  readonly policy: PublicProtocolPolicyDefinition;
  /** Signed webhooks retain their original body; browser forms expose only domain fields. */
  readonly body: Uint8Array;
  readonly payloadHash: string;
  readonly json?: PublicProtocolJson;
  /** Ordered domain fields only; transport-reserved fields are stripped. */
  readonly form?: readonly PublicProtocolFormEntry[];
  readonly correlationId: string;
  /** Server-owned first receipt time from the durable idempotency claim. */
  readonly receivedAt?: string;
}

export interface ReplayedPublicProtocolRequest {
  readonly ok: false;
  readonly replayed: true;
  readonly response: Response;
}

export interface RejectedPublicProtocolRequest {
  readonly ok: false;
  readonly replayed?: false;
  readonly response: Response;
}

export type PublicProtocolGuardResult =
  | PreparedPublicProtocolRequest
  | ReplayedPublicProtocolRequest
  | RejectedPublicProtocolRequest;

export type PublicProtocolCompletion =
  | {
      readonly ok: true;
      readonly response: PublicProtocolStoredSuccessResponse;
      readonly durableHandoffProof?: PublicProtocolDurableHandoffProof;
    }
  | {
      readonly ok: false;
      /** Safe machine codes, returned only when policy permits field errors. */
      readonly fieldErrors?: Readonly<Record<string, string>>;
    };

declare const publicProtocolTransientFailureBrand: unique symbol;

/**
 * Opaque server-only evidence that a guarded public operation encountered a
 * transient dependency failure. The runtime marker carries no reason, token,
 * correlation, or other public data; only the exact object issued by this
 * module is accepted by `retryPublicProtocolRequest`.
 */
export type PublicProtocolTransientFailure = {
  readonly [publicProtocolTransientFailureBrand]: true;
};

const publicProtocolTransientFailures = new WeakSet<object>();

export function createPublicProtocolTransientFailure(): PublicProtocolTransientFailure {
  const marker = Object.freeze({}) as PublicProtocolTransientFailure;
  publicProtocolTransientFailures.add(marker);
  return marker;
}

export function isPublicProtocolTransientFailure(
  value: unknown
): value is PublicProtocolTransientFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    publicProtocolTransientFailures.has(value)
  );
}

const genericBody = {
  error: {
    code: 'request_rejected',
    message: 'Request could not be processed.'
  }
} as const;

const validationMessage = 'Some fields need attention.' as const;
const machineCodePattern = /^[a-z][a-z0-9._-]{0,63}$/;
const fieldNamePattern = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const publicReferencePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function plainRecord(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return (
    !!value &&
    typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function exactKeys(
  value: Readonly<Record<string, unknown>>,
  keys: readonly string[]
): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

/**
 * Validates the complete, deliberately tiny replay envelope. Arbitrary JSON
 * is never accepted here: durable public idempotency state may contain only
 * fixed errors or a machine result code with an optional UUID reference.
 */
export function normalizePublicProtocolStoredResponse(
  value: unknown
): PublicProtocolStoredResponse {
  if (
    !plainRecord(value) ||
    !exactKeys(value, ['status', 'body']) ||
    !Number.isSafeInteger(value.status) ||
    !plainRecord(value.body)
  ) {
    throw new TypeError(
      'A stored public protocol response has an invalid envelope.'
    );
  }
  const status = Number(value.status);
  const body = value.body;
  if (
    exactKeys(body, ['result']) &&
    plainRecord(body.result) &&
    status >= 200 &&
    status <= 299 &&
    status !== 204 &&
    status !== 205
  ) {
    const result = body.result;
    const hasReference = Object.prototype.hasOwnProperty.call(
      result,
      'reference'
    );
    if (
      !exactKeys(result, hasReference ? ['code', 'reference'] : ['code']) ||
      typeof result.code !== 'string' ||
      !machineCodePattern.test(result.code) ||
      (hasReference &&
        (typeof result.reference !== 'string' ||
          !publicReferencePattern.test(result.reference)))
    ) {
      throw new TypeError(
        'A stored public protocol success result is invalid.'
      );
    }
    return Object.freeze({
      status,
      body: Object.freeze({
        result: Object.freeze({
          code: result.code,
          ...(hasReference ? { reference: result.reference as string } : {})
        })
      })
    });
  }
  if (!exactKeys(body, ['error']) || !plainRecord(body.error)) {
    throw new TypeError(
      'A stored public protocol response body is not supported.'
    );
  }
  const error = body.error;
  if (
    status === 400 &&
    exactKeys(error, ['code', 'message']) &&
    error.code === genericBody.error.code &&
    error.message === genericBody.error.message
  ) {
    return Object.freeze({ status: 400, body: genericBody });
  }
  if (
    status === 422 &&
    exactKeys(error, ['code', 'message', 'fields']) &&
    error.code === 'validation_failed' &&
    error.message === validationMessage &&
    plainRecord(error.fields)
  ) {
    const entries = Object.entries(error.fields);
    if (
      entries.length > 50 ||
      entries.some(
        ([field, code]) =>
          !fieldNamePattern.test(field) ||
          typeof code !== 'string' ||
          !machineCodePattern.test(code)
      )
    ) {
      throw new TypeError('Stored public protocol field codes are invalid.');
    }
    const fields: Record<string, string> = {};
    for (const [field, code] of entries) fields[field] = code as string;
    return Object.freeze({
      status: 422,
      body: Object.freeze({
        error: Object.freeze({
          code: 'validation_failed' as const,
          message: validationMessage,
          fields: Object.freeze(fields)
        })
      })
    });
  }
  throw new TypeError(
    'A stored public protocol response status/body combination is invalid.'
  );
}

function genericResponse(status: number, retryAfterSeconds?: number): Response {
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (
    Number.isSafeInteger(retryAfterSeconds) &&
    retryAfterSeconds !== undefined &&
    retryAfterSeconds > 0
  ) {
    headers.set('retry-after', String(Math.min(retryAfterSeconds, 86_400)));
  }
  return Response.json(genericBody, { status, headers });
}

function storedResponse(response: PublicProtocolStoredResponse): Response {
  const normalized = normalizePublicProtocolStoredResponse(response);
  const body = JSON.stringify(normalized.body);
  return new Response(body, {
    status: normalized.status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json'
    }
  });
}

function validPartition(value: string): boolean {
  return value.trim().length > 0 && value.length <= 200;
}

function validIdempotencyKey(value: string | undefined): value is string {
  return Boolean(value && /^[A-Za-z0-9._:-]{8,120}$/.test(value));
}

function safeFieldErrors(
  fields: Readonly<Record<string, string>> | undefined
): Readonly<Record<string, string>> {
  if (!fields) return {};
  return Object.fromEntries(
    Object.entries(fields)
      .filter(
        ([key, errorCode]) =>
          fieldNamePattern.test(key) &&
          typeof errorCode === 'string' &&
          machineCodePattern.test(errorCode)
      )
      .slice(0, 50)
  );
}

function contentType(request: Request): string {
  return (
    request.headers
      .get('content-type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase() ?? ''
  );
}

const browserFormContentType = 'application/x-www-form-urlencoded';
const publicProtocolFormMaxFields = 1_000;
const publicProtocolFormMaxFieldBytes = 256 * 1024;
const publicProtocolCsrfMaxBytes = 256;
const publicProtocolAbuseProofMaxBytes = 32 * 1024;
const formIdempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,120}$/;

/**
 * Browser forms intentionally have a smaller media-type grammar than the
 * general JSON/webhook path. Only an absent charset or UTF-8 is accepted;
 * every other or duplicate parameter is rejected before body buffering.
 */
function isBrowserFormContentType(request: Request): boolean {
  const raw = request.headers.get('content-type');
  if (!raw) return false;
  const parts = raw.split(';');
  if (parts.shift()?.trim().toLowerCase() !== browserFormContentType)
    return false;
  let charsetSeen = false;
  for (const rawParameter of parts) {
    const parameter = rawParameter.trim();
    const match = parameter.match(/^charset\s*=\s*(?:"([^"]*)"|([^\s;]+))$/i);
    if (!match || charsetSeen) return false;
    charsetSeen = true;
    if ((match[1] ?? match[2]).toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

function hexDigit(value: number): number {
  if (value >= 0x30 && value <= 0x39) return value - 0x30;
  if (value >= 0x41 && value <= 0x46) return value - 0x41 + 10;
  if (value >= 0x61 && value <= 0x66) return value - 0x61 + 10;
  return -1;
}

/** Decode one application/x-www-form-urlencoded component with fatal UTF-8. */
function decodeFormComponent(raw: Uint8Array): string | undefined {
  const decoded = new Uint8Array(raw.byteLength);
  let length = 0;
  for (let index = 0; index < raw.byteLength; index += 1) {
    const byte = raw[index];
    if (byte === 0x25) {
      if (index + 2 >= raw.byteLength) return undefined;
      const high = hexDigit(raw[index + 1]);
      const low = hexDigit(raw[index + 2]);
      if (high < 0 || low < 0) return undefined;
      decoded[length] = (high << 4) | low;
      length += 1;
      index += 2;
    } else {
      decoded[length] = byte === 0x2b ? 0x20 : byte;
      length += 1;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      decoded.subarray(0, length)
    );
  } catch {
    return undefined;
  }
}

interface ParsedPublicProtocolForm {
  readonly entries: readonly PublicProtocolFormEntry[];
  readonly csrfToken: string;
  readonly idempotencyKey: string;
  readonly abuseProofToken?: string;
  readonly rawDomainSegments: readonly Uint8Array[];
}

type PublicProtocolFormParseAttempt =
  | { readonly ok: true; readonly value: ParsedPublicProtocolForm }
  | { readonly ok: false; readonly honeypot: boolean };

function parsePublicProtocolForm(
  body: Uint8Array,
  policy: PublicProtocolPolicyDefinition
): PublicProtocolFormParseAttempt {
  const definition = policy.browserForm;
  if (!definition) return { ok: false, honeypot: false };
  const entries: PublicProtocolFormEntry[] = [];
  const rawDomainSegments: Uint8Array[] = [];
  let csrfToken: string | undefined;
  let idempotencyKey: string | undefined;
  let honeypotSeen = false;
  let honeypotTriggered = false;
  let abuseProofToken: string | undefined;
  let segmentStart = 0;
  let fieldCount = 0;

  const consume = (segmentEnd: number): boolean => {
    const segment = body.subarray(segmentStart, segmentEnd);
    if (
      segment.byteLength === 0 ||
      segment.byteLength > publicProtocolFormMaxFieldBytes
    )
      return false;
    let separator = -1;
    for (let index = 0; index < segment.byteLength; index += 1) {
      if (segment[index] === 0x3d) {
        separator = index;
        break;
      }
    }
    if (separator <= 0) return false;
    const decodedName = decodeFormComponent(segment.subarray(0, separator));
    const decodedValue = decodeFormComponent(segment.subarray(separator + 1));
    if (decodedName === undefined || decodedValue === undefined || !decodedName)
      return false;

    fieldCount += 1;
    if (fieldCount > publicProtocolFormMaxFields) return false;
    if (decodedName === definition.csrfField) {
      if (csrfToken !== undefined) return false;
      if (
        new TextEncoder().encode(decodedValue).byteLength >
        publicProtocolCsrfMaxBytes
      ) {
        return false;
      }
      csrfToken = decodedValue;
    } else if (decodedName === definition.idempotencyKeyField) {
      if (
        idempotencyKey !== undefined ||
        !formIdempotencyKeyPattern.test(decodedValue)
      ) {
        return false;
      }
      idempotencyKey = decodedValue;
    } else if (decodedName === definition.honeypotField) {
      if (honeypotSeen) return false;
      honeypotSeen = true;
      if (decodedValue !== '') honeypotTriggered = true;
    } else if (decodedName === definition.abuseProofField) {
      if (
        abuseProofToken !== undefined ||
        new TextEncoder().encode(decodedValue).byteLength >
          publicProtocolAbuseProofMaxBytes
      )
        return false;
      abuseProofToken = decodedValue;
    } else {
      entries.push(Object.freeze({ name: decodedName, value: decodedValue }));
      rawDomainSegments.push(segment);
    }
    return true;
  };

  for (let index = 0; index <= body.byteLength; index += 1) {
    if (index < body.byteLength && body[index] !== 0x26) continue;
    if (!consume(index)) return { ok: false, honeypot: false };
    segmentStart = index + 1;
  }
  if (
    csrfToken === undefined ||
    idempotencyKey === undefined ||
    (definition.honeypotField !== undefined && !honeypotSeen)
  )
    return { ok: false, honeypot: false };
  if (honeypotTriggered) return { ok: false, honeypot: true };
  return {
    ok: true,
    value: Object.freeze({
      entries: Object.freeze(entries),
      csrfToken,
      idempotencyKey,
      ...(abuseProofToken !== undefined ? { abuseProofToken } : {}),
      rawDomainSegments: Object.freeze(rawDomainSegments)
    })
  };
}

function formPayloadHash(segments: readonly Uint8Array[]): string {
  const hash = createHash('sha256');
  hash.update('carlina-public-form/v1\0');
  for (const segment of segments) {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, segment.byteLength);
    hash.update(length);
    hash.update(segment);
  }
  return hash.digest('hex');
}

/** Rebuild the form body from original non-reserved raw segments only. */
function domainFormBody(segments: readonly Uint8Array[]): Uint8Array {
  const length = segments.reduce(
    (total, segment) => total + segment.byteLength,
    Math.max(0, segments.length - 1)
  );
  const body = new Uint8Array(length);
  let offset = 0;
  segments.forEach((segment, index) => {
    if (index > 0) {
      body[offset] = 0x26;
      offset += 1;
    }
    body.set(segment, offset);
    offset += segment.byteLength;
  });
  return body;
}

async function boundedBody(
  request: Request,
  maximum: number
): Promise<Uint8Array | undefined> {
  const declaredLength = request.headers.get('content-length');
  if (
    declaredLength &&
    (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maximum)
  ) {
    return undefined;
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximum) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function policyFor(
  operation: RegisteredOperation | undefined
): PublicProtocolPolicyDefinition | undefined {
  if (!operation?.definition.policy.audiences.includes('public-protocol')) {
    return undefined;
  }
  return operation.definition.policy.publicProtocol;
}

interface GuardedRequestState {
  readonly operation: RegisteredOperation;
  readonly context: OperationContext;
  readonly ports: PublicProtocolGuardPorts;
  /** Browser transport metadata retained only for a same-key retry render. */
  readonly idempotencyKey?: string;
  readonly claimToken?: string;
}

const guardedRequestStates = new WeakMap<
  PreparedPublicProtocolRequest,
  GuardedRequestState
>();
/**
 * Replay correlation is server-only continuation evidence. It is deliberately
 * attached to the exact live replay result rather than its Response or the
 * durable replay envelope, so browser serialization cannot expose it.
 */
const replayedPublicProtocolCorrelations = new WeakMap<
  ReplayedPublicProtocolRequest,
  string
>();
const inProgressPublicProtocolRejections =
  new WeakSet<RejectedPublicProtocolRequest>();
const completedRequests = new WeakSet<PreparedPublicProtocolRequest>();
/**
 * Prevent normal operation invocation/completion from racing a durable claim
 * release. The request is moved to `completedRequests` only after the release
 * attempt has settled, preserving the release-before-consume ordering.
 */
const retryingRequests = new WeakSet<PreparedPublicProtocolRequest>();

function requestIsConsumed(prepared: PreparedPublicProtocolRequest): boolean {
  return completedRequests.has(prepared) || retryingRequests.has(prepared);
}

/**
 * Return the browser-supplied idempotency key from an authenticated prepared
 * request so an adapter can re-render it after a server-classified transient
 * failure. The shared guard remains the only raw-form parser. Adapters must
 * not log, persist, or disclose this transport value except back to the same
 * form as the next retry key.
 */
export function publicProtocolBrowserRetryKey(
  prepared: PreparedPublicProtocolRequest
): string | undefined {
  const state = guardedRequestStates.get(prepared);
  if (
    !state ||
    requestIsConsumed(prepared) ||
    prepared.policy.transport !== 'browser-form'
  )
    return undefined;
  return state.idempotencyKey;
}

/**
 * Read the guard-owned correlation for an exact idempotent replay so a server
 * adapter can derive a replacement resume cookie. Forged/lookalike values,
 * ordinary rejected results, prepared requests, and consumed requests have no
 * entry and therefore reveal nothing.
 */
export function publicProtocolReplayCorrelationId(
  replayed: unknown
): string | undefined {
  if (!replayed || typeof replayed !== 'object') return undefined;
  return replayedPublicProtocolCorrelations.get(
    replayed as ReplayedPublicProtocolRequest
  );
}

async function audit(
  ports: PublicProtocolGuardPorts,
  protocolId: string,
  correlationId: string,
  outcome: PublicProtocolAuditEvent['outcome'],
  facts: PublicProtocolAuditEvent['facts'] = {}
) {
  await ports.audit.write({ protocolId, correlationId, outcome, facts });
}

/**
 * Whether a rejection is for a claim another request still holds. A changed
 * submission under the same key answers 409 too and is not one of these.
 */
export function publicProtocolRequestIsInProgress(result: unknown): boolean {
  return (
    !!result &&
    typeof result === 'object' &&
    inProgressPublicProtocolRejections.has(
      result as RejectedPublicProtocolRequest
    )
  );
}

/**
 * Verifies only universal public-protocol mechanics. It does not parse domain
 * input, invoke a business operation, or mount a route. A route adapter must
 * parse after this returns `ok`, invoke its domain contract, then call
 * `completePublicProtocolRequest`.
 */
async function guardPublicProtocolRequestUnsafe(
  input: PublicProtocolGuardRequest,
  ports: PublicProtocolGuardPorts
): Promise<PublicProtocolGuardResult> {
  const operation = isCanonicalServerOperationRegistry(input.registry)
    ? input.registry.get(input.operationId)
    : undefined;
  const policy = policyFor(operation);
  // This provisional value is used only until a command's durable claim is
  // acquired. The caller never supplies correlation and the claim owns the
  // authoritative value for all subsequent audit/domain work.
  let correlationId: string = randomUUID();
  const reject = async (
    status: number,
    outcome: PublicProtocolAuditEvent['outcome'] = 'rejected',
    facts: PublicProtocolAuditEvent['facts'] = {}
  ): Promise<RejectedPublicProtocolRequest> => {
    await audit(ports, policy?.id ?? 'unknown', correlationId, outcome, facts);
    return { ok: false, replayed: false, response: genericResponse(status) };
  };

  if (
    !operation ||
    !policy ||
    operation.definition.policy.automation === 'human-only'
  ) {
    return reject(403);
  }
  if (!validPartition(input.partition)) return reject(400);
  if (
    operation.definition.kind === 'command' &&
    policy?.transport === 'signed-webhook' &&
    !validIdempotencyKey(input.idempotencyKey)
  ) {
    return reject(400);
  }
  if (
    !Number.isSafeInteger(input.maxBodyBytes) ||
    input.maxBodyBytes < 0 ||
    input.maxBodyBytes > PUBLIC_PROTOCOL_MAX_BODY_BYTES
  ) {
    return reject(400);
  }
  if (!input.acceptedContentTypes.length) return reject(415);
  if (input.request.method !== 'POST')
    return reject(405, 'rejected', { methodAllowed: false });
  if (policy.transport === 'browser-form') {
    if (
      !input.acceptedContentTypes.includes(browserFormContentType) ||
      !isBrowserFormContentType(input.request)
    ) {
      return reject(415, 'rejected', { contentTypeAccepted: false });
    }
  } else if (!input.acceptedContentTypes.includes(contentType(input.request))) {
    return reject(415, 'rejected', { contentTypeAccepted: false });
  }

  if (policy.transport === 'browser-form') {
    if (!(await ports.canonicalOrigin.isSameOrigin(input.request))) {
      return reject(403, 'rejected', { sameOrigin: false });
    }
    if (input.request.headers.get('sec-fetch-site') !== 'same-origin') {
      return reject(403, 'rejected', { fetchSite: false });
    }
  } else {
    if (input.cookieAuthenticated)
      return reject(403, 'rejected', { csrfMode: false });
    if (
      input.signature?.verified !== true ||
      input.signature.protocolId !== policy.id
    ) {
      return reject(403, 'rejected', { signature: false });
    }
  }

  const allowed = await ports.abuseLimiter.check({
    protocolId: policy.id,
    partition: input.partition,
    correlationId
  });
  if (!allowed.allowed) {
    await audit(ports, policy.id, correlationId, 'rate-limited', {
      abuseProtection: true
    });
    return {
      ok: false,
      replayed: false,
      response: genericResponse(429, allowed.retryAfterSeconds)
    };
  }

  const body = await boundedBody(input.request, input.maxBodyBytes);
  if (!body) return reject(413, 'rejected', { bodyWithinLimit: false });
  let json: PublicProtocolJson | undefined;
  let form: readonly PublicProtocolFormEntry[] | undefined;
  let parsedForm: ParsedPublicProtocolForm | undefined;
  let extractedIdempotencyKey: string | undefined;
  if (policy.transport === 'browser-form') {
    const parsed = parsePublicProtocolForm(body, policy);
    if (!parsed.ok) {
      return reject(
        400,
        'rejected',
        parsed.honeypot
          ? { abuseProtection: true, honeypot: false }
          : { malformedForm: true }
      );
    }
    parsedForm = parsed.value;
    form = parsedForm.entries;
    extractedIdempotencyKey = parsedForm.idempotencyKey;
    if (
      !ports.csrf ||
      (await ports.csrf.validate({
        request: input.request,
        submittedToken: parsedForm.csrfToken
      })) !== true
    ) {
      return reject(403, 'rejected', { csrf: false });
    }
  } else if (contentType(input.request) === 'application/json') {
    try {
      json = JSON.parse(new TextDecoder().decode(body)) as PublicProtocolJson;
    } catch {
      return reject(400, 'rejected', { malformedJson: true });
    }
  }
  const payloadHash =
    policy.transport === 'browser-form'
      ? formPayloadHash(parsedForm!.rawDomainSegments)
      : createHash('sha256').update(body).digest('hex');
  const preparedBody =
    policy.transport === 'browser-form'
      ? domainFormBody(parsedForm!.rawDomainSegments)
      : body;
  const idempotencyKey =
    policy.transport === 'browser-form'
      ? extractedIdempotencyKey
      : input.idempotencyKey;
  let claimToken: string | undefined;
  let receivedAt: string | undefined;
  if (operation.definition.kind === 'command') {
    if (!validIdempotencyKey(idempotencyKey)) return reject(400);
    const claim = await ports.idempotency.claim({
      protocolId: policy.id,
      partition: input.partition,
      key: idempotencyKey,
      payloadHash
    });
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(claim.correlationId)) {
      throw new Error(
        'The idempotency store returned an invalid correlation ID.'
      );
    }
    correlationId = claim.correlationId;
    if (claim.receivedAt !== undefined) {
      const timestamp = new Date(claim.receivedAt);
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(
          claim.receivedAt
        ) ||
        Number.isNaN(timestamp.getTime()) ||
        timestamp.toISOString() !== claim.receivedAt
      ) {
        throw new TypeError(
          'The idempotency store returned an invalid receivedAt timestamp.'
        );
      }
      receivedAt = claim.receivedAt;
    }
    if (claim.kind === 'replay') {
      await audit(ports, policy.id, correlationId, 'replayed');
      const replayed: ReplayedPublicProtocolRequest = {
        ok: false,
        replayed: true,
        response: storedResponse(claim.response)
      };
      replayedPublicProtocolCorrelations.set(replayed, correlationId);
      return replayed;
    }
    if (claim.kind === 'conflict') {
      return reject(409, 'idempotency-conflict');
    }
    if (claim.kind === 'in-progress') {
      const rejected = await reject(409, 'idempotency-in-progress');
      inProgressPublicProtocolRejections.add(rejected);
      return rejected;
    }
    if (!claim.claimToken || claim.claimToken.length > 200) {
      throw new Error('The idempotency store returned an invalid claim token.');
    }
    claimToken = claim.claimToken;
  }

  const abuseProofField =
    policy.transport === 'browser-form'
      ? policy.browserForm?.abuseProofField
      : undefined;
  if (abuseProofField) {
    const releaseClaim = async (): Promise<void> => {
      if (!claimToken) return;
      const releaseForRetry = ports.idempotency.releaseForRetry;
      if (!releaseForRetry) {
        throw new Error(
          'Abuse-proof verification requires retryable idempotency claims.'
        );
      }
      await releaseForRetry({ claimToken });
      claimToken = undefined;
    };
    let proof: PublicProtocolAbuseProofResult;
    try {
      if (!ports.abuseProof)
        throw new Error('Abuse-proof verification is unavailable.');
      proof = await ports.abuseProof.verify({
        request: input.request,
        protocolId: policy.id,
        partition: input.partition,
        correlationId,
        ...(parsedForm?.abuseProofToken !== undefined
          ? { token: parsedForm.abuseProofToken }
          : {})
      });
    } catch {
      await releaseClaim();
      await audit(ports, policy.id, correlationId, 'retry-released', {
        abuseProof: false,
        transientRetry: true
      });
      return {
        ok: false,
        replayed: false,
        response: genericResponse(503, 1)
      };
    }
    if (
      !proof ||
      typeof proof !== 'object' ||
      !['accepted', 'rejected', 'unavailable'].includes(proof.outcome) ||
      Object.keys(proof).length !== 1
    ) {
      await releaseClaim();
      return {
        ok: false,
        replayed: false,
        response: genericResponse(503, 1)
      };
    }
    if (proof.outcome !== 'accepted') {
      await releaseClaim();
      await audit(
        ports,
        policy.id,
        correlationId,
        proof.outcome === 'unavailable' ? 'retry-released' : 'rejected',
        {
          abuseProof: false,
          ...(proof.outcome === 'unavailable' ? { transientRetry: true } : {})
        }
      );
      return {
        ok: false,
        replayed: false,
        response:
          proof.outcome === 'unavailable'
            ? genericResponse(503, 1)
            : genericResponse(400)
      };
    }
  }

  await audit(ports, policy.id, correlationId, 'accepted', {
    bodyBytes: body.byteLength,
    ...(abuseProofField ? { abuseProof: true } : {}),
    signatureVerified: policy.transport === 'signed-webhook'
  });
  const prepared: PreparedPublicProtocolRequest = {
    ok: true,
    policy,
    body: preparedBody,
    payloadHash,
    ...(json !== undefined ? { json } : {}),
    ...(form !== undefined ? { form } : {}),
    correlationId,
    ...(receivedAt !== undefined ? { receivedAt } : {})
  };
  guardedRequestStates.set(prepared, {
    operation,
    context: createGuardedPublicProtocolContext(
      policy.id,
      input.partition,
      idempotencyKey,
      correlationId,
      receivedAt
    ),
    ...(policy.transport === 'browser-form' ? { idempotencyKey } : {}),
    ...(claimToken ? { claimToken } : {}),
    ports
  });
  return prepared;
}

/**
 * The public entrypoint deliberately collapses unavailable security ports and
 * infrastructure failures to a generic 503. Route adapters must not expose
 * thrown provider, limiter, audit, or replay-store errors to a requester.
 */
export async function guardPublicProtocolRequest(
  input: PublicProtocolGuardRequest,
  ports: PublicProtocolGuardPorts
): Promise<PublicProtocolGuardResult> {
  try {
    return await guardPublicProtocolRequestUnsafe(input, ports);
  } catch {
    return { ok: false, replayed: false, response: genericResponse(503) };
  }
}

export type PublicProtocolJsonParseResult =
  | { readonly ok: true; readonly value: PublicProtocolJson }
  | { readonly ok: false; readonly response: Response };

/**
 * Read JSON parsed during guarded request acceptance. Malformed JSON is
 * rejected before any idempotency claim is acquired.
 */
export async function parsePublicProtocolJsonBody(
  prepared: PreparedPublicProtocolRequest
): Promise<PublicProtocolJsonParseResult> {
  if (!guardedRequestStates.has(prepared) || requestIsConsumed(prepared)) {
    return { ok: false, response: genericResponse(503) };
  }
  if (!('json' in prepared)) {
    return { ok: false, response: genericResponse(415) };
  }
  return { ok: true, value: prepared.json! };
}

export type PublicProtocolFormParseResult =
  | { readonly ok: true; readonly value: readonly PublicProtocolFormEntry[] }
  | { readonly ok: false; readonly response: Response };

/** Read the bounded, transport-reserved-field-free form prepared by the guard. */
export async function parsePublicProtocolFormBody(
  prepared: PreparedPublicProtocolRequest
): Promise<PublicProtocolFormParseResult> {
  if (!guardedRequestStates.has(prepared) || requestIsConsumed(prepared)) {
    return { ok: false, response: genericResponse(503) };
  }
  if (!('form' in prepared)) {
    return { ok: false, response: genericResponse(415) };
  }
  return { ok: true, value: prepared.form! };
}

/**
 * The only invocation seam for a public operation. Both the context and the
 * canonical registered operation are retained in a module-private WeakMap.
 */
export async function invokeGuardedPublicProtocolOperation<TResult = unknown>(
  prepared: PreparedPublicProtocolRequest,
  input: unknown
): Promise<TResult> {
  const state = guardedRequestStates.get(prepared);
  if (!state || requestIsConsumed(prepared)) {
    throw new Error('A guarded public-protocol authorization is required.');
  }
  return state.operation.invoke(input, state.context) as Promise<TResult>;
}

/**
 * Shapes the final response, records it for safe replay, and enforces that a
 * durable-required public command cannot report success without a verified
 * transactional handoff proof. It deliberately does not infer domain result
 * semantics or invoke an operation handler.
 */
async function completePublicProtocolRequestUnsafe(
  prepared: PreparedPublicProtocolRequest,
  completion: PublicProtocolCompletion
): Promise<Response> {
  const state = guardedRequestStates.get(prepared);
  if (!state || requestIsConsumed(prepared)) return genericResponse(503);
  const { policy, correlationId } = prepared;
  const { ports } = state;
  if (!completion.ok) {
    const response: PublicProtocolStoredResponse =
      policy.errorDisclosure === 'field-validation-only'
        ? {
            status: 422,
            body: {
              error: {
                code: 'validation_failed',
                message: validationMessage,
                fields: safeFieldErrors(completion.fieldErrors)
              }
            }
          }
        : { status: 400, body: genericBody };
    if (state.claimToken) {
      await ports.idempotency.complete({
        claimToken: state.claimToken,
        response
      });
    }
    completedRequests.add(prepared);
    await audit(ports, policy.id, correlationId, 'rejected', {
      fieldValidation: policy.errorDisclosure === 'field-validation-only'
    });
    return storedResponse(response);
  }

  const response = normalizePublicProtocolStoredResponse(completion.response);
  if (!('result' in response.body)) {
    throw new TypeError(
      'A successful public protocol completion requires a success result.'
    );
  }
  if (policy.externalEffects === 'durable-required') {
    const proof = completion.durableHandoffProof;
    if (
      !proof ||
      !(await ports.durableHandoff.verify({
        proof,
        protocolId: policy.id,
        correlationId
      }))
    ) {
      await audit(ports, policy.id, correlationId, 'durable-handoff-unproven');
      return genericResponse(503);
    }
  }
  if (state.claimToken) {
    await ports.idempotency.complete({
      claimToken: state.claimToken,
      response
    });
  }
  completedRequests.add(prepared);
  await audit(ports, policy.id, correlationId, 'completed');
  return storedResponse(response);
}

export async function completePublicProtocolRequest(
  prepared: PreparedPublicProtocolRequest,
  completion: PublicProtocolCompletion
): Promise<Response> {
  try {
    return await completePublicProtocolRequestUnsafe(prepared, completion);
  } catch {
    return genericResponse(503);
  }
}

/**
 * End a guarded request after a server-classified transient dependency
 * failure. A supported durable port releases and fences the claim before the
 * local prepared value is consumed. No ordinary failure response is stored,
 * and the only audit fact is the fixed boolean `transientRetry` marker.
 *
 * A custom port without `releaseForRetry` cannot safely make the durable
 * retryable transition. It therefore receives the same generic no-store 503,
 * while the local prepared request is still consumed so it cannot complete
 * after this handoff. Such compatibility fallback deliberately emits no
 * release audit event.
 */
export async function retryPublicProtocolRequest(
  prepared: PreparedPublicProtocolRequest,
  transientFailure: PublicProtocolTransientFailure
): Promise<Response> {
  try {
    if (!isPublicProtocolTransientFailure(transientFailure)) {
      return genericResponse(503);
    }
    const state = guardedRequestStates.get(prepared);
    if (!state || requestIsConsumed(prepared)) return genericResponse(503);

    retryingRequests.add(prepared);
    try {
      const claimToken = state.claimToken;
      const releaseForRetry = state.ports.idempotency.releaseForRetry;
      if (claimToken && releaseForRetry) {
        try {
          await releaseForRetry({ claimToken });
        } finally {
          // Even an uncertain provider outcome must not leave this in-memory
          // prepared value able to complete with its old claim token.
          completedRequests.add(prepared);
        }
        await audit(
          state.ports,
          prepared.policy.id,
          prepared.correlationId,
          'retry-released',
          {
            transientRetry: true
          }
        );
        return genericResponse(503, 1);
      }

      // No claim token or no durable release capability: retain the durable
      // lease and consume only this local prepared request.
      completedRequests.add(prepared);
      return genericResponse(503, 1);
    } finally {
      retryingRequests.delete(prepared);
    }
  } catch {
    return genericResponse(503);
  }
}
