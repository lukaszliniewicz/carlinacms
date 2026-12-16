import { randomUUID } from 'node:crypto';
import {
  canonicalCrmMergePlan,
  CRM_MERGE_REVIEW_TTL_MS,
  defaultCrmMergeHashProvider,
  defaultCrmMergeIdFactory,
  defaultCrmMergeTokenProvider,
  type CrmMergeActor,
  type CrmMergeResult,
  type CrmMergeService,
  type CrmMergeServiceOptions
} from './merge-contracts';

const PARTY_ID_MAX = 36;
const REQUEST_ID_MAX = 128;
const HASH_LENGTH = 64;

class CrmMergeInputError extends Error {}

function failure<T>(
  status: 400 | 403 | 404 | 409 | 413 | 503,
  message: string
): CrmMergeResult<T> {
  return { ok: false, status, message };
}

function ok<T>(data: T): CrmMergeResult<T> {
  return { ok: true, status: 200, data };
}

function opaque(value: unknown, field: string, max: number): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > max ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new CrmMergeInputError(`${field} is invalid.`);
  return value;
}

function version(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1)
    throw new CrmMergeInputError(`${field} is invalid.`);
  return Number(value);
}

/** Hash providers are a security boundary, not arbitrary string formatters. */
function sha256Output(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) {
    throw new Error(`${field} must be a lowercase SHA-256 hex digest.`);
  }
  return value;
}

function validActor(actor: CrmMergeActor): void {
  if (!actor || (actor.surface !== 'admin' && actor.surface !== 'mcp'))
    throw new Error('CRM merge actor is invalid.');
  opaque(actor.userId, 'actor', 36);
  opaque(actor.ipAddress, 'ip address', 64);
  if (
    actor.surface === 'admin' &&
    (actor.credentialId !== undefined || actor.operatorAttested !== undefined)
  )
    throw new Error('CRM merge actor is invalid.');
  if (actor.credentialId !== undefined)
    opaque(actor.credentialId, 'API credential id', 36);
  if (actor.operatorAttested !== undefined && actor.operatorAttested !== true)
    throw new Error('CRM merge actor is invalid.');
}

function clockNow(clock: CrmMergeServiceOptions['clock']): Date {
  const value = clock?.now() ?? new Date();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new Error('CRM merge clock is invalid.');
  return value;
}

