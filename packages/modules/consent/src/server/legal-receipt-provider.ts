import {
  legalReceiptCapability,
  privateDomainBounds,
  type LegalReceiptContract,
  type LegalReceiptErrorCode,
  type LegalReceiptRequest,
  type LegalReceiptResult,
  type LegalReceiptSnapshot
} from '@carlinacms/core/private-domain-capabilities';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import type {
  ConsentDocumentLocalizationRecord,
  ConsentDocumentReceiptRecord,
  ConsentEvidenceResult,
  ConsentEvidenceService
} from './contracts';

/** Server-only dependencies for the provider-neutral legal-evidence port. */
export interface ConsentLegalReceiptProviderOptions {
  readonly evidenceService: ConsentEvidenceService;
  /** Injectable time source for deterministic callers and tests. */
  readonly clock?: { readonly now: () => Date };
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
const receiptKinds = new Set(['presented', 'acknowledged']);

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

function code(value: unknown, max: number): value is string {
  return opaque(value, max) && /^[a-z][a-z0-9-]*$/u.test(value);
}

function date(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function sameDate(left: Date, right: Date): boolean {
  return left.getTime() === right.getTime();
}

function correlationFor(
  request: Partial<LegalReceiptRequest> | null | undefined
): string {
  return opaque(
    request?.correlationId,
    privateDomainBounds.correlationIdCharacters
  )
    ? request.correlationId
    : 'invalid-input';
}

function error(
  correlationId: string,
  codeValue: LegalReceiptErrorCode
): LegalReceiptResult {
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code: codeValue,
      retryable: codeValue === 'unavailable',
      correlationId
    })
  });
}

function mapEvidenceError<T>(
  result: ConsentEvidenceResult<T>,
  correlationId: string
): LegalReceiptResult {
  if (result.ok) return error(correlationId, 'unavailable');
  const codeValue: LegalReceiptErrorCode =
    result.status === 400
      ? 'invalid-input'
      : result.status === 404
        ? 'not-found'
        : result.status === 409
          ? 'conflict'
          : 'unavailable';
  return error(correlationId, codeValue);
}

function validLocalization(value: ConsentDocumentLocalizationRecord): boolean {
  return (
    opaque(value.id, 36) &&
    opaque(value.versionId, 36) &&
    code(value.documentCode, privateDomainBounds.legalDocumentCodeCharacters) &&
    opaque(
      value.versionLabel,
      privateDomainBounds.legalDocumentVersionLabelCharacters
    ) &&
    opaque(value.locale, privateDomainBounds.legalDocumentLocaleCharacters) &&
    /^[a-f0-9]{64}$/u.test(value.contentHash) &&
    date(value.createdAt) &&
    date(value.updatedAt)
  );
}

