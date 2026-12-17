import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  type DataSubjectActionEvidenceV2,
  validateDataSubjectIdentityResolution,
  type DataSubjectExportResultV2,
  type DataSubjectInspectionV2,
  type DataSubjectIdentityResolution,
  type DataSubjectRetentionExecutionContext
} from '@carlinacms/core/data-subject-retention';
import { isTrustedDataSubjectRetentionAuditContextV2 } from '@carlinacms/sveltekit/server/privacy-audit';
import {
  dataSubjectRetentionReviewTokenFromCarrierV2,
  isTrustedDataSubjectRetentionReviewTokenCarrierV2
} from '@carlinacms/sveltekit/server/privacy-review-token';
import type { CrmClock, CrmIdFactory } from './contracts';
import {
  canonicalCrmPrivacyExportRequest,
  canonicalCrmPrivacyAnonymizationRequest,
  CRM_PRIVACY_ANONYMIZATION_OPERATION,
  CRM_PRIVACY_REVIEW_TTL_MS,
  CRM_PRIVACY_TOKEN_MIN,
  CRM_PRIVACY_TOKEN_MAX,
  type CrmPrivacyAuditContext,
  type CrmPrivacyActionRequest,
  type CrmPrivacyActionOperation,
  type CrmPrivacyConfirmExportRequest,
  type CrmPrivacyAnonymizationRequest,
  type CrmPrivacyAnonymizationReviewPreview,
  type CrmPrivacyExportRequest,
  type CrmPrivacyHashProvider,
  type CrmPrivacyResult,
  type CrmPrivacyReviewPreview,
  type CrmPrivacyService,
  type CrmPrivacyServiceOptions,
  type CrmPrivacyTrustedAuditContext,
  type CrmPrivacyTokenProvider
} from './privacy-contracts';

const REQUEST_ID_MAX = privateDomainBounds.retentionRequestIdCharacters;
const MAX_TTL_MS = 60 * 60 * 1000;

class CrmPrivacyInputError extends Error {}

function failure<T>(
  status: 400 | 404 | 409 | 413 | 503,
  code:
    | 'invalid-input'
    | 'not-found'
    | 'conflict'
    | 'limit-exceeded'
    | 'unavailable',
  message: string
): CrmPrivacyResult<T> {
  return { ok: false, status, code, message };
}

function ok<T>(data: T): CrmPrivacyResult<T> {
  return { ok: true, status: 200, data };
}

function mapExportResult(
  value: DataSubjectExportResultV2
): CrmPrivacyResult<DataSubjectExportResultV2> {
  if (value.completed && value.outcome === 'completed') return ok(value);
  if (value.outcome === 'not-found') {
    return failure(404, 'not-found', 'The CRM data subject was not found.');
  }
  if (value.outcome === 'pending' || value.truncated) {
    return failure(
      413,
      'limit-exceeded',
      'The CRM export exceeds its published bound.'
    );
  }
  if (value.outcome === 'blocked') {
    return failure(
      409,
      'conflict',
      'The CRM privacy review is stale, expired, consumed, or mismatched.'
    );
  }
  return failure(
    503,
    'unavailable',
    'CRM privacy export is temporarily unavailable.'
  );
}

function mapActionResult(
  value: DataSubjectActionEvidenceV2
): CrmPrivacyResult<DataSubjectActionEvidenceV2> {
  if (value.completed && value.outcome === 'completed') return ok(value);
  if (value.outcome === 'not-found') {
    return failure(404, 'not-found', 'The CRM data subject was not found.');
  }
  if (value.outcome === 'blocked') {
    return failure(
      409,
      'conflict',
      'The CRM privacy action is stale, mismatched, or unavailable.'
    );
  }
  return failure(
    503,
    'unavailable',
    'CRM privacy action is temporarily unavailable.'
  );
}

function opaque(value: unknown, field: string, max: number): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > max ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new CrmPrivacyInputError(`${field} is invalid.`);
  }
  return value;
}

function reviewToken(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length < CRM_PRIVACY_TOKEN_MIN ||
    !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    throw new CrmPrivacyInputError('review token is invalid.');
  }
  return opaque(value, 'review token', CRM_PRIVACY_TOKEN_MAX);
}

function boundedInteger(
  value: unknown,
  field: string,
  maximum: number
): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < 1 ||
    Number(value) > maximum
  ) {
    throw new CrmPrivacyInputError(`${field} is invalid.`);
  }
  return Number(value);
}

