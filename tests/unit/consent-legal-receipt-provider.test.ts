import { describe, expect, it, vi } from 'vitest';
import {
  computeConsentContentHash,
  type ConsentDocumentLocalizationRecord,
  type ConsentDocumentReceiptRecord,
  type ConsentEvidenceService
} from '../../packages/modules/consent/src/server';
import { createConsentLegalReceiptProvider } from '../../packages/modules/consent/src/server/legal-receipt-provider';
import {
  privateDomainBounds,
  type LegalReceiptRequest
} from '../../packages/cms-core/src/private-domain-capabilities';

const occurredAt = new Date('2026-08-24T12:00:00.123Z');
const createdAt = new Date('2026-08-24T12:00:01.456Z');
const referenceNow = new Date('2026-08-24T12:00:01.000Z');
const localization = (() => {
  const value = {
    id: 'localization-terms-pl',
    versionId: 'version-terms-2026',
    documentCode: 'terms' as never,
    versionLabel: '2026-08',
    locale: 'pl',
    title: 'Regulamin',
    bodyHtml: '<p>Treść regulaminu.</p>',
    contentHash: '',
    lockVersion: 1,
    createdAt,
    updatedAt: createdAt
  } satisfies Omit<ConsentDocumentLocalizationRecord, 'contentHash'> & {
    contentHash: string;
  };
  return Object.freeze({
    ...value,
    contentHash: computeConsentContentHash(value)
  });
})();

const request: LegalReceiptRequest = {
  subjectId: 'subject-terms-1',
  partyId: 'party-1',
  receiptId: 'receipt-terms-1',
  documentCode: 'terms',
  versionLabel: '2026-08',
  locale: 'pl',
  kind: 'acknowledged',
  channel: 'web',
  requestId: 'request-terms-1',
  occurredAt,
  correlationId: 'booking-intake-1'
};

function receipt(
  overrides: Partial<ConsentDocumentReceiptRecord> = {}
): ConsentDocumentReceiptRecord {
  return {
    id: request.receiptId,
    subjectId: request.subjectId,
    documentLocalizationId: localization.id,
    documentCode: localization.documentCode,
    versionLabel: localization.versionLabel,
    locale: localization.locale,
    contentHash: localization.contentHash,
    kind: request.kind,
    channelCode: request.channel,
    requestId: request.requestId,
    correlationId: request.correlationId,
    occurredAt,
    createdAt,
    ...overrides
  };
}

function success<T>(data: T, replayed = false) {
  return { ok: true as const, status: 200 as const, data, replayed };
}

function failure(
  status: 400 | 404 | 409 | 503,
  code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable'
) {
  return { ok: false as const, status, code, message: 'opaque test message' };
}

function service(
  overrides: Partial<ConsentEvidenceService> = {}
): ConsentEvidenceService {
  return {
    readDocumentReceipt: vi.fn(async () => failure(404, 'not-found')),
    createSubject: vi.fn<ConsentEvidenceService['createSubject']>(async () =>
      success({
        id: request.subjectId,
        state: 'active',
        partyBound: true,
        lockVersion: 1
      })
    ),
    readPublishedDocument: vi.fn(async () => success(localization)),
    readPublishedDocumentVersion: vi.fn(async () => success(localization)),
    recordDocumentReceipt: vi.fn(async () => success(receipt())),
    bindSubject: vi.fn(async () =>
      success({
        id: request.subjectId,
        state: 'active',
        partyBound: true,
        lockVersion: 1
      })
    ),
    recordPurposeEvent: vi.fn(async () => success({} as never)),
    readPurposeState: vi.fn(async () => success([])),
    ...overrides
  } as ConsentEvidenceService;
}

function providerFor(
  evidenceService: ConsentEvidenceService,
  now = referenceNow
) {
  return createConsentLegalReceiptProvider({
    evidenceService,
    clock: { now: () => new Date(now) }
  });
}

