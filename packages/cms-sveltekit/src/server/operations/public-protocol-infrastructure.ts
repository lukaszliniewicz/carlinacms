import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual
} from 'node:crypto';
import { and, asc, eq, gt, lt, lte, sql } from 'drizzle-orm';
import { affectedRowCount } from '../db/results';
import { normalizePublicProtocolStoredResponse } from './public-protocol';
import type {
  PublicProtocolAuditEvent,
  PublicProtocolAuditFacts,
  PublicProtocolGuardPorts,
  PublicProtocolIdempotencyClaim,
  PublicProtocolStoredResponse,
  PublicProtocolDurableHandoffProof
} from './public-protocol';
import {
  publicProtocolAuditEvents,
  publicProtocolIdempotencyClaims,
  publicProtocolRateLimits
} from '../db/schema/core';

const MAX_AUDIT_FACTS = 64;
const MAX_AUDIT_BYTES = 8_192;
const MAX_POLICY_TTL_SECONDS = 604_800;
const MAX_POLICY_WINDOW_SECONDS = 86_400;
const MAX_CSRF_KEYS = 8;
const CSRF_NONCE_BYTES = 32;
const MAX_CSRF_TOKEN_LENGTH = 512;
const MIN_CSRF_BINDING_BYTES = 32;
const MAX_CSRF_BINDING_BYTES = 128;
const MIN_CSRF_BINDING_LENGTH = 43;
const MAX_CSRF_BINDING_LENGTH = 171;
const MAX_COOKIE_HEADER_BYTES = 8_192;
const MAX_COOKIE_NAME_BYTES = 256;
const MAX_COOKIE_VALUE_BYTES = 4_096;
const MAX_AUDIT_BODY_BYTES = 16 * 1024 * 1024;
const MAX_MAINTENANCE_LIMIT = 500;
const MAX_RECONCILIATION_EXPIRY_SECONDS = MAX_POLICY_TTL_SECONDS;

type PublicProtocolTransaction = {
  select(...args: never[]): any;
  insert(...args: never[]): any;
  update(...args: never[]): any;
  delete(table: any): any;
};

export interface PublicProtocolDatabase extends PublicProtocolTransaction {
  transaction<T>(
    callback: (transaction: PublicProtocolTransaction) => Promise<T>
  ): Promise<T>;
}

export interface PublicProtocolKeyedProtector {
  /** Must use a keyed MAC and include purpose in its domain-separated input. */
  digest(value: string, purpose: PublicProtocolKeyPurpose): string;
}

export type PublicProtocolKeyPurpose =
  | 'public-protocol.partition'
  | 'public-protocol.idempotency-key'
  | 'public-protocol.claim-token'
  | 'public-protocol.payload-hash';

export interface PublicProtocolRateLimitPolicy {
  readonly windowSeconds: number;
  readonly maxRequests: number;
  readonly idempotencyTtlSeconds: number;
  readonly maxRetryAfterSeconds?: number;
}

export interface CreateDatabaseBackedPublicProtocolGuardPortsOptions {
  readonly database: PublicProtocolDatabase;
  readonly canonicalOrigin: string;
  readonly allowLoopbackHttpDevelopment?: boolean;
  readonly policies: Readonly<Record<string, PublicProtocolRateLimitPolicy>>;
  readonly keyedProtector: PublicProtocolKeyedProtector;
  readonly durableHandoffVerifier: (input: {
    readonly proof: PublicProtocolDurableHandoffProof;
    readonly protocolId: string;
    readonly correlationId: string;
  }) => boolean | Promise<boolean>;
  readonly now?: () => Date;
}

interface NormalizedPolicy {
  readonly windowSeconds: number;
  readonly maxRequests: number;
  readonly idempotencyTtlSeconds: number;
  readonly maxRetryAfterSeconds: number;
}

const auditOutcomes = new Set<PublicProtocolAuditEvent['outcome']>([
  'accepted',
  'replayed',
  'rejected',
  'rate-limited',
  'idempotency-conflict',
  'idempotency-in-progress',
  'durable-handoff-unproven',
  'completed',
  'retry-released'
]);

/* The public guard currently emits this finite set. Keeping the list closed
 * prevents a future route from accidentally persisting a body/header/PII fact. */
const safeAuditFactKeys = new Set<keyof PublicProtocolAuditFacts>([
  'abuseProtection',
  'abuseProof',
  'bodyBytes',
  'bodyWithinLimit',
  'contentTypeAccepted',
  'csrf',
  'csrfMode',
  'fetchSite',
  'fieldValidation',
  'malformedForm',
  'malformedJson',
  'honeypot',
  'methodAllowed',
  'sameOrigin',
  'signature',
  'signatureVerified',
  'transientRetry'
]);

function noOpUpdate(column: unknown) {
  return sql`${column}`;
}

function validIdentifier(value: string, maximum: number): boolean {
  return /^[A-Za-z][A-Za-z0-9._:-]*$/.test(value) && value.length <= maximum;
}

function validProofId(value: string, maximum: number): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) && value.length <= maximum;
}

function asTrustedDate(value: Date, field: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new TypeError(`${field} must return a valid Date.`);
  }
  return new Date(value.getTime());
}

const canonicalPublicProtocolTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