/** Server-only coordinator. The raw review secret never reaches repository/audit input. */
export function createCrmMergeService(
  options: CrmMergeServiceOptions
): CrmMergeService {
  const clock = options.clock;
  const idFactory = options.idFactory ?? defaultCrmMergeIdFactory;
  const auditFactory = options.auditCorrelationIdFactory ?? {
    next: randomUUID
  };
  const tokenProvider = options.tokenProvider ?? defaultCrmMergeTokenProvider;
  const hashProvider = options.hashProvider ?? defaultCrmMergeHashProvider;
  const ttl = options.reviewTtlMs ?? CRM_MERGE_REVIEW_TTL_MS;

  if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > 60 * 60 * 1000) {
    throw new Error('CRM merge review TTL is invalid.');
  }

  return {
    async preview(input, actor) {
      try {
        validActor(actor);
        const survivorPartyId = opaque(
          input?.survivorPartyId,
          'survivor party id',
          PARTY_ID_MAX
        );
        const loserPartyId = opaque(
          input?.loserPartyId,
          'loser party id',
          PARTY_ID_MAX
        );
        const requestId = opaque(
          input?.requestId,
          'request id',
          REQUEST_ID_MAX
        );
        if (survivorPartyId === loserPartyId)
          return failure(400, 'Choose two distinct CRM parties.');
        const plan = await options.repository.previewPlan({
          survivorPartyId,
          loserPartyId
        });
        if (plan === null)
          return failure(404, 'A CRM party was not found or is not active.');
        if ('outcome' in plan) {
          return plan.outcome === 'limit-exceeded'
            ? failure(
                413,
                'This merge exceeds a CRM record bound. Rectify it before merging.'
              )
            : failure(400, 'These CRM parties cannot be merged.');
        }
        const rawToken = opaque(tokenProvider.next(), 'review token', 256);
        const now = clockNow(clock);
        const expiresAt = new Date(now.getTime() + ttl);
        const auditCorrelationId = opaque(
          auditFactory.next(),
          'audit correlation',
          128
        );
        const planHash = sha256Output(
          hashProvider.hash(canonicalCrmMergePlan(plan)),
          'plan hash'
        );
        const tokenHash = sha256Output(
          hashProvider.hash(rawToken),
          'review token hash'
        );
        const issue = await options.repository.issueReview({
          plan,
          planHash,
          tokenHash,
          requestId,
          actorId: actor.userId,
          ipAddress: actor.ipAddress,
          surface: actor.surface,
          ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
          ...(actor.operatorAttested
            ? { operatorAttested: true as const }
            : {}),
          auditCorrelationId,
          expiresAt,
          now,
          idFactory
        });
        if (issue.outcome === 'duplicate') {
          return failure(
            409,
            'This merge review was already prepared. Start a new review to receive a new confirmation token.'
          );
        }
        return ok({
          survivor: {
            partyId: plan.survivorPartyId,
            expectedVersion: plan.survivorVersion
          },
          loser: {
            partyId: plan.loserPartyId,
            expectedVersion: plan.loserVersion
          },
          plan,
          planHash,
          reviewToken: rawToken,
          expiresAt: expiresAt.toISOString()
        });
      } catch (error) {
        if (error instanceof CrmMergeInputError)
          return failure(400, error.message);
        return failure(503, 'CRM merge preview is temporarily unavailable.');
      }
    },

    async apply(input, actor) {
      try {
        validActor(actor);
        const survivorPartyId = opaque(
          input?.survivorPartyId,
          'survivor party id',
          PARTY_ID_MAX
        );
        const loserPartyId = opaque(
          input?.loserPartyId,
          'loser party id',
          PARTY_ID_MAX
        );
        if (survivorPartyId === loserPartyId)
          return failure(400, 'Choose two distinct CRM parties.');
        const planHash = opaque(input?.planHash, 'plan hash', HASH_LENGTH);
        if (!/^[a-f0-9]{64}$/u.test(planHash))
          return failure(400, 'CRM merge plan is invalid.');
        const reviewToken = opaque(input?.reviewToken, 'review token', 256);
        const requestId = opaque(
          input?.requestId,
          'request id',
          REQUEST_ID_MAX
        );
        const now = clockNow(clock);
        const auditCorrelationId = opaque(
          auditFactory.next(),
          'audit correlation',
          128
        );
        const result = await options.repository.apply({
          survivorPartyId,
          loserPartyId,
          survivorExpectedVersion: version(
            input?.survivorExpectedVersion,
            'survivor version'
          ),
          loserExpectedVersion: version(
            input?.loserExpectedVersion,
            'loser version'
          ),
          planHash,
          reviewTokenHash: sha256Output(
            hashProvider.hash(reviewToken),
            'review token hash'
          ),
          requestId,
          actorId: actor.userId,
          ipAddress: actor.ipAddress,
          surface: actor.surface,
          ...(actor.credentialId ? { credentialId: actor.credentialId } : {}),
          ...(actor.operatorAttested
            ? { operatorAttested: true as const }
            : {}),
          now,
          auditCorrelationId,
          idFactory
        });
        if (result.outcome === 'merged' || result.outcome === 'unchanged')
          return ok(result);
        if (result.outcome === 'conflict')
          return failure(
            409,
            'This merge review is stale, expired, already used, or conflicts with another merge.'
          );
        if (result.outcome === 'invalid')
          return failure(400, 'These CRM parties cannot be merged.');
        if (result.outcome === 'limit-exceeded')
          return failure(
            413,
            'This merge exceeds a CRM record bound. Rectify it before merging.'
          );
        return failure(503, 'CRM merge is temporarily unavailable.');
      } catch (error) {
        if (error instanceof CrmMergeInputError)
          return failure(400, error.message);
        return failure(503, 'CRM merge is temporarily unavailable.');
      }
    }
  };
}
