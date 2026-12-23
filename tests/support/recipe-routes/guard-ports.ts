import type {
  PublicProtocolAuditEvent,
  PublicProtocolGuardPorts,
  PublicProtocolIdempotencyClaim,
  PublicProtocolStoredResponse
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import type { CreateDatabaseBackedPublicProtocolGuardPortsOptions } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';

/**
 * In-memory replacement for the database-backed public-protocol guard ports.
 *
 * The real factory still runs first, so a route's options are validated
 * exactly as in production and its canonical-origin check and durable
 * handoff verifier stay the real ones. Only the three ports that would write
 * SQL (rate limit, idempotency claims and audit) are swapped for an in-memory
 * store with the database store's semantics: a claim keeps its correlation,
 * payload binding and receipt time for its whole life; a different payload
 * under the same key is a conflict; a completed claim replays; an open one is
 * in progress; a release for retry leaves it `retryable`, and the next request
 * with the same payload reacquires it under a fresh token. Expiry is not
 * modelled.
 *
 * This module must not import a package at runtime: the mocked
 * infrastructure module loads it from inside its factory.
 */

type CreatePorts = (
  options: CreateDatabaseBackedPublicProtocolGuardPortsOptions
) => PublicProtocolGuardPorts;

interface StoredClaim {
  readonly payloadHash: string;
  readonly correlationId: string;
  /** Canonical ISO timestamp, as the database store returns it. */
  readonly receivedAt: string;
  status: 'claimed' | 'completed' | 'retryable';
  claimToken: string;
  response?: PublicProtocolStoredResponse;
}

/** A fixed receipt clock: one second apart, so each claim is distinct. */
const RECEIPT_EPOCH = Date.UTC(2026, 11, 17, 10, 0, 0);

const claims = new Map<string, StoredClaim>();
const limits = new Map<
  string,
  { readonly allowed: boolean; readonly retryAfterSeconds?: number }
>();
let sequence = 0;
let failCreation: Error | undefined;
let failWrites = false;

/** Every options object a route passed to the guard-port factory. */
export const guardPortOptions: CreateDatabaseBackedPublicProtocolGuardPortsOptions[] =
  [];
/** Every redacted audit event the guard wrote. */
export const guardAudit: PublicProtocolAuditEvent[] = [];
/** Every limiter check, in order. */
export const limiterChecks: { protocolId: string; partition: string }[] = [];

export function resetGuardPorts(): void {
  claims.clear();
  limits.clear();
  guardPortOptions.length = 0;
  guardAudit.length = 0;
  limiterChecks.length = 0;
  sequence = 0;
  failCreation = undefined;
  failWrites = false;
}

/**
 * Deny the next and every later request for a protocol until reset. The
 * seconds are what is left of the rate window; like the database limiter, the
 * port reports at most the route policy's `maxRetryAfterSeconds` (its window
 * without one) and never more than a day. Without seconds the port gives no
 * value, which the database limiter never does.
 */
export function rateLimit(
  protocolId: string,
  retryAfterSeconds?: number
): void {
  limits.set(protocolId, {
    allowed: false,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds })
  });
}

/** Make the guard-port factory throw, as a database outage would. */
export function failGuardPortCreation(
  cause = new Error('guard ports unavailable')
): void {
  failCreation = cause;
}

/**
 * Make every later write to an open claim throw, as a database that went away
 * after the claim would. Undo it with `false`.
 */
export function failClaimWrites(fail = true): void {
  failWrites = fail;
}

/** Stored claims, for assertions: key is protocolId|partition|key. */
export function storedClaims(): ReadonlyMap<string, Readonly<StoredClaim>> {
  return claims;
}

export function createInMemoryGuardPorts(
  actual: CreatePorts,
  options: CreateDatabaseBackedPublicProtocolGuardPortsOptions
): PublicProtocolGuardPorts {
  guardPortOptions.push(options);
  if (failCreation) throw failCreation;
  const real = actual(options);
  const byToken = (claimToken: string) =>
    [...claims.values()].find((claim) => claim.claimToken === claimToken);
  return Object.freeze({
    ...real,
    abuseLimiter: Object.freeze({
      check: async (input: {
        readonly protocolId: string;
        readonly partition: string;
      }) => {
        limiterChecks.push({
          protocolId: input.protocolId,
          partition: input.partition
        });
        const limit = limits.get(input.protocolId);
        if (!limit) return { allowed: true };
        if (limit.retryAfterSeconds === undefined) return limit;
        const policy = options.policies[input.protocolId];
        const maximum = policy?.maxRetryAfterSeconds ?? policy?.windowSeconds;
        return {
          allowed: false,
          retryAfterSeconds: Math.min(
            Math.max(1, Math.ceil(limit.retryAfterSeconds)),
            maximum ?? 86_400,
            86_400
          )
        };
      }
    }),
    idempotency: Object.freeze({
      claim: async (input: {
        readonly protocolId: string;
        readonly partition: string;
        readonly key: string;
        readonly payloadHash: string;
      }): Promise<PublicProtocolIdempotencyClaim> => {
        const id = `${input.protocolId}|${input.partition}|${input.key}`;
        const existing = claims.get(id);
        if (!existing) {
          sequence += 1;
          const claim: StoredClaim = {
            payloadHash: input.payloadHash,
            correlationId: `correlation-${sequence}`,
            receivedAt: new Date(
              RECEIPT_EPOCH + sequence * 1_000
            ).toISOString(),
            status: 'claimed',
            claimToken: `claim-${sequence}`
          };
          claims.set(id, claim);
          return {
            kind: 'claimed',
            claimToken: claim.claimToken,
            correlationId: claim.correlationId,
            receivedAt: claim.receivedAt
          };
        }
        const { correlationId, receivedAt } = existing;
        if (existing.payloadHash !== input.payloadHash)
          return { kind: 'conflict', correlationId, receivedAt };
        if (existing.status === 'completed' && existing.response)
          return {
            kind: 'replay',
            response: existing.response,
            correlationId,
            receivedAt
          };
        if (existing.status === 'retryable') {
          existing.status = 'claimed';
          existing.claimToken = `claim-${++sequence}`;
          return {
            kind: 'claimed',
            claimToken: existing.claimToken,
            correlationId,
            receivedAt
          };
        }
        return { kind: 'in-progress', correlationId, receivedAt };
      },
      complete: async (input: {
        readonly claimToken: string;
        readonly response: PublicProtocolStoredResponse;
      }) => {
        if (failWrites) throw new Error('guard ports unavailable');
        const claim = byToken(input.claimToken);
        if (!claim || claim.status !== 'claimed')
          throw new Error('The idempotency claim is not open.');
        claim.status = 'completed';
        claim.response = input.response;
      },
      releaseForRetry: async (input: { readonly claimToken: string }) => {
        if (failWrites) throw new Error('guard ports unavailable');
        const claim = byToken(input.claimToken);
        if (!claim || claim.status !== 'claimed')
          throw new Error('The idempotency claim is not open.');
        // Fence the released worker: its token never completes this claim.
        claim.status = 'retryable';
        claim.claimToken = `released-${++sequence}`;
      }
    }),
    audit: Object.freeze({
      write: (event: PublicProtocolAuditEvent) => {
        guardAudit.push(event);
      }
    })
  });
}

/** The status of every stored claim, in insertion order. */
export function claimStatuses(): StoredClaim['status'][] {
  return [...claims.values()].map((claim) => claim.status);
}