function canonicalPublicProtocolTimestamp(
  value: unknown,
  field = 'receivedAt'
): string {
  if (!(value instanceof Date) && typeof value !== 'string') {
    throw new TypeError(`${field} must be a valid timestamp.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    throw new TypeError(`${field} must be a valid timestamp.`);
  const iso = date.toISOString();
  if (!canonicalPublicProtocolTimestampPattern.test(iso)) {
    throw new TypeError(`${field} must be a canonical ISO UTC timestamp.`);
  }
  return iso;
}

function requirePolicy(
  policies: Readonly<Record<string, NormalizedPolicy>>,
  protocolId: string
): NormalizedPolicy {
  const policy = policies[protocolId];
  if (!policy)
    throw new Error(
      `No public-protocol policy is configured for ${protocolId}.`
    );
  return policy;
}

function protect(
  protector: PublicProtocolKeyedProtector,
  value: string,
  purpose: PublicProtocolKeyPurpose
): string {
  const digest = protector.digest(value, purpose);
  if (!/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error(
      `The keyed protector returned an invalid ${purpose} digest.`
    );
  }
  return digest;
}

function validateStoredResponse(
  response: PublicProtocolStoredResponse
): PublicProtocolStoredResponse {
  return normalizePublicProtocolStoredResponse(response);
}

function rowResponse(row: any): PublicProtocolStoredResponse {
  if (row.responseStatus === null || row.response === null) {
    throw new Error('The idempotency store contains an incomplete response.');
  }
  return validateStoredResponse({
    status: Number(row.responseStatus),
    body: row.response
  });
}

function validCorrelationId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value);
}

function normalizedOrigin(
  value: string,
  allowLoopbackHttpDevelopment: boolean
): string {
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    value.length > 255
  ) {
    throw new TypeError('canonicalOrigin must be a single normalized origin.');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new TypeError('canonicalOrigin must be a valid origin.');
  }
  const loopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';
  if (
    parsed.protocol !== 'https:' &&
    !(allowLoopbackHttpDevelopment && loopback && parsed.protocol === 'http:')
  ) {
    throw new TypeError(
      'canonicalOrigin must use HTTPS except explicit loopback development mode.'
    );
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new TypeError(
      'canonicalOrigin must not include credentials, paths, queries, or fragments.'
    );
  }
  return parsed.origin;
}

function sameCanonicalOrigin(request: Request, origin: string): boolean {
  const value = request.headers.get('origin');
  if (
    !value ||
    value.trim() !== value ||
    value.includes(',') ||
    value === 'null'
  )
    return false;
  try {
    const parsed = new URL(value);
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    )
      return false;
    return parsed.origin === origin;
  } catch {
    return false;
  }
}

function safeAuditFacts(facts: object): PublicProtocolAuditFacts {
  const entries = Object.entries(facts);
  if (entries.length > MAX_AUDIT_FACTS)
    throw new TypeError('Too many public protocol audit facts.');
  // Drizzle's JSON-value mapper inspects the value prototype. Keep this a
  // normal plain object after the closed-key/value validation below; a
  // null-prototype record makes real MySQL/MariaDB inserts throw before SQL.
  const safe: Record<string, boolean | number> = {};
  for (const [key, value] of entries) {
    if (
      !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key) ||
      !safeAuditFactKeys.has(key as keyof PublicProtocolAuditFacts)
    ) {
      throw new TypeError(`Unsafe public protocol audit fact key: ${key}.`);
    }
    if (key === 'bodyBytes') {
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > MAX_AUDIT_BODY_BYTES
      ) {
        throw new TypeError('bodyBytes must be a bounded nonnegative integer.');
      }
    } else if (typeof value !== 'boolean') {
      throw new TypeError(
        'Public protocol audit boolean facts must be booleans.'
      );
    }
    safe[key] = value as boolean | number;
  }
  const encoded = JSON.stringify(safe);
  if (new TextEncoder().encode(encoded).byteLength > MAX_AUDIT_BYTES) {
    throw new TypeError('Public protocol audit facts exceed their bound.');
  }
  return Object.freeze(safe) as PublicProtocolAuditFacts;
}

function retryAfterSeconds(
  expiresAt: Date,
  now: Date,
  maximum: number
): number {
  const seconds = Math.max(
    1,
    Math.ceil((expiresAt.getTime() - now.getTime()) / 1_000)
  );
  return Math.min(seconds, maximum, 86_400);
}

/**
 * Rotate a released claim to a token that is deliberately never returned to
 * any caller. The hash is still valid for the database contract and the
 * unique index, while the discarded plaintext makes the old worker unable to
 * complete the claim after it has been released for retry.
 */
function unreachableClaimTokenHash(
  protector: PublicProtocolKeyedProtector,
  previous: string
): string {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const candidate = protect(
      protector,
      randomBytes(32).toString('base64url'),
      'public-protocol.claim-token'
    );
    if (candidate !== previous) return candidate;
  }
  throw new Error('Unable to rotate the public protocol claim token.');
}

export interface PublicProtocolExpiredClaim {
  readonly id: string;
  readonly protocolId: string;
  /** Persisted server-owned correlation bound to the reconciliation proof. */
  readonly correlationId: string;
  readonly claimedAt: Date;
  readonly expiresAt: Date;
  readonly lockVersion: number;
}

export interface PublicProtocolMaintenancePruneInput {
  /** Controller-owned retention cutoff; audit rows older than this are removed. */
  readonly auditBefore: Date;
  readonly limit?: number;
}

export interface PublicProtocolMaintenancePruneResult {
  readonly rateLimitsDeleted: number;
  readonly completedIdempotencyDeleted: number;
  /** Present only when one or more expired retryable claims were pruned. */
  readonly retryableIdempotencyDeleted?: number;
  readonly auditEventsDeleted: number;
}

export interface PublicProtocolMaintenanceReconciliationVerificationInput {
  readonly action: 'release' | 'complete';
  readonly claim: PublicProtocolExpiredClaim;
  readonly operatorReference: string;
  readonly response?: PublicProtocolStoredResponse;
  readonly expiresAt?: Date;
}

export interface CreateDatabaseBackedPublicProtocolMaintenanceOptions {
  readonly database: PublicProtocolDatabase;
  /** Proves the operator's no-effect/effect determination without exposing secrets. */
  readonly verifyReconciliation: (
    input: PublicProtocolMaintenanceReconciliationVerificationInput
  ) => boolean | Promise<boolean>;
  readonly now?: () => Date;
}

export type PublicProtocolMaintenanceReconcileInput =
  | {
      readonly action: 'release';
      readonly id: string;
      readonly expectedLockVersion: number;
      readonly operatorReference: string;
    }
  | {
      readonly action: 'complete';
      readonly id: string;
      readonly expectedLockVersion: number;
      readonly operatorReference: string;
      readonly response: PublicProtocolStoredResponse;
      readonly expiresAt: Date;
    };

export type PublicProtocolMaintenanceReconcileResult =
  | { readonly action: 'released'; readonly id: string }
  | {
      readonly action: 'completed';
      readonly id: string;
      readonly lockVersion: number;
      readonly expiresAt: Date;
    };

function maintenanceLimit(value: number | undefined): number {
  const limit = value ?? 100;
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_MAINTENANCE_LIMIT
  ) {
    throw new TypeError(
      `Maintenance limit must be an integer between 1 and ${MAX_MAINTENANCE_LIMIT}.`
    );
  }
  return limit;
}

function maintenanceId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/.test(value);
}

function operatorReference(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value);
}

function maintenanceCutoff(value: Date, now: Date): Date {
  const cutoff = asTrustedDate(value, 'auditBefore');
  if (cutoff.getTime() > now.getTime()) {
    throw new TypeError('auditBefore cannot be in the future.');
  }
  return cutoff;
}

function expiredClaimMetadata(row: any): PublicProtocolExpiredClaim {
  if (
    !maintenanceId(String(row.id)) ||
    !validIdentifier(String(row.protocolId), 120) ||
    !validCorrelationId(String(row.correlationId))
  ) {
    throw new Error('The public protocol claim contains invalid metadata.');
  }
  const claimedAt = asTrustedDate(new Date(row.claimedAt), 'claimedAt');
  const expiresAt = asTrustedDate(new Date(row.expiresAt), 'expiresAt');
  const lockVersion = Number(row.lockVersion);
  if (!Number.isSafeInteger(lockVersion) || lockVersion < 1) {
    throw new Error(
      'The public protocol claim contains an invalid lock version.'
    );
  }
  return Object.freeze({
    id: String(row.id),
    protocolId: String(row.protocolId),
    correlationId: String(row.correlationId),
    claimedAt,
    expiresAt,
    lockVersion
  });
}

/**
 * Creates the bounded, operator-controlled maintenance surface for the three
 * public-protocol tables. It never removes claimed idempotency rows during
 * pruning; those require an explicit, locked reconciliation decision.
 */
export function createDatabaseBackedPublicProtocolMaintenance(
  options: CreateDatabaseBackedPublicProtocolMaintenanceOptions
) {
  if (
    !options ||
    !options.database ||
    typeof options.database.transaction !== 'function'
  ) {
    throw new TypeError('A configured installation database is required.');
  }
  if (typeof options.verifyReconciliation !== 'function') {
    throw new TypeError('An explicit reconciliation verifier is required.');
  }
  const now = options.now ?? (() => new Date());
  const trustedNow = () => asTrustedDate(now(), 'now');

  const prune = async (
    input: PublicProtocolMaintenancePruneInput
  ): Promise<PublicProtocolMaintenancePruneResult> => {
    const at = trustedNow();
    const cutoff = maintenanceCutoff(input.auditBefore, at);
    const limit = maintenanceLimit(input.limit);
    return options.database.transaction(async (transaction) => {
      const rateRows = await (transaction as any)
        .select({ id: publicProtocolRateLimits.id })
        .from(publicProtocolRateLimits)
        .where(lte(publicProtocolRateLimits.windowExpiresAt, at))
        .orderBy(
          asc(publicProtocolRateLimits.windowExpiresAt),
          asc(publicProtocolRateLimits.id)
        )
        .limit(limit)
        .for('update');
      const completedRows = await (transaction as any)
        .select({ id: publicProtocolIdempotencyClaims.id })
        .from(publicProtocolIdempotencyClaims)
        .where(
          and(
            eq(publicProtocolIdempotencyClaims.status, 'completed'),
            lte(publicProtocolIdempotencyClaims.expiresAt, at)
          )
        )
        .orderBy(
          asc(publicProtocolIdempotencyClaims.expiresAt),
          asc(publicProtocolIdempotencyClaims.id)
        )
        .limit(limit)
        .for('update');
      const retryableRows = await (transaction as any)
        .select({
          id: publicProtocolIdempotencyClaims.id,
          status: publicProtocolIdempotencyClaims.status
        })
        .from(publicProtocolIdempotencyClaims)
        .where(
          and(
            eq(publicProtocolIdempotencyClaims.status, 'retryable'),
            lte(publicProtocolIdempotencyClaims.expiresAt, at)
          )
        )
        .orderBy(
          asc(publicProtocolIdempotencyClaims.expiresAt),
          asc(publicProtocolIdempotencyClaims.id)
        )
        .limit(limit)
        .for('update');
      const auditRows = await (transaction as any)
        .select({ id: publicProtocolAuditEvents.id })
        .from(publicProtocolAuditEvents)
        .where(lt(publicProtocolAuditEvents.createdAt, cutoff))
        .orderBy(
          asc(publicProtocolAuditEvents.createdAt),
          asc(publicProtocolAuditEvents.id)
        )
        .limit(limit)
        .for('update');

      const deleteRows = async (
        table: any,
        rows: readonly { readonly id: string }[]
      ) => {
        let deleted = 0;
        for (const row of rows) {
          const result = await transaction
            .delete(table)
            .where(eq(table.id, row.id));
          const count = affectedRowCount(result);
          if (count !== 1)
            throw new Error(
              'A public protocol maintenance deletion lost its locked row.'
            );
          deleted += count;
        }
        return deleted;
      };

      const rateLimitsDeleted = await deleteRows(
        publicProtocolRateLimits,
        rateRows
      );
      const completedIdempotencyDeleted = await deleteRows(
        publicProtocolIdempotencyClaims,
        completedRows
      );
      const retryableIdempotencyDeleted = await deleteRows(
        publicProtocolIdempotencyClaims,
        retryableRows
      );
      const auditEventsDeleted = await deleteRows(
        publicProtocolAuditEvents,
        auditRows
      );
      return {
        rateLimitsDeleted,
        completedIdempotencyDeleted,
        ...(retryableIdempotencyDeleted > 0
          ? { retryableIdempotencyDeleted }
          : {}),
        auditEventsDeleted
      };
    });
  };

  const inspectExpiredClaims = async (
    input: { readonly limit?: number } = {}
  ): Promise<readonly PublicProtocolExpiredClaim[]> => {
    const at = trustedNow();
    const limit = maintenanceLimit(input.limit);
    return options.database.transaction(async (transaction) => {
      const rows = await (transaction as any)
        .select({
          id: publicProtocolIdempotencyClaims.id,
          protocolId: publicProtocolIdempotencyClaims.protocolId,
          correlationId: publicProtocolIdempotencyClaims.correlationId,
          claimedAt: publicProtocolIdempotencyClaims.claimedAt,
          expiresAt: publicProtocolIdempotencyClaims.expiresAt,
          lockVersion: publicProtocolIdempotencyClaims.lockVersion
        })
        .from(publicProtocolIdempotencyClaims)
        .where(
          and(
            eq(publicProtocolIdempotencyClaims.status, 'claimed'),
            lte(publicProtocolIdempotencyClaims.expiresAt, at)
          )
        )
        .orderBy(
          asc(publicProtocolIdempotencyClaims.expiresAt),
          asc(publicProtocolIdempotencyClaims.id)
        )
        .limit(limit);
      return Object.freeze(rows.map(expiredClaimMetadata));
    });
  };

  const reconcileExpiredClaim = async (
    input: PublicProtocolMaintenanceReconcileInput
  ): Promise<PublicProtocolMaintenanceReconcileResult> => {
    if (
      !input ||
      !maintenanceId(input.id) ||
      !Number.isSafeInteger(input.expectedLockVersion) ||
      input.expectedLockVersion < 1
    ) {
      throw new TypeError(
        'The public protocol reconciliation target is invalid.'
      );
    }
    if (!operatorReference(input.operatorReference))
      throw new TypeError('operatorReference is invalid.');
    const at = trustedNow();
    const response =
      input.action === 'complete'
        ? validateStoredResponse(input.response)
        : undefined;
    const newExpiresAt =
      input.action === 'complete'
        ? asTrustedDate(input.expiresAt, 'expiresAt')
        : undefined;
    if (
      newExpiresAt &&
      (newExpiresAt.getTime() <= at.getTime() ||
        newExpiresAt.getTime() >
          at.getTime() + MAX_RECONCILIATION_EXPIRY_SECONDS * 1_000)
    ) {
      throw new TypeError(
        'A reconciled completion expiry must be future and bounded.'
      );
    }
    if (input.action !== 'release' && input.action !== 'complete')
      throw new TypeError('The reconciliation action is invalid.');

    return options.database.transaction(async (transaction) => {
      const [row] = await (transaction as any)
        .select()
        .from(publicProtocolIdempotencyClaims)
        .where(eq(publicProtocolIdempotencyClaims.id, input.id))
        .limit(1)
        .for('update');
      if (!row) throw new Error('The public protocol claim was not found.');
      const claim = expiredClaimMetadata(row);
      if (
        row.status !== 'claimed' ||
        claim.expiresAt.getTime() > at.getTime()
      ) {
        throw new Error(
          'Only expired claimed public protocol entries may be reconciled.'
        );
      }
      if (claim.lockVersion !== input.expectedLockVersion) {
        throw new Error('The public protocol claim lock version is stale.');
      }
      const verified = await options.verifyReconciliation({
        action: input.action,
        claim,
        operatorReference: input.operatorReference,
        ...(response ? { response } : {}),
        ...(newExpiresAt ? { expiresAt: newExpiresAt } : {})
      });
      if (verified !== true)
        throw new Error('The operator reconciliation proof was not accepted.');
      const expected = and(
        eq(publicProtocolIdempotencyClaims.id, input.id),
        eq(publicProtocolIdempotencyClaims.status, 'claimed'),
        eq(
          publicProtocolIdempotencyClaims.lockVersion,
          input.expectedLockVersion
        ),
        lte(publicProtocolIdempotencyClaims.expiresAt, at)
      );
      if (input.action === 'release') {
        const result = await transaction
          .delete(publicProtocolIdempotencyClaims)
          .where(expected);
        if (affectedRowCount(result) !== 1)
          throw new Error('The public protocol claim release lost its lock.');
        return { action: 'released' as const, id: input.id };
      }
      const result = await (transaction as any)
        .update(publicProtocolIdempotencyClaims)
        .set({
          status: 'completed',
          responseStatus: response!.status,
          response: response!.body,
          completedAt: at,
          expiresAt: newExpiresAt,
          lockVersion: input.expectedLockVersion + 1,
          updatedAt: at
        })
        .where(expected);
      if (affectedRowCount(result) !== 1)
        throw new Error('The public protocol claim completion lost its lock.');
      return {
        action: 'completed' as const,
        id: input.id,
        lockVersion: input.expectedLockVersion + 1,
        expiresAt: newExpiresAt!
      };
    });
  };

  return Object.freeze({ prune, inspectExpiredClaims, reconcileExpiredClaim });
}

/**
 * Creates shared, durable ports for the universal public-protocol guard. The
 * caller must provide the installation database, an explicit policy for every
 * mounted protocol, a purpose-separated keyed protector, and the transactional
 * handoff verifier. This constructor intentionally has no in-memory fallback.
 */
export function createDatabaseBackedPublicProtocolGuardPorts(
  options: CreateDatabaseBackedPublicProtocolGuardPortsOptions
): PublicProtocolGuardPorts {
  if (!options || typeof options !== 'object')
    throw new TypeError('Public protocol options are required.');
  if (!options.database || typeof options.database.transaction !== 'function') {
    throw new TypeError('A configured installation database is required.');
  }
  if (
    !options.keyedProtector ||
    typeof options.keyedProtector.digest !== 'function'
  ) {
    throw new TypeError('A purpose-separated keyed protector is required.');
  }
  if (typeof options.durableHandoffVerifier !== 'function') {
    throw new TypeError('An explicit durable handoff verifier is required.');
  }
  const origin = normalizedOrigin(
    options.canonicalOrigin,
    options.allowLoopbackHttpDevelopment === true
  );
  const protectorProbe = 'carlinacms-public-protocol-protector-self-test';
  const protectorDigests = (
    [
      'public-protocol.partition',
      'public-protocol.idempotency-key',
      'public-protocol.claim-token',
      'public-protocol.payload-hash'
    ] as const
  ).map((purpose) => protect(options.keyedProtector, protectorProbe, purpose));
  const repeatedPartitionDigest = protect(
    options.keyedProtector,
    protectorProbe,
    'public-protocol.partition'
  );
  if (repeatedPartitionDigest !== protectorDigests[0]) {
    throw new TypeError(
      'The keyed protector must be deterministic for each purpose.'
    );
  }
  if (new Set(protectorDigests).size !== protectorDigests.length) {
    throw new TypeError(
      'The keyed protector must domain-separate every public-protocol purpose.'
    );
  }
  const policies: Record<string, NormalizedPolicy> = {};
  for (const [protocolId, policy] of Object.entries(options.policies ?? {})) {
    if (!validIdentifier(protocolId, 120))
      throw new TypeError(`Invalid public protocol ID: ${protocolId}.`);
    if (
      !policy ||
      !Number.isInteger(policy.windowSeconds) ||
      policy.windowSeconds < 1 ||
      policy.windowSeconds > MAX_POLICY_WINDOW_SECONDS
    ) {
      throw new TypeError(`Invalid rate-limit window for ${protocolId}.`);
    }
    if (
      !Number.isInteger(policy.maxRequests) ||
      policy.maxRequests < 1 ||
      policy.maxRequests > 1_000_000
    ) {
      throw new TypeError(`Invalid rate-limit count for ${protocolId}.`);
    }
    if (
      !Number.isInteger(policy.idempotencyTtlSeconds) ||
      policy.idempotencyTtlSeconds < 1 ||
      policy.idempotencyTtlSeconds > MAX_POLICY_TTL_SECONDS
    ) {
      throw new TypeError(`Invalid idempotency TTL for ${protocolId}.`);
    }
    const maximum = policy.maxRetryAfterSeconds ?? policy.windowSeconds;
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 86_400) {
      throw new TypeError(`Invalid retry-after bound for ${protocolId}.`);
    }
    policies[protocolId] = Object.freeze({
      windowSeconds: policy.windowSeconds,
      maxRequests: policy.maxRequests,
      idempotencyTtlSeconds: policy.idempotencyTtlSeconds,
      maxRetryAfterSeconds: maximum
    });
  }
  const now = options.now ?? (() => new Date());
  const trustedNow = () => asTrustedDate(now(), 'now');

  const abuseLimiter = {
    check: async (input: {
      readonly protocolId: string;
      readonly partition: string;
      readonly correlationId: string;
    }) => {
      const policy = requirePolicy(policies, input.protocolId);
      if (
        typeof input.partition !== 'string' ||
        input.partition.length === 0 ||
        input.partition.length > 200
      )
        throw new TypeError('partition is invalid.');
      if (!validCorrelationId(input.correlationId))
        throw new TypeError('correlationId is invalid.');
      const partitionHash = protect(
        options.keyedProtector,
        input.partition,
        'public-protocol.partition'
      );
      const at = trustedNow();
      return options.database.transaction(async (transaction) => {
        const id = randomUUID();
        const expiresAt = new Date(at.getTime() + policy.windowSeconds * 1_000);
        await (transaction as any)
          .insert(publicProtocolRateLimits)
          .values({
            id,
            protocolId: input.protocolId,
            partitionHash,
            windowStartedAt: at,
            windowExpiresAt: expiresAt,
            requestCount: 0,
            lockVersion: 1
          })
          .onDuplicateKeyUpdate({
            set: {
              partitionHash: noOpUpdate(publicProtocolRateLimits.partitionHash)
            }
          });
        const [row] = await (transaction as any)
          .select()
          .from(publicProtocolRateLimits)
          .where(
            and(
              eq(publicProtocolRateLimits.protocolId, input.protocolId),
              eq(publicProtocolRateLimits.partitionHash, partitionHash)
            )
          )
          .limit(1)
          .for('update');
        if (!row)
          throw new Error(
            'The public protocol rate-limit row did not persist.'
          );
        const rowExpires = asTrustedDate(
          new Date(row.windowExpiresAt),
          'rate-limit expiry'
        );
        const expired = rowExpires.getTime() <= at.getTime();
        if (expired || Number(row.requestCount) < policy.maxRequests) {
          const startedAt = expired ? at : new Date(row.windowStartedAt);
          const nextExpiresAt = expired ? expiresAt : rowExpires;
          const result = await (transaction as any)
            .update(publicProtocolRateLimits)
            .set({
              windowStartedAt: startedAt,
              windowExpiresAt: nextExpiresAt,
              requestCount: expired ? 1 : Number(row.requestCount) + 1,
              lockVersion: Number(row.lockVersion) + 1,
              updatedAt: at
            })
            .where(
              and(
                eq(publicProtocolRateLimits.id, row.id),
                eq(
                  publicProtocolRateLimits.lockVersion,
                  Number(row.lockVersion)
                )
              )
            );
          if (affectedRowCount(result) !== 1)
            throw new Error(
              'The public protocol rate-limit transition was lost.'
            );
          return { allowed: true as const };
        }
        return {
          allowed: false as const,
          retryAfterSeconds: retryAfterSeconds(
            rowExpires,
            at,
            policy.maxRetryAfterSeconds
          )
        };
      });
    }
  };

  const idempotency = {
    claim: async (input: {
      readonly protocolId: string;
      readonly partition: string;
      readonly key: string;
      readonly payloadHash: string;
    }): Promise<PublicProtocolIdempotencyClaim> => {
      const policy = requirePolicy(policies, input.protocolId);
      if (
        typeof input.partition !== 'string' ||
        input.partition.length === 0 ||
        input.partition.length > 200
      )
        throw new TypeError('partition is invalid.');
      if (!/^[A-Za-z0-9._:-]{8,120}$/.test(input.key))
        throw new TypeError('idempotency key is invalid.');
      if (!/^[a-f0-9]{64}$/.test(input.payloadHash))
        throw new TypeError('payloadHash is invalid.');
      const partitionHash = protect(
        options.keyedProtector,
        input.partition,
        'public-protocol.partition'
      );
      const keyHash = protect(
        options.keyedProtector,
        input.key,
        'public-protocol.idempotency-key'
      );
      const protectedPayloadHash = protect(
        options.keyedProtector,
        input.payloadHash,
        'public-protocol.payload-hash'
      );
      const at = trustedNow();
      return options.database.transaction(async (transaction) => {
        const id = randomUUID();
        const claimToken = randomBytes(32).toString('base64url');
        const claimTokenHash = protect(
          options.keyedProtector,
          claimToken,
          'public-protocol.claim-token'
        );
        const expiresAt = new Date(
          at.getTime() + policy.idempotencyTtlSeconds * 1_000
        );
        await (transaction as any)
          .insert(publicProtocolIdempotencyClaims)
          .values({
            id,
            protocolId: input.protocolId,
            partitionHash,
            keyHash,
            payloadHash: protectedPayloadHash,
            correlationId: randomUUID(),
            status: 'claimed',
            claimTokenHash,
            responseStatus: null,
            response: null,
            receivedAt: at,
            claimedAt: at,
            completedAt: null,
            expiresAt,
            lockVersion: 1
          })
          .onDuplicateKeyUpdate({
            set: {
              keyHash: noOpUpdate(publicProtocolIdempotencyClaims.keyHash)
            }
          });
        const [row] = await (transaction as any)
          .select()
          .from(publicProtocolIdempotencyClaims)
          .where(
            and(
              eq(publicProtocolIdempotencyClaims.protocolId, input.protocolId),
              eq(publicProtocolIdempotencyClaims.partitionHash, partitionHash),
              eq(publicProtocolIdempotencyClaims.keyHash, keyHash)
            )
          )
          .limit(1)
          .for('update');
        if (!row)
          throw new Error(
            'The public protocol idempotency row did not persist.'
          );
        const rowExpires = asTrustedDate(
          new Date(row.expiresAt),
          'idempotency expiry'
        );
        const rowClaimedAt = asTrustedDate(
          new Date(row.claimedAt),
          'claimedAt'
        );
        const receivedAt = canonicalPublicProtocolTimestamp(row.receivedAt);
        if (new Date(receivedAt).getTime() > rowClaimedAt.getTime()) {
          throw new Error(
            'The public protocol idempotency row contains an invalid receipt chronology.'
          );
        }
        const correlationId = String(row.correlationId);
        if (!validCorrelationId(correlationId)) {
          throw new Error(
            'The public protocol idempotency row contains an invalid correlation ID.'
          );
        }
        if (row.id === id)
          return { kind: 'claimed', claimToken, correlationId, receivedAt };
        if (rowExpires.getTime() <= at.getTime()) {
          // A retryable entry has deliberately reached the end of its
          // original workflow window. It is retained only until maintenance
          // prunes it; claiming it here would either violate the expiry
          // invariant or silently extend a retry window.
          if (row.status === 'retryable') {
            if (row.payloadHash !== protectedPayloadHash)
              return { kind: 'conflict', correlationId, receivedAt };
            return { kind: 'in-progress', correlationId, receivedAt };
          }
          const result = await (transaction as any)
            .update(publicProtocolIdempotencyClaims)
            .set({
              payloadHash: protectedPayloadHash,
              status: 'claimed',
              claimTokenHash,
              responseStatus: null,
              response: null,
              claimedAt: at,
              completedAt: null,
              expiresAt,
              lockVersion: Number(row.lockVersion) + 1,
              updatedAt: at
            })
            .where(
              and(
                eq(publicProtocolIdempotencyClaims.id, row.id),
                eq(
                  publicProtocolIdempotencyClaims.lockVersion,
                  Number(row.lockVersion)
                )
              )
            );
          if (affectedRowCount(result) !== 1)
            throw new Error(
              'The public protocol claim reclaim transition was lost.'
            );
          return { kind: 'claimed', claimToken, correlationId, receivedAt };
        }
        if (row.payloadHash !== protectedPayloadHash)
          return { kind: 'conflict', correlationId, receivedAt };
        if (row.status === 'completed')
          return {
            kind: 'replay',
            response: rowResponse(row),
            correlationId,
            receivedAt
          };
        if (row.status === 'retryable') {
          const result = await (transaction as any)
            .update(publicProtocolIdempotencyClaims)
            .set({
              status: 'claimed',
              claimTokenHash,
              claimedAt: at,
              lockVersion: Number(row.lockVersion) + 1,
              updatedAt: at
            })
            .where(
              and(
                eq(publicProtocolIdempotencyClaims.id, row.id),
                eq(publicProtocolIdempotencyClaims.status, 'retryable'),
                eq(
                  publicProtocolIdempotencyClaims.payloadHash,
                  protectedPayloadHash
                ),
                eq(
                  publicProtocolIdempotencyClaims.lockVersion,
                  Number(row.lockVersion)
                ),
                gt(publicProtocolIdempotencyClaims.expiresAt, at)
              )
            );
          if (affectedRowCount(result) !== 1)
            throw new Error(
              'The public protocol retryable claim reacquisition was lost.'
            );
          return { kind: 'claimed', claimToken, correlationId, receivedAt };
        }
        if (row.status === 'claimed')
          return { kind: 'in-progress', correlationId, receivedAt };
        throw new Error(
          'The public protocol idempotency row has an unknown state.'
        );
      });
    },
    releaseForRetry: async (input: {
      readonly claimToken: string;
    }): Promise<void> => {
      if (
        typeof input?.claimToken !== 'string' ||
        input.claimToken.length < 32 ||
        input.claimToken.length > 200
      ) {
        throw new TypeError('claimToken is invalid.');
      }
      const claimTokenHash = protect(
        options.keyedProtector,
        input.claimToken,
        'public-protocol.claim-token'
      );
      const at = trustedNow();
      await options.database.transaction(async (transaction) => {
        const [row] = await (transaction as any)
          .select()
          .from(publicProtocolIdempotencyClaims)
          .where(
            eq(publicProtocolIdempotencyClaims.claimTokenHash, claimTokenHash)
          )
          .limit(1)
          .for('update');
        if (!row || row.claimTokenHash !== claimTokenHash) {
          throw new Error('The public protocol claim token was not found.');
        }
        const expiresAt = asTrustedDate(
          new Date(row.expiresAt),
          'idempotency expiry'
        );
        if (row.status !== 'claimed' || expiresAt.getTime() <= at.getTime()) {
          throw new Error(
            'Only an unexpired claimed public protocol entry may be released for retry.'
          );
        }
        const nextClaimTokenHash = unreachableClaimTokenHash(
          options.keyedProtector,
          claimTokenHash
        );
        const result = await (transaction as any)
          .update(publicProtocolIdempotencyClaims)
          .set({
            status: 'retryable',
            claimTokenHash: nextClaimTokenHash,
            responseStatus: null,
            response: null,
            completedAt: null,
            lockVersion: Number(row.lockVersion) + 1,
            updatedAt: at
          })
          .where(
            and(
              eq(publicProtocolIdempotencyClaims.id, row.id),
              eq(publicProtocolIdempotencyClaims.status, 'claimed'),
              eq(
                publicProtocolIdempotencyClaims.claimTokenHash,
                claimTokenHash
              ),
              eq(
                publicProtocolIdempotencyClaims.lockVersion,
                Number(row.lockVersion)
              ),
              gt(publicProtocolIdempotencyClaims.expiresAt, at)
            )
          );
        if (affectedRowCount(result) !== 1)
          throw new Error(
            'The public protocol retry release transition was lost.'
          );
      });
    },
    complete: async (input: {
      readonly claimToken: string;
      readonly response: PublicProtocolStoredResponse;
    }) => {
      if (
        typeof input.claimToken !== 'string' ||
        input.claimToken.length < 32 ||
        input.claimToken.length > 200
      )
        throw new TypeError('claimToken is invalid.');
      const response = validateStoredResponse(input.response);
      const claimTokenHash = protect(
        options.keyedProtector,
        input.claimToken,
        'public-protocol.claim-token'
      );
      const at = trustedNow();
      await options.database.transaction(async (transaction) => {
        const [row] = await (transaction as any)
          .select()
          .from(publicProtocolIdempotencyClaims)
          .where(
            eq(publicProtocolIdempotencyClaims.claimTokenHash, claimTokenHash)
          )
          .limit(1)
          .for('update');
        if (!row || row.claimTokenHash !== claimTokenHash)
          throw new Error('The public protocol claim token was not found.');
        const expiresAt = asTrustedDate(
          new Date(row.expiresAt),
          'idempotency expiry'
        );
        if (row.status !== 'claimed' || expiresAt.getTime() <= at.getTime())
          throw new Error(
            'The public protocol claim is stale or already completed.'
          );
        const result = await (transaction as any)
          .update(publicProtocolIdempotencyClaims)
          .set({
            status: 'completed',
            responseStatus: response.status,
            response: response.body,
            completedAt: at,
            lockVersion: Number(row.lockVersion) + 1,
            updatedAt: at
          })
          .where(
            and(
              eq(publicProtocolIdempotencyClaims.id, row.id),
              eq(publicProtocolIdempotencyClaims.status, 'claimed'),
              eq(
                publicProtocolIdempotencyClaims.claimTokenHash,
                claimTokenHash
              ),
              gt(publicProtocolIdempotencyClaims.expiresAt, at)
            )
          );
        if (affectedRowCount(result) !== 1) {
          throw new Error('The public protocol claim transition was lost.');
        }
      });
    }
  };

  const audit = {
    write: async (event: PublicProtocolAuditEvent) => {
      requirePolicy(policies, event.protocolId);
      if (
        !validIdentifier(event.protocolId, 120) ||
        !validCorrelationId(event.correlationId) ||
        !auditOutcomes.has(event.outcome)
      ) {
        throw new TypeError('The public protocol audit event is invalid.');
      }
      const facts = safeAuditFacts(event.facts);
      const at = trustedNow();
      await options.database.transaction(async (transaction) => {
        await (transaction as any).insert(publicProtocolAuditEvents).values({
          id: randomUUID(),
          protocolId: event.protocolId,
          correlationId: event.correlationId,
          outcome: event.outcome,
          facts,
          createdAt: at
        });
      });
    }
  };

  return Object.freeze({
    canonicalOrigin: Object.freeze({
      isSameOrigin: (request: Request) => sameCanonicalOrigin(request, origin)
    }),
    abuseLimiter,
    idempotency,
    audit,
    durableHandoff: Object.freeze({
      verify: async (input: {
        readonly proof: PublicProtocolDurableHandoffProof;
        readonly protocolId: string;
        readonly correlationId: string;
      }) => {
        requirePolicy(policies, input.protocolId);
        if (
          !validCorrelationId(input.correlationId) ||
          !input.proof ||
          !validProofId(input.proof.id, 120) ||
          !validIdentifier(input.proof.kind, 120)
        ) {
          throw new TypeError('The durable handoff proof is invalid.');
        }
        const result = await options.durableHandoffVerifier(input);
        if (typeof result !== 'boolean')
          throw new Error(
            'The durable handoff verifier returned a malformed result.'
          );
        return result;
      }
    })
  });
}

export interface PublicProtocolCsrfKey {
  readonly id: string;
  readonly secret: string | Uint8Array;
}

export interface PublicProtocolCsrfOptions {
  readonly activeKey: PublicProtocolCsrfKey;
  readonly verificationKeys?: readonly PublicProtocolCsrfKey[];
  readonly ttlSeconds: number;
  readonly now?: () => Date;
  readonly randomBytes?: (size: number) => Uint8Array;
  readonly cookie?: Partial<PublicProtocolCsrfCookieOptions>;
}

export interface PublicProtocolCsrfCookieOptions {
  readonly name: string;
  readonly path: string;
  readonly secure: boolean;
  readonly httpOnly: boolean;
  readonly sameSite: 'strict' | 'lax';
  readonly maxAge: number;
}

export interface PublicProtocolCsrfProtector {
  issue(): string;
  validate(
    cookieToken: string | undefined,
    submittedToken: string | undefined
  ): boolean;
  cookieOptions(): PublicProtocolCsrfCookieOptions;
}

export interface PublicProtocolBoundCsrfProtector {
  /** The binding is required and is never embedded in the returned token. */
  issue(binding: string): string;
  /** Invalid bindings, tokens, and clock/key state fail closed as `false`. */
  validate(
    binding: string | undefined,
    cookieToken: string | undefined,
    submittedToken: string | undefined
  ): boolean;
  cookieOptions(): PublicProtocolCsrfCookieOptions;
}

export type PublicProtocolCookieHeaderResult =
  | { readonly kind: 'absent' }
  | { readonly kind: 'present'; readonly value: string }
  | { readonly kind: 'malformed' };

const absentCookieHeader: PublicProtocolCookieHeaderResult = Object.freeze({
  kind: 'absent'
});
const malformedCookieHeader: PublicProtocolCookieHeaderResult = Object.freeze({
  kind: 'malformed'
});

function trimCookieWhitespace(value: string): string {
  return value.replace(/^[ \t]+|[ \t]+$/g, '');
}

function validCookiePairName(value: string): boolean {
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(value);
}

function validCookiePairValue(value: string): boolean {
  // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
  return !/[\u0000-\u0020\u0022\u002c\u003b\u005c\u007f-\uffff]/u.test(value);
}

/**
 * Reads exactly one canonical cookie from a raw Cookie header. This is
 * intentionally stricter than a general cookie parser: malformed headers and
 * duplicate target names are not usable for security decisions, and cookie
 * names are compared literally without percent-decoding.
 */
export function readUniquePublicProtocolCookie(
  header: string | null | undefined,
  canonicalName: string
): PublicProtocolCookieHeaderResult {
  if (header === undefined || header === null) return absentCookieHeader;
  if (
    typeof header !== 'string' ||
    !/^[A-Za-z0-9._-]{1,80}$/.test(canonicalName)
  )
    return malformedCookieHeader;
  if (header.length === 0) return absentCookieHeader;
  if (
    Buffer.byteLength(header, 'utf8') > MAX_COOKIE_HEADER_BYTES ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(header) ||
    header.includes(',') ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[^\x09\x20-\x7e]/u.test(header)
  ) {
    return malformedCookieHeader;
  }

  let targetValue: string | undefined;
  for (const rawPart of header.split(';')) {
    const part = trimCookieWhitespace(rawPart);
    if (part.length === 0) return malformedCookieHeader;
    const separator = part.indexOf('=');
    if (separator <= 0) return malformedCookieHeader;
    const name = trimCookieWhitespace(part.slice(0, separator));
    const value = trimCookieWhitespace(part.slice(separator + 1));
    if (
      name.length === 0 ||
      Buffer.byteLength(name, 'utf8') > MAX_COOKIE_NAME_BYTES ||
      !validCookiePairName(name) ||
      Buffer.byteLength(value, 'utf8') > MAX_COOKIE_VALUE_BYTES ||
      !validCookiePairValue(value)
    ) {
      return malformedCookieHeader;
    }
    if (name === canonicalName) {
      if (targetValue !== undefined) return malformedCookieHeader;
      targetValue = value;
    }
  }
  return targetValue === undefined
    ? absentCookieHeader
    : Object.freeze({ kind: 'present' as const, value: targetValue });
}

function csrfSecret(secret: string | Uint8Array): Buffer {
  const value =
    typeof secret === 'string'
      ? Buffer.from(secret, 'utf8')
      : Buffer.from(secret);
  if (value.length < 32)
    throw new TypeError('A CSRF key must contain at least 256 bits.');
  return value;
}

function csrfKeyId(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(value);
}

function csrfKeys(
  options: PublicProtocolCsrfOptions
): ReadonlyMap<string, Buffer> {
  const keyList = [options.activeKey, ...(options.verificationKeys ?? [])];
  if (keyList.length > MAX_CSRF_KEYS)
    throw new TypeError('Too many CSRF verification keys.');
  const keys = new Map<string, Buffer>();
  for (const key of keyList) {
    if (!key || !csrfKeyId(key.id) || keys.has(key.id)) {
      throw new TypeError('CSRF key IDs must be unique and canonical.');
    }
    keys.set(key.id, csrfSecret(key.secret));
  }
  return keys;
}

function csrfCookieOptions(
  options: PublicProtocolCsrfOptions
): PublicProtocolCsrfCookieOptions {
  const cookie: PublicProtocolCsrfCookieOptions = Object.freeze({
    name: options.cookie?.name ?? 'carlinacms_csrf',
    path: options.cookie?.path ?? '/',
    secure: options.cookie?.secure ?? true,
    httpOnly: options.cookie?.httpOnly ?? true,
    sameSite: options.cookie?.sameSite ?? 'strict',
    maxAge: options.cookie?.maxAge ?? options.ttlSeconds
  });
  if (
    !/^[A-Za-z0-9._-]{1,80}$/.test(cookie.name) ||
    !/^\/[A-Za-z0-9._~!$&'()*+=:@%/-]{0,199}$/u.test(cookie.path) ||
    typeof cookie.secure !== 'boolean' ||
    typeof cookie.httpOnly !== 'boolean' ||
    !['strict', 'lax'].includes(cookie.sameSite) ||
    !Number.isInteger(cookie.maxAge) ||
    cookie.maxAge < 1 ||
    cookie.maxAge > options.ttlSeconds
  ) {
    throw new TypeError('CSRF cookie options are invalid.');
  }
  return cookie;
}

function csrfBinding(value: unknown): Buffer | undefined {
  if (
    typeof value !== 'string' ||
    value.length < MIN_CSRF_BINDING_LENGTH ||
    value.length > MAX_CSRF_BINDING_LENGTH ||
    value.trim() !== value ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    return undefined;
  }
  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length < MIN_CSRF_BINDING_BYTES ||
    decoded.length > MAX_CSRF_BINDING_BYTES ||
    decoded.toString('base64url') !== value
  ) {
    return undefined;
  }
  return Buffer.from(value, 'ascii');
}

function requireCsrfBinding(value: unknown): Buffer {
  const binding = csrfBinding(value);
  if (!binding) throw new TypeError('CSRF binding is invalid.');
  return binding;
}

function constantTimeStringEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  const length = Math.max(a.length, b.length);
  const paddedA = Buffer.alloc(length);
  const paddedB = Buffer.alloc(length);
  a.copy(paddedA);
  b.copy(paddedB);
  return a.length === b.length && timingSafeEqual(paddedA, paddedB);
}

function canonicalCsrfPayload(
  version: 'v1' | 'v2',
  keyId: string,
  issued: number,
  expires: number,
  nonce: string
): string {
  return `${version}.${keyId}.${issued}.${expires}.${nonce}`;
}

function csrfSignature(secret: Buffer, payload: string): string {
  return createHmac('sha256', secret)
    .update(payload, 'ascii')
    .digest('base64url');
}

function boundCsrfSignature(
  secret: Buffer,
  payload: string,
  binding: Buffer
): string {
  const framedLength = Buffer.allocUnsafe(4);
  framedLength.writeUInt32BE(binding.length, 0);
  return createHmac('sha256', secret)
    .update('carlinacms.public-protocol.csrf.bound.v2\0', 'ascii')
    .update(payload, 'ascii')
    .update(framedLength)
    .update(binding)
    .digest('base64url');
}

function validCsrfTokenParts(token: string, version: 'v1' | 'v2'): boolean {
  const parts = token.split('.');
  return (
    parts.length === 6 &&
    parts[0] === version &&
    csrfKeyId(parts[1]) &&
    /^\d{1,12}$/.test(parts[2]) &&
    /^\d{1,12}$/.test(parts[3]) &&
    /^[A-Za-z0-9_-]{43}$/.test(parts[4]) &&
    /^[A-Za-z0-9_-]{43}$/.test(parts[5])
  );
}

function csrfTokenTimeIsValid(
  issued: number,
  expires: number,
  now: number,
  ttlSeconds: number
): boolean {
  return (
    Number.isSafeInteger(issued) &&
    Number.isSafeInteger(expires) &&
    expires > issued &&
    expires - issued <= ttlSeconds &&
    issued <= now &&
    expires > now
  );
}

/** Signed, expiring double-submit token utility. It never mutates SvelteKit cookies. */
export function createPublicProtocolCsrfProtector(
  options: PublicProtocolCsrfOptions
): PublicProtocolCsrfProtector {
  if (!options || !options.activeKey || !csrfKeyId(options.activeKey.id))
    throw new TypeError('A valid active CSRF key is required.');
  if (
    !Number.isInteger(options.ttlSeconds) ||
    options.ttlSeconds < 1 ||
    options.ttlSeconds > 86_400
  )
    throw new TypeError('CSRF ttlSeconds is invalid.');
  const keys = csrfKeys(options);
  const now = options.now ?? (() => new Date());
  const random = options.randomBytes ?? ((size: number) => randomBytes(size));
  const cookie = csrfCookieOptions(options);
  return Object.freeze({
    issue: () => {
      const issued = Math.floor(asTrustedDate(now(), 'now').getTime() / 1_000);
      const expires = issued + options.ttlSeconds;
      const nonce = Buffer.from(random(CSRF_NONCE_BYTES));
      if (nonce.length !== CSRF_NONCE_BYTES)
        throw new TypeError('CSRF random provider returned an invalid nonce.');
      const payload = canonicalCsrfPayload(
        'v1',
        options.activeKey.id,
        issued,
        expires,
        nonce.toString('base64url')
      );
      return `${payload}.${csrfSignature(keys.get(options.activeKey.id)!, payload)}`;
    },
    validate: (
      cookieToken: string | undefined,
      submittedToken: string | undefined
    ) => {
      if (
        typeof cookieToken !== 'string' ||
        typeof submittedToken !== 'string' ||
        !constantTimeStringEqual(cookieToken, submittedToken)
      )
        return false;
      if (!validCsrfTokenParts(cookieToken, 'v1')) return false;
      const parts = cookieToken.split('.');
      const issued = Number(parts[2]);
      const expires = Number(parts[3]);
      const at = Math.floor(asTrustedDate(now(), 'now').getTime() / 1_000);
      if (!csrfTokenTimeIsValid(issued, expires, at, options.ttlSeconds))
        return false;
      const secret = keys.get(parts[1]);
      if (!secret) return false;
      const payload = canonicalCsrfPayload(
        'v1',
        parts[1],
        issued,
        expires,
        parts[4]
      );
      const expected = Buffer.from(csrfSignature(secret, payload), 'ascii');
      const actual = Buffer.from(parts[5], 'ascii');
      return (
        expected.length === actual.length && timingSafeEqual(expected, actual)
      );
    },
    cookieOptions: () => cookie
  });
}

/**
 * Creates the pre-session-bound variant of the CSRF protector. Its token
 * format and MAC domain are deliberately separate from the legacy v1 helper.
 * The caller must supply the same canonical, installation-owned binding when
 * issuing and validating a token; the binding itself is only MAC input.
 */
export function createPublicProtocolBoundCsrfProtector(
  options: PublicProtocolCsrfOptions
): PublicProtocolBoundCsrfProtector {
  if (!options || !options.activeKey || !csrfKeyId(options.activeKey.id)) {
    throw new TypeError('A valid active CSRF key is required.');
  }
  if (
    !Number.isInteger(options.ttlSeconds) ||
    options.ttlSeconds < 1 ||
    options.ttlSeconds > 86_400
  ) {
    throw new TypeError('CSRF ttlSeconds is invalid.');
  }
  const keys = csrfKeys(options);
  const now = options.now ?? (() => new Date());
  const random = options.randomBytes ?? ((size: number) => randomBytes(size));
  const cookie = csrfCookieOptions(options);

  return Object.freeze({
    issue: (binding: string) => {
      const canonicalBinding = requireCsrfBinding(binding);
      const issued = Math.floor(asTrustedDate(now(), 'now').getTime() / 1_000);
      const expires = issued + options.ttlSeconds;
      const nonce = Buffer.from(random(CSRF_NONCE_BYTES));
      if (nonce.length !== CSRF_NONCE_BYTES)
        throw new TypeError('CSRF random provider returned an invalid nonce.');
      const payload = canonicalCsrfPayload(
        'v2',
        options.activeKey.id,
        issued,
        expires,
        nonce.toString('base64url')
      );
      return `${payload}.${boundCsrfSignature(keys.get(options.activeKey.id)!, payload, canonicalBinding)}`;
    },
    validate: (
      binding: string | undefined,
      cookieToken: string | undefined,
      submittedToken: string | undefined
    ): boolean => {
      try {
        const canonicalBinding = csrfBinding(binding);
        if (
          !canonicalBinding ||
          typeof cookieToken !== 'string' ||
          typeof submittedToken !== 'string' ||
          cookieToken.length > MAX_CSRF_TOKEN_LENGTH ||
          submittedToken.length > MAX_CSRF_TOKEN_LENGTH ||
          !constantTimeStringEqual(cookieToken, submittedToken) ||
          !validCsrfTokenParts(cookieToken, 'v2')
        ) {
          return false;
        }
        const parts = cookieToken.split('.');
        const issued = Number(parts[2]);
        const expires = Number(parts[3]);
        const at = Math.floor(asTrustedDate(now(), 'now').getTime() / 1_000);
        if (!csrfTokenTimeIsValid(issued, expires, at, options.ttlSeconds))
          return false;
        const secret = keys.get(parts[1]);
        if (!secret) return false;
        const payload = canonicalCsrfPayload(
          'v2',
          parts[1],
          issued,
          expires,
          parts[4]
        );
        const expected = Buffer.from(
          boundCsrfSignature(secret, payload, canonicalBinding),
          'ascii'
        );
        const actual = Buffer.from(parts[5], 'ascii');
        return (
          expected.length === actual.length && timingSafeEqual(expected, actual)
        );
      } catch {
        return false;
      }
    },
    cookieOptions: () => cookie
  });
}