describe('Consent legal-receipt capability provider', () => {
  it('records an exact trusted snapshot and pins document lookup to occurredAt', async () => {
    const evidenceService = service();
    const provider = providerFor(evidenceService);

    const result = await provider.value.recordReceipt(request);

    expect(result).toEqual({
      ok: true,
      outcome: 'recorded',
      value: {
        receiptId: request.receiptId,
        subjectId: request.subjectId,
        partyId: request.partyId,
        documentCode: 'terms',
        versionLabel: '2026-08',
        locale: 'pl',
        contentHash: localization.contentHash,
        kind: 'acknowledged',
        channel: 'web',
        requestId: request.requestId,
        occurredAt: occurredAt.toISOString(),
        recordedAt: createdAt.toISOString(),
        correlationId: request.correlationId
      }
    });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) expect(Object.isFrozen(result.value)).toBe(true);
    expect(evidenceService.readPublishedDocumentVersion).toHaveBeenCalledWith({
      documentCode: request.documentCode,
      versionLabel: request.versionLabel,
      locale: request.locale,
      at: request.occurredAt
    });
    expect(evidenceService.recordPurposeEvent).not.toHaveBeenCalled();
  });

  it('replays the same request tuple without changing the caller snapshot', async () => {
    const evidenceService = service({
      createSubject: vi.fn<ConsentEvidenceService['createSubject']>(async () =>
        success(
          {
            id: request.subjectId,
            state: 'active',
            partyBound: true,
            lockVersion: 1
          },
          true
        )
      ),
      recordDocumentReceipt: vi.fn(async () => success(receipt(), true))
    });
    const result =
      await providerFor(evidenceService).value.recordReceipt(request);

    expect(result.ok && result.outcome).toBe('replayed');
    expect(result.ok && result.value.correlationId).toBe(request.correlationId);
  });

  it('replays stored evidence even when the exact document is no longer published', async () => {
    const evidenceService = service({
      readDocumentReceipt: vi.fn(async () => success(receipt(), false)),
      readPublishedDocumentVersion: vi.fn(async () => failure(404, 'not-found'))
    });
    const result =
      await providerFor(evidenceService).value.recordReceipt(request);

    expect(result.ok && result.outcome).toBe('replayed');
    expect(evidenceService.readPublishedDocumentVersion).not.toHaveBeenCalled();
  });

  it('maps subject/party conflicts, missing documents, changed correlations, and failures to closed errors', async () => {
    const conflict = await providerFor(
      service({ createSubject: vi.fn(async () => failure(409, 'conflict')) })
    ).value.recordReceipt(request);
    expect(conflict).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });

    const missingService = service({
      readPublishedDocumentVersion: vi.fn(async () => failure(404, 'not-found'))
    });
    const missing =
      await providerFor(missingService).value.recordReceipt(request);
    expect(missing).toEqual({
      ok: false,
      error: {
        code: 'not-found',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(missingService.createSubject).not.toHaveBeenCalled();

    const changedCorrelationService = service({
      readDocumentReceipt: vi.fn(async () =>
        success(
          receipt({
            correlationId: 'different-workflow'
          })
        )
      )
    });
    const changedCorrelation = await providerFor(
      changedCorrelationService
    ).value.recordReceipt(request);
    expect(changedCorrelation).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(changedCorrelationService.createSubject).not.toHaveBeenCalled();
    expect(
      changedCorrelationService.recordDocumentReceipt
    ).not.toHaveBeenCalled();

    const unavailable = await providerFor(
      service({
        createSubject: vi.fn(async () => {
          throw new Error('database details must not escape');
        })
      })
    ).value.recordReceipt(request);
    expect(unavailable).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
  });

  it('rejects invalid bounds and dates before any side effect', async () => {
    const evidenceService = service();
    const provider = providerFor(evidenceService);

    const invalidCorrelation = await provider.value.recordReceipt({
      ...request,
      correlationId: 'x'.repeat(129)
    });
    const invalidDate = await provider.value.recordReceipt({
      ...request,
      occurredAt: new Date('invalid')
    });

    expect(invalidCorrelation).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: 'invalid-input'
      }
    });
    expect(invalidDate).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(evidenceService.createSubject).not.toHaveBeenCalled();
    expect(evidenceService.readPublishedDocumentVersion).not.toHaveBeenCalled();
    expect(evidenceService.recordDocumentReceipt).not.toHaveBeenCalled();
  });

  it('rejects every future occurrence before side effects', async () => {
    const evidenceService = service();
    const future = await providerFor(
      evidenceService,
      referenceNow
    ).value.recordReceipt({
      ...request,
      occurredAt: new Date(referenceNow.getTime() + 1)
    });
    expect(future).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: request.correlationId
      }
    });
    expect(evidenceService.readDocumentReceipt).not.toHaveBeenCalled();
  });

  it('fails closed when storage reports a receipt recorded before it occurred', async () => {
    const evidenceService = service({
      recordDocumentReceipt: vi.fn(async () =>
        success(
          receipt({
            createdAt: new Date(occurredAt.getTime() - 1)
          })
        )
      )
    });
    const result =
      await providerFor(evidenceService).value.recordReceipt(request);
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
  });

  it('enforces the Core legal receipt identity bounds at the provider boundary', async () => {
    const cases: Array<Partial<LegalReceiptRequest>> = [
      {
        subjectId: 's'.repeat(
          privateDomainBounds.legalReceiptSubjectIdCharacters + 1
        )
      },
      {
        partyId: 'p'.repeat(
          privateDomainBounds.legalReceiptPartyIdCharacters + 1
        )
      },
      {
        receiptId: 'r'.repeat(privateDomainBounds.legalReceiptIdCharacters + 1)
      }
    ];
    for (const invalid of cases) {
      const evidenceService = service();
      const result = await providerFor(evidenceService).value.recordReceipt({
        ...request,
        ...invalid
      });
      expect(result).toEqual({
        ok: false,
        error: {
          code: 'invalid-input',
          retryable: false,
          correlationId: request.correlationId
        }
      });
      expect(evidenceService.readDocumentReceipt).not.toHaveBeenCalled();
      expect(evidenceService.createSubject).not.toHaveBeenCalled();
    }
  });

  it('does not expose an optional-purpose state or accept a forged stored snapshot', async () => {
    const evidenceService = service({
      recordDocumentReceipt: vi.fn(async () =>
        success(receipt({ correlationId: 'different-trace' }))
      )
    });
    const result =
      await providerFor(evidenceService).value.recordReceipt(request);

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    });
    expect(JSON.stringify(result)).not.toContain('purpose');
  });
});