function now(clock: CrmClock | undefined): Date {
  const value = clock?.now() ?? new Date();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('CRM privacy clock is invalid.');
  }
  return value;
}

function validAudit(
  audit: CrmPrivacyTrustedAuditContext
): CrmPrivacyAuditContext {
  if (
    !isTrustedDataSubjectRetentionAuditContextV2(audit) ||
    audit.surface !== 'admin'
  ) {
    throw new CrmPrivacyInputError('CRM privacy audit context is invalid.');
  }
  return {
    surface: audit.surface,
    actorId: opaque(audit.actorId, 'actor', 120),
    auditCorrelationId: opaque(
      audit.auditCorrelationId,
      'audit correlation',
      privateDomainBounds.correlationIdCharacters
    )
  };
}

function validIdentity(value: unknown): DataSubjectIdentityResolution {
  try {
    return validateDataSubjectIdentityResolution(
      value as DataSubjectIdentityResolution
    );
  } catch {
    throw new CrmPrivacyInputError('CRM identity resolution is invalid.');
  }
}

function validExportRequest(
  value: CrmPrivacyExportRequest
): CrmPrivacyExportRequest {
  if (!value || typeof value !== 'object')
    throw new CrmPrivacyInputError('CRM privacy request is invalid.');
  return Object.freeze({
    identityResolution: validIdentity(value.identityResolution),
    requestId: opaque(value.requestId, 'request id', REQUEST_ID_MAX),
    maxRecords: boundedInteger(
      value.maxRecords,
      'max records',
      privateDomainBounds.exportRecords
    ),
    maxBytes: boundedInteger(
      value.maxBytes,
      'max bytes',
      privateDomainBounds.exportMaxBytes
    )
  });
}

function validActionRequest(
  value: DataSubjectRetentionExecutionContext
): CrmPrivacyActionRequest {
  if (!value || typeof value !== 'object') {
    throw new CrmPrivacyInputError('CRM privacy action request is invalid.');
  }
  return Object.freeze({
    identityResolution: validIdentity(value.identityResolution),
    requestId: opaque(value.requestId, 'request id', REQUEST_ID_MAX)
  });
}

function validConfirmRequest(
  value: CrmPrivacyConfirmExportRequest
): CrmPrivacyConfirmExportRequest {
  return Object.freeze({
    ...validExportRequest(value),
    reviewToken: reviewToken(value?.reviewToken)
  });
}

function validAnonymizationRequest(
  value: CrmPrivacyAnonymizationRequest
): CrmPrivacyAnonymizationRequest {
  if (!value || typeof value !== 'object') {
    throw new CrmPrivacyInputError('CRM anonymization request is invalid.');
  }
  const request = Object.freeze({
    identityResolution: validIdentity(value.identityResolution),
    requestId: opaque(value.requestId, 'request id', REQUEST_ID_MAX),
    expectedCanonicalVersion: value.expectedCanonicalVersion,
    retainEvidence: value.retainEvidence
  });
  if (
    request.retainEvidence !== true ||
    (request.expectedCanonicalVersion !== undefined &&
      (request.expectedCanonicalVersion !==
        request.identityResolution.canonicalVersion ||
        !Number.isSafeInteger(request.expectedCanonicalVersion) ||
        request.expectedCanonicalVersion < 1))
  ) {
    throw new CrmPrivacyInputError('CRM anonymization request is invalid.');
  }
  return request;
}

function digest(
  provider: CrmPrivacyHashProvider,
  input: string,
  field: string
): string {
  const output = provider.hash(input);
  if (typeof output !== 'string' || !/^[a-f0-9]{64}$/u.test(output)) {
    throw new Error(`${field} must be a lowercase SHA-256 digest.`);
  }
  return output;
}

function defaultHashProvider(): CrmPrivacyHashProvider {
  return {
    hash(value) {
      return createHash('sha256').update(value).digest('hex');
    }
  };
}

function defaultTokenProvider(): CrmPrivacyTokenProvider {
  return { next: () => randomBytes(32).toString('base64url') };
}

function defaultIdFactory(): CrmIdFactory {
  return { next: randomUUID };
}