function validReceipt(
  value: ConsentDocumentReceiptRecord,
  request: LegalReceiptRequest,
  localization: ConsentDocumentLocalizationRecord
): boolean {
  return (
    opaque(value.id, privateDomainBounds.legalReceiptIdCharacters) &&
    value.id === request.receiptId &&
    opaque(
      value.subjectId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    value.subjectId === request.subjectId &&
    value.documentLocalizationId === localization.id &&
    value.documentCode === localization.documentCode &&
    value.versionLabel === localization.versionLabel &&
    value.locale === localization.locale &&
    value.contentHash === localization.contentHash &&
    value.kind === request.kind &&
    value.channelCode === request.channel &&
    opaque(
      value.requestId,
      privateDomainBounds.legalReceiptRequestIdCharacters
    ) &&
    value.requestId === request.requestId &&
    opaque(value.correlationId, privateDomainBounds.correlationIdCharacters) &&
    value.correlationId === request.correlationId &&
    date(value.occurredAt) &&
    sameDate(value.occurredAt, request.occurredAt) &&
    date(value.createdAt) &&
    value.createdAt.getTime() >= value.occurredAt.getTime()
  );
}

function validStoredReceipt(
  value: ConsentDocumentReceiptRecord,
  request: LegalReceiptRequest
): boolean {
  return (
    opaque(value.id, privateDomainBounds.legalReceiptIdCharacters) &&
    value.id === request.receiptId &&
    opaque(
      value.subjectId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    value.subjectId === request.subjectId &&
    value.documentCode === request.documentCode &&
    value.versionLabel === request.versionLabel &&
    value.locale === request.locale &&
    /^[a-f0-9]{64}$/u.test(value.contentHash) &&
    value.kind === request.kind &&
    value.channelCode === request.channel &&
    opaque(
      value.requestId,
      privateDomainBounds.legalReceiptRequestIdCharacters
    ) &&
    value.requestId === request.requestId &&
    opaque(value.correlationId, privateDomainBounds.correlationIdCharacters) &&
    value.correlationId === request.correlationId &&
    date(value.occurredAt) &&
    sameDate(value.occurredAt, request.occurredAt) &&
    date(value.createdAt) &&
    value.createdAt.getTime() >= value.occurredAt.getTime()
  );
}

function snapshot(
  receipt: ConsentDocumentReceiptRecord,
  request: LegalReceiptRequest
): LegalReceiptSnapshot {
  return Object.freeze({
    receiptId: receipt.id,
    subjectId: receipt.subjectId,
    partyId: request.partyId,
    documentCode: receipt.documentCode,
    versionLabel: receipt.versionLabel,
    locale: receipt.locale,
    contentHash: receipt.contentHash,
    kind: receipt.kind,
    channel: receipt.channelCode,
    requestId: receipt.requestId,
    occurredAt: receipt.occurredAt.toISOString(),
    recordedAt: receipt.createdAt.toISOString(),
    correlationId: receipt.correlationId
  });
}

function validRequest(
  request: LegalReceiptRequest | null | undefined
): request is LegalReceiptRequest {
  return (
    opaque(
      request?.subjectId,
      privateDomainBounds.legalReceiptSubjectIdCharacters
    ) &&
    opaque(
      request?.partyId,
      privateDomainBounds.legalReceiptPartyIdCharacters
    ) &&
    opaque(request?.receiptId, privateDomainBounds.legalReceiptIdCharacters) &&
    code(
      request?.documentCode,
      privateDomainBounds.legalDocumentCodeCharacters
    ) &&
    opaque(
      request?.versionLabel,
      privateDomainBounds.legalDocumentVersionLabelCharacters
    ) &&
    opaque(
      request?.locale,
      privateDomainBounds.legalDocumentLocaleCharacters
    ) &&
    receiptKinds.has(request?.kind ?? '') &&
    channels.has(request?.channel ?? '') &&
    opaque(
      request?.requestId,
      privateDomainBounds.legalReceiptRequestIdCharacters
    ) &&
    opaque(
      request?.correlationId,
      privateDomainBounds.correlationIdCharacters
    ) &&
    date(request?.occurredAt)
  );
}

function createProviderValue(
  options: ConsentLegalReceiptProviderOptions
): LegalReceiptContract {
  const now = options.clock?.now ?? (() => new Date());
  return Object.freeze({
    async recordReceipt(
      request: LegalReceiptRequest
    ): Promise<LegalReceiptResult> {
      const correlationId = correlationFor(request);
      // This check is deliberately before the first subject write. The
      // provider must not turn malformed input into an orphan subject.
      if (!validRequest(request)) return error(correlationId, 'invalid-input');
      const normalizedRequest: LegalReceiptRequest = {
        ...request,
        occurredAt: new Date(request.occurredAt.getTime())
      };
      const currentTime = now();
      if (
        !date(currentTime) ||
        normalizedRequest.occurredAt.getTime() > currentTime.getTime()
      ) {
        return error(correlationId, 'invalid-input');
      }

      try {
        // Replay lookup precedes document publication lookup. Historical
        // evidence remains replayable after an exact version is retired or
        // its catalogue entry is disabled.
        const existing = await options.evidenceService.readDocumentReceipt(
          normalizedRequest.requestId
        );
        if (existing.ok) {
          if (!validStoredReceipt(existing.data, normalizedRequest))
            return error(correlationId, 'conflict');
          const replaySubject = await options.evidenceService.createSubject({
            subjectId: normalizedRequest.subjectId,
            partyId: normalizedRequest.partyId
          });
          if (!replaySubject.ok)
            return mapEvidenceError(replaySubject, correlationId);
          if (!replaySubject.data.partyBound)
            return error(correlationId, 'unavailable');
          return Object.freeze({
            ok: true as const,
            value: snapshot(existing.data, normalizedRequest),
            outcome: 'replayed' as const
          });
        }
        if (existing.status !== 404)
          return mapEvidenceError(existing, correlationId);

        // The occurrence timestamp, rather than wall-clock “now”, pins the
        // exact published version that the caller claims to have presented.
        const published =
          await options.evidenceService.readPublishedDocumentVersion({
            documentCode: normalizedRequest.documentCode as never,
            versionLabel: normalizedRequest.versionLabel,
            locale: normalizedRequest.locale,
            at: normalizedRequest.occurredAt
          });
        if (!published.ok) {
          return mapEvidenceError(published, correlationId);
        }
        if (!validLocalization(published.data))
          return error(correlationId, 'unavailable');

        // Resolve the trusted localized snapshot before creating the subject
        // so an ordinary missing-document request does not leave PII behind.
        // A rare subject orphan after this point is truthful and retention
        // managed if storage fails before the receipt write.
        const subject = await options.evidenceService.createSubject({
          subjectId: normalizedRequest.subjectId,
          partyId: normalizedRequest.partyId
        });
        if (!subject.ok) return mapEvidenceError(subject, correlationId);
        if (!subject.data.partyBound)
          return error(correlationId, 'unavailable');

        const recorded = await options.evidenceService.recordDocumentReceipt({
          id: normalizedRequest.receiptId,
          subjectId: normalizedRequest.subjectId,
          localization: published.data,
          kind: normalizedRequest.kind,
          channelCode: normalizedRequest.channel,
          requestId: normalizedRequest.requestId,
          correlationId: normalizedRequest.correlationId,
          occurredAt: normalizedRequest.occurredAt
        });
        if (!recorded.ok) return mapEvidenceError(recorded, correlationId);
        if (!validReceipt(recorded.data, normalizedRequest, published.data)) {
          return error(correlationId, 'unavailable');
        }
        return Object.freeze({
          ok: true as const,
          value: snapshot(recorded.data, normalizedRequest),
          outcome: recorded.replayed
            ? ('replayed' as const)
            : ('recorded' as const)
        });
      } catch {
        // Provider/DB exceptions are intentionally opaque and retryable. The
        // capability contract must never leak storage or vendor messages.
        return error(correlationId, 'unavailable');
      }
    }
  });
}

export function createConsentLegalReceiptProvider(
  options: ConsentLegalReceiptProviderOptions
): CapabilityProvider<LegalReceiptContract> {
  return Object.freeze({
    capability: legalReceiptCapability,
    value: createProviderValue(options)
  });
}
