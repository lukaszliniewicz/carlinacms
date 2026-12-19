import {
  computeConsentContentHash,
  type ConsentDocumentLocalizationRecord,
  type ConsentEvidenceRepository,
  type ConsentEvidenceResult,
  type ConsentEvidenceService,
  type ConsentEvidenceServiceOptions,
  type ConsentSubjectProjection,
  type ConsentSubjectRecord,
  type ConsentWriteOutcome
} from './contracts';

const INVALID = 'Consent evidence request is invalid.';
const NOT_FOUND = 'Consent evidence was not found.';
const CONFLICT = 'Consent evidence request conflicts with current state.';
const CHANGED =
  'Consent evidence record changed after it was read. Read it again before retrying.';
const UNAVAILABLE = 'Consent evidence storage is unavailable.';

function opaque(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function code(value: unknown, max = 128): value is string {
  return opaque(value, max) && /^[a-z][a-z0-9-]*$/u.test(value);
}

function date(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function hash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function html(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 1_000_000 &&
    !value.includes('\u0000')
  );
}

const channels = new Set([
  'web',
  'admin',
  'api',
  'email',
  'sms',
  'system',
  'import'
]);

function localization(
  value: unknown
): value is ConsentDocumentLocalizationRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as ConsentDocumentLocalizationRecord;
  return (
    opaque(item.id, 36) &&
    opaque(item.versionId, 36) &&
    code(item.documentCode) &&
    opaque(item.versionLabel, 64) &&
    opaque(item.locale, 35) &&
    opaque(item.title, 255) &&
    // Legal prose is content, not an identifier: line breaks and tabs are
    // legitimate and participate in the immutable content hash.
    html(item.bodyHtml) &&
    hash(item.contentHash) &&
    Number.isSafeInteger(item.lockVersion) &&
    item.lockVersion > 0 &&
    date(item.createdAt) &&
    date(item.updatedAt) &&
    computeConsentContentHash(item) === item.contentHash
  );
}

function safeSubject(value: ConsentSubjectRecord): ConsentSubjectProjection {
  return Object.freeze({
    id: value.id,
    state: value.state,
    partyBound: value.partyId !== null && value.partyId !== undefined,
    lockVersion: value.lockVersion
  });
}

function invalid<T>(): ConsentEvidenceResult<T> {
  return { ok: false, status: 400, code: 'invalid-input', message: INVALID };
}

function unavailable<T>(): ConsentEvidenceResult<T> {
  return { ok: false, status: 503, code: 'unavailable', message: UNAVAILABLE };
}

function result<T>(
  outcome: ConsentWriteOutcome,
  value: T | undefined
): ConsentEvidenceResult<T> {
  if (
    (outcome === 'created' || outcome === 'replayed') &&
    value !== undefined
  ) {
    return {
      ok: true,
      status: 200,
      data: value,
      replayed: outcome === 'replayed'
    };
  }
  if (outcome === 'not-found') {
    return { ok: false, status: 404, code: 'not-found', message: NOT_FOUND };
  }
  if (outcome === 'unavailable') return unavailable();
  if (outcome === 'changed') {
    return {
      ok: false,
      status: 409,
      code: 'consent.changed_elsewhere',
      message: CHANGED
    };
  }
  return { ok: false, status: 409, code: 'conflict', message: CONFLICT };
}

async function safe<T>(
  operation: () => Promise<ConsentEvidenceResult<T>>
): Promise<ConsentEvidenceResult<T>> {
  try {
    return await operation();
  } catch {
    return unavailable();
  }
}