function invalidInspection(): DataSubjectInspectionV2 {
  return Object.freeze({
    participantId: 'crm',
    canonicalSubjectId: '',
    canonicalVersion: 0,
    familyCommitment: '',
    correlationId: '',
    available: false,
    subjectExists: false,
    restricted: false,
    legalHold: false,
    blockerCodes: Object.freeze(['validation' as const])
  });
}

export function createCrmPrivacyService(
  options: CrmPrivacyServiceOptions
): CrmPrivacyService {
  const clock = options.clock;
  const idFactory = options.idFactory ?? defaultIdFactory();
  const tokenProvider = options.tokenProvider ?? defaultTokenProvider();
  const hashProvider = options.hashProvider ?? defaultHashProvider();
  const ttl = options.reviewTtlMs ?? CRM_PRIVACY_REVIEW_TTL_MS;
  if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > MAX_TTL_MS) {
    throw new Error('CRM privacy review TTL is invalid.');
  }

  async function performMutation(
    operation: CrmPrivacyActionOperation,
    input: DataSubjectRetentionExecutionContext,
    audit: CrmPrivacyTrustedAuditContext
  ): Promise<CrmPrivacyResult<DataSubjectActionEvidenceV2>> {
    try {
      const request = validActionRequest(input);
      const trustedAudit = validAudit(audit);
      const action =
        operation === 'restrict'
          ? await options.repository.restrict(request, trustedAudit)
          : operation === 'place-legal-hold'
            ? await options.repository.placeLegalHold(request, trustedAudit)
            : await options.repository.releaseLegalHold(request, trustedAudit);
      return mapActionResult(action);
    } catch (error) {
      if (error instanceof CrmPrivacyInputError) {
        return failure(
          400,
          'invalid-input',
          'CRM privacy action input is invalid.'
        );
      }
      return failure(
        503,
        'unavailable',
        'CRM privacy action is temporarily unavailable.'
      );
    }
  }

  return {
    async inspect(identity) {
      try {
        return await options.repository.inspect(validIdentity(identity));
      } catch {
        return invalidInspection();
      }
    },

    async prepareExport(input, audit) {
      try {
        const request = validExportRequest(input);
        const trustedAudit = validAudit(audit);
        const rawToken = reviewToken(tokenProvider.next());
        const current = now(clock);
        const expiresAt = new Date(current.getTime() + ttl);
        const requestHash = digest(
          hashProvider,
          canonicalCrmPrivacyExportRequest(request),
          'CRM privacy request hash'
        );
        const tokenHash = digest(
          hashProvider,
          rawToken,
          'CRM privacy review token hash'
        );
        const outcome = await options.repository.issueReview({
          ...request,
          requestHash,
          tokenHash,
          actorId: trustedAudit.actorId,
          auditCorrelationId: trustedAudit.auditCorrelationId,
          expiresAt,
          now: current,
          idFactory
        });
        if (outcome === 'duplicate' || outcome === 'conflict') {
          return failure(
            409,
            'conflict',
            'This CRM privacy review is no longer available.'
          );
        }
        if (outcome === 'unavailable') {
          return failure(
            503,
            'unavailable',
            'CRM privacy review is temporarily unavailable.'
          );
        }
        return ok<CrmPrivacyReviewPreview>({
          operation: 'export',
          requestId: request.requestId,
          canonicalSubjectId: request.identityResolution.canonicalSubjectId,
          canonicalVersion: request.identityResolution.canonicalVersion,
          familyCommitment: request.identityResolution.familyCommitment,
          maxRecords: request.maxRecords,
          maxBytes: request.maxBytes,
          reviewToken: rawToken,
          expiresAt: expiresAt.toISOString()
        });
      } catch (error) {
        if (error instanceof CrmPrivacyInputError) {
          return failure(
            400,
            'invalid-input',
            'CRM privacy review input is invalid.'
          );
        }
        return failure(
          503,
          'unavailable',
          'CRM privacy review is temporarily unavailable.'
        );
      }
    },

    async confirmExport(input, audit) {
      try {
        const request = validConfirmRequest(input);
        const trustedAudit = validAudit(audit);
        const current = now(clock);
        const requestHash = digest(
          hashProvider,
          canonicalCrmPrivacyExportRequest(request),
          'CRM privacy request hash'
        );
        const tokenHash = digest(
          hashProvider,
          request.reviewToken,
          'CRM privacy review token hash'
        );
        const consumed = await options.repository.consumeReview({
          ...request,
          requestHash,
          tokenHash,
          actorId: trustedAudit.actorId,
          auditCorrelationId: trustedAudit.auditCorrelationId,
          now: current
        });
        if (consumed === 'conflict') {
          return failure(
            409,
            'conflict',
            'The CRM privacy review is stale, expired, consumed, or mismatched.'
          );
        }
        if (consumed === 'unavailable') {
          return failure(
            503,
            'unavailable',
            'CRM privacy export is temporarily unavailable.'
          );
        }
        return mapExportResult(
          await options.repository.export(request, trustedAudit)
        );
      } catch (error) {
        if (error instanceof CrmPrivacyInputError) {
          return failure(
            400,
            'invalid-input',
            'CRM privacy confirmation input is invalid.'
          );
        }
        return failure(
          503,
          'unavailable',
          'CRM privacy export is temporarily unavailable.'
        );
      }
    },

    async prepareAnonymization(input, audit) {
      try {
        const request = validAnonymizationRequest(input);
        const trustedAudit = validAudit(audit);
        const rawToken = reviewToken(tokenProvider.next());
        const current = now(clock);
        const expiresAt = new Date(current.getTime() + ttl);
        const requestHash = digest(
          hashProvider,
          canonicalCrmPrivacyAnonymizationRequest(request),
          'CRM anonymization request hash'
        );
        const tokenHash = digest(
          hashProvider,
          rawToken,
          'CRM anonymization review token hash'
        );
        const outcome = await options.repository.issueAnonymizationReview({
          ...request,
          requestHash,
          tokenHash,
          actorId: trustedAudit.actorId,
          auditCorrelationId: trustedAudit.auditCorrelationId,
          expiresAt,
          now: current,
          idFactory
        });
        if (outcome === 'duplicate' || outcome === 'conflict') {
          return failure(
            409,
            'conflict',
            'This CRM privacy review is no longer available.'
          );
        }
        if (outcome === 'unavailable') {
          return failure(
            503,
            'unavailable',
            'CRM privacy review is temporarily unavailable.'
          );
        }
        return ok<CrmPrivacyAnonymizationReviewPreview>({
          operation: CRM_PRIVACY_ANONYMIZATION_OPERATION,
          requestId: request.requestId,
          canonicalSubjectId: request.identityResolution.canonicalSubjectId,
          canonicalVersion: request.identityResolution.canonicalVersion,
          familyCommitment: request.identityResolution.familyCommitment,
          retainEvidence: true,
          reviewToken: rawToken,
          expiresAt: expiresAt.toISOString()
        });
      } catch (error) {
        if (error instanceof CrmPrivacyInputError) {
          return failure(
            400,
            'invalid-input',
            'CRM anonymization review input is invalid.'
          );
        }
        return failure(
          503,
          'unavailable',
          'CRM privacy review is temporarily unavailable.'
        );
      }
    },

    async confirmAnonymization(input, audit, reviewTokenCarrier) {
      try {
        const request = validAnonymizationRequest(input);
        const trustedAudit = validAudit(audit);
        if (
          !isTrustedDataSubjectRetentionReviewTokenCarrierV2(
            reviewTokenCarrier
          ) ||
          reviewTokenCarrier.operation !==
            CRM_PRIVACY_ANONYMIZATION_OPERATION ||
          reviewTokenCarrier.requestId !== request.requestId
        ) {
          throw new CrmPrivacyInputError(
            'CRM anonymization review token carrier is invalid.'
          );
        }
        const rawToken =
          dataSubjectRetentionReviewTokenFromCarrierV2(reviewTokenCarrier);
        if (!rawToken) {
          throw new CrmPrivacyInputError(
            'CRM anonymization review token carrier is invalid.'
          );
        }
        return mapActionResult(
          await options.repository.anonymize(request, trustedAudit, rawToken)
        );
      } catch (error) {
        if (error instanceof CrmPrivacyInputError) {
          return failure(
            400,
            'invalid-input',
            'CRM anonymization confirmation input is invalid.'
          );
        }
        return failure(
          503,
          'unavailable',
          'CRM anonymization is temporarily unavailable.'
        );
      }
    },

    async restrict(input, audit) {
      return performMutation('restrict', input, audit);
    },

    async placeLegalHold(input, audit) {
      return performMutation('place-legal-hold', input, audit);
    },

    async releaseLegalHold(input, audit) {
      return performMutation('release-legal-hold', input, audit);
    }
  };
}