export function createConsentEvidenceService(
  options: ConsentEvidenceServiceOptions
): ConsentEvidenceService {
  const repository: ConsentEvidenceRepository = options.repository;
  const service: ConsentEvidenceService = {
    readDocumentReceipt(requestId) {
      if (!opaque(requestId, 128)) return Promise.resolve(invalid());
      return safe(async () => {
        const value = await repository.readDocumentReceipt(requestId);
        return value
          ? { ok: true, status: 200, data: value, replayed: false }
          : { ok: false, status: 404, code: 'not-found', message: NOT_FOUND };
      });
    },

    readPublishedDocument(request) {
      if (!code(request?.documentCode) || !opaque(request?.locale, 35)) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const current = options.clock?.now() ?? new Date();
        if (!date(current)) return unavailable();
        const value = await repository.readPublishedDocument({
          ...request,
          at: current
        });
        return value
          ? { ok: true, status: 200, data: value, replayed: false }
          : { ok: false, status: 404, code: 'not-found', message: NOT_FOUND };
      });
    },

    readPublishedDocumentVersion(request) {
      if (
        !code(request?.documentCode) ||
        !opaque(request?.versionLabel, 64) ||
        !opaque(request?.locale, 35) ||
        (request?.at !== undefined && !date(request.at))
      ) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const current = request.at ?? options.clock?.now() ?? new Date();
        if (!date(current)) return unavailable();
        const value = await repository.readPublishedDocumentVersion({
          ...request,
          at: current
        });
        if (!value) {
          return {
            ok: false,
            status: 404,
            code: 'not-found',
            message: NOT_FOUND
          };
        }
        // The repository is a storage boundary. Recompute the canonical hash
        // here as well so a corrupt row can never become legal-document output.
        if (
          !localization(value) ||
          value.documentCode !== request.documentCode ||
          value.versionLabel !== request.versionLabel ||
          value.locale !== request.locale
        ) {
          return unavailable();
        }
        return { ok: true, status: 200, data: value, replayed: false };
      });
    },

    createSubject(request) {
      const hasParty = opaque(request?.partyId, 120);
      const token = request?.protectedToken;
      const hasToken =
        token !== undefined &&
        hash(token.tokenHash) &&
        opaque(token.tokenKeyId, 64);
      if (!opaque(request?.subjectId, 36) || hasParty === hasToken) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const created = await repository.createSubject(request);
        return result(
          created.outcome,
          created.subject ? safeSubject(created.subject) : undefined
        );
      });
    },

    bindSubject(request) {
      if (
        !opaque(request?.subjectId, 36) ||
        !opaque(request?.partyId, 120) ||
        !Number.isSafeInteger(request?.expectedLockVersion) ||
        request.expectedLockVersion < 1
      ) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const bound = await repository.bindSubject(request);
        return result(
          bound.outcome,
          bound.subject ? safeSubject(bound.subject) : undefined
        );
      });
    },

    recordDocumentReceipt(request) {
      if (
        !opaque(request?.id, 36) ||
        !opaque(request?.subjectId, 36) ||
        !localization(request?.localization) ||
        !['presented', 'acknowledged'].includes(request?.kind) ||
        !channels.has(request?.channelCode) ||
        !opaque(request?.requestId, 128) ||
        !opaque(request?.correlationId, 128) ||
        !date(request?.occurredAt)
      ) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const recorded = await repository.recordDocumentReceipt(request);
        return result(recorded.outcome, recorded.receipt);
      });
    },

    recordPurposeEvent(request) {
      if (
        !opaque(request?.id, 36) ||
        !opaque(request?.subjectId, 36) ||
        !opaque(request?.purposeId, 36) ||
        !['granted', 'withdrawn'].includes(request?.action) ||
        !channels.has(request?.channelCode) ||
        !opaque(request?.requestId, 128) ||
        !date(request?.occurredAt) ||
        (request.notice != null && !localization(request.notice)) ||
        (request.action === 'granted' && request.notice == null)
      ) {
        return Promise.resolve(invalid());
      }
      return safe(async () => {
        const recorded = await repository.recordPurposeEvent(request);
        return result(recorded.outcome, recorded.event);
      });
    },

    readPurposeState(subjectId) {
      if (!opaque(subjectId, 36)) return Promise.resolve(invalid());
      return safe(async () => {
        const state = await repository.readPurposeState(subjectId);
        return state === null
          ? { ok: false, status: 404, code: 'not-found', message: NOT_FOUND }
          : { ok: true, status: 200, data: state, replayed: false };
      });
    }
  };
  return Object.freeze(service);
}
