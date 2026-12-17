import { describe, expect, it } from 'vitest';
import { evaluateDataSubjectCoverage } from '@carlinacms/core/data-subject-retention';
import {
  freezePaymentCollectionRequest,
  freezePaymentCollectionReceiptV2,
  freezePaymentSettlementEvidence,
  isValidPaymentCollectionRequest,
  isValidPaymentCollectionRequestV2,
  isValidPaymentCollectionReceiptV2,
  isValidPaymentCollectionResult,
  isValidPaymentCollectionResultV2,
  isValidPaymentSettlementEvidence,
  normalizePaymentCollectionResult,
  normalizePaymentCollectionRequestV2,
  normalizePaymentCollectionResultV2,
  freezePaymentObligationProvisioningRequest,
  isValidPaymentObligationProvisioningRequest,
  isValidPaymentObligationProvisioningResult,
  normalizePaymentObligationProvisioningResult,
  paymentObligationProvisioningCapability,
  normalizePaymentSettlementConsumerResult,
  paymentCollectionCapability,
  paymentCollectionCapabilityV2,
  paymentSettlementConsumerCapability,
  privateDomainBounds,
  privateDomainCapabilityCatalog,
  type PaymentCollectionContract,
  type PaymentCollectionContractV2,
  type PaymentObligationProvisioningContract,
  type PaymentSettlementConsumerContract
} from '@carlinacms/core/private-domain-capabilities';

const collectionRequest = {
  obligationId: 'obligation-1',
  amountMinor: 12_345,
  currency: 'PLN',
  idempotencyKey: 'collection-1',
  correlationId: 'payment-correlation-1'
} as const;

const collectionRequestV2 = {
  ...collectionRequest,
  collectionDeadlineAt: '2026-08-28T10:10:00.000Z'
} as const;

const settlementEvidence = {
  settlementId: 'settlement-1',
  obligationId: 'obligation-1',
  amountMinor: 12_345,
  currency: 'PLN',
  settledAt: '2026-08-28T10:00:00.000Z',
  idempotencyKey: 'settlement-delivery-1',
  correlationId: 'payment-correlation-1'
} as const;

const obligationProvisioningRequest = {
  ownerReference: 'booking:schedule-1:deposit',
  kind: 'deposit',
  amountMinor: 12_345,
  currency: 'PLN',
  idempotencyKey: 'booking:request-1:deposit',
  ownerRequestHash: 'a'.repeat(64),
  correlationId: 'payment-correlation-1',
  provisioningDeadlineAt: '2026-08-31T00:00:00.000Z',
  dueAt: '2026-09-01T00:00:00.000Z',
  expiresAt: '2026-09-02T00:00:00.000Z'
} as const;

const obligationProof = {
  proofVersion: 'payment-obligation-proof-v1',
  obligationId: 'obligation-1',
  ...obligationProvisioningRequest
} as const;

describe('payment private domain capability contracts', () => {
  it('publishes provider-neutral versioned capabilities and recognizes payment ownership', () => {
    expect(paymentCollectionCapability).toMatchObject({
      id: 'payments.collection',
      version: 1
    });
    expect(paymentCollectionCapabilityV2).toMatchObject({
      id: 'payments.collection',
      version: 2,
      description: expect.stringContaining('authority deadline')
    });
    expect(paymentSettlementConsumerCapability).toMatchObject({
      id: 'payments.settlement-consumer',
      version: 1
    });
    expect(Object.isFrozen(paymentCollectionCapability)).toBe(true);
    expect(Object.isFrozen(paymentCollectionCapabilityV2)).toBe(true);
    expect(Object.isFrozen(paymentSettlementConsumerCapability)).toBe(true);
    expect(privateDomainCapabilityCatalog).toContain(
      paymentCollectionCapability
    );
    expect(privateDomainCapabilityCatalog).toContain(
      paymentCollectionCapabilityV2
    );
    expect(privateDomainCapabilityCatalog).toContain(
      paymentSettlementConsumerCapability
    );

    const coverage = evaluateDataSubjectCoverage(
      ['payments'],
      [
        {
          participantId: 'payments',
          configured: true,
          available: true,
          coveredDataClasses: ['payment'],
          supportedOperations: ['export'],
          blockerCodes: []
        }
      ],
      'export'
    );
    expect(coverage.complete).toBe(true);
    expect(privateDomainBounds.paymentIdCharacters).toBe(36);
    expect(privateDomainBounds.paymentIdempotencyKeyCharacters).toBe(128);
    expect(privateDomainBounds.paymentCurrencyCharacters).toBe(3);
  });

  it('publishes the versioned obligation-provisioning capability and freezes its exact request', async () => {
    expect(paymentObligationProvisioningCapability).toMatchObject({
      id: 'payments.obligation-provisioning',
      version: 1
    });
    expect(Object.isFrozen(paymentObligationProvisioningCapability)).toBe(true);
    expect(privateDomainCapabilityCatalog).toContain(
      paymentObligationProvisioningCapability
    );

    const request = freezePaymentObligationProvisioningRequest(
      obligationProvisioningRequest
    );
    expect(request).toEqual(obligationProvisioningRequest);
    expect(Object.isFrozen(request)).toBe(true);
    expect(isValidPaymentObligationProvisioningRequest(request)).toBe(true);

    const contract: PaymentObligationProvisioningContract = {
      async provisionObligation(received) {
        expect(Object.isFrozen(received)).toBe(true);
        return normalizePaymentObligationProvisioningResult({
          ok: true,
          outcome: 'provisioned',
          proof: {
            proofVersion: 'payment-obligation-proof-v1',
            obligationId: 'obligation-1',
            ...received
          }
        });
      },
      async recoverObligation(received) {
        expect(Object.isFrozen(received)).toBe(true);
        return normalizePaymentObligationProvisioningResult({
          ok: false,
          error: {
            code: 'not-provisioned',
            retryable: false,
            correlationId: received.correlationId
          }
        });
      }
    };
    expect(await contract.recoverObligation(request)).toEqual({
      ok: false,
      error: {
        code: 'not-provisioned',
        retryable: false,
        correlationId: request.correlationId
      }
    });
  });

  it('requires a canonical provisioning deadline and keeps business expiry ordering separate', () => {
    const withoutProvisioningDeadline = {
      ...obligationProvisioningRequest
    } as Record<string, unknown>;
    delete withoutProvisioningDeadline.provisioningDeadlineAt;
    expect(
      isValidPaymentObligationProvisioningRequest(withoutProvisioningDeadline)
    ).toBe(false);
    expect(() =>
      freezePaymentObligationProvisioningRequest(withoutProvisioningDeadline)
    ).toThrow();
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerReference: 'x'.repeat(
          privateDomainBounds.paymentOwnerReferenceCharacters
        ),
        idempotencyKey: 'x'.repeat(
          privateDomainBounds.paymentIdempotencyKeyCharacters
        ),
        amountMinor: Number.MAX_SAFE_INTEGER,
        dueAt: '2026-09-01T00:00:00.000Z',
        expiresAt: '2026-09-01T00:00:00.000Z'
      })
    ).toBe(true);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        provisioningDeadlineAt: '2026-09-03T00:00:00.000Z',
        expiresAt: '2026-09-02T00:00:00.000Z'
      })
    ).toBe(true);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        dueAt: undefined
      })
    ).toBe(true);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        expiresAt: undefined
      })
    ).toBe(true);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerReference: 'x'.repeat(
          privateDomainBounds.paymentOwnerReferenceCharacters + 1
        )
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        idempotencyKey: 'x'.repeat(
          privateDomainBounds.paymentIdempotencyKeyCharacters + 1
        )
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        amountMinor: 0
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        currency: 'pln'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        dueAt: '2026-09-02T00:00:00.000Z',
        expiresAt: '2026-09-01T00:00:00.000Z'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        dueAt: '2026-09-01T00:00:00Z'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        provisioningDeadlineAt: '2026-08-31T00:00:00Z'
      })
    ).toBe(false);
  });

  it('rejects PII-shaped or non-exact requests, accessors, and non-canonical hashes', () => {
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerReference: 'guest@example.com'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerReference: '+48123456789'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerRequestHash: 'A'.repeat(64)
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        ownerRequestHash: 'a'.repeat(63)
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest({
        ...obligationProvisioningRequest,
        extra: 'provider-payload'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningRequest(
        Object.assign(
          { ...obligationProvisioningRequest },
          { [Symbol('provider-payload')]: true }
        )
      )
    ).toBe(false);
    const accessor = { ...obligationProvisioningRequest } as Record<
      string,
      unknown
    >;
    Object.defineProperty(accessor, 'currency', {
      enumerable: true,
      get: () => obligationProvisioningRequest.currency
    });
    expect(isValidPaymentObligationProvisioningRequest(accessor)).toBe(false);
  });

  it('normalizes exact provisioned/replayed proofs and bounded errors without provider fields', () => {
    const provisioned = normalizePaymentObligationProvisioningResult({
      ok: true,
      outcome: 'provisioned',
      proof: obligationProof
    });
    expect(provisioned).toEqual({
      ok: true,
      outcome: 'provisioned',
      proof: obligationProof
    });
    expect(Object.isFrozen(provisioned)).toBe(true);
    if (provisioned.ok) {
      expect(Object.isFrozen(provisioned.proof)).toBe(true);
    }

    const replayed = normalizePaymentObligationProvisioningResult({
      ok: true,
      outcome: 'replayed',
      proof: obligationProof
    });
    expect(replayed.ok).toBe(true);
    expect(isValidPaymentObligationProvisioningResult(replayed)).toBe(true);

    const error = normalizePaymentObligationProvisioningResult({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: obligationProvisioningRequest.correlationId
      }
    });
    expect(error).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: obligationProvisioningRequest.correlationId
      }
    });
    expect(Object.isFrozen(error)).toBe(true);
    if (!error.ok) {
      expect(Object.isFrozen(error.error)).toBe(true);
    }
    expect(
      isValidPaymentObligationProvisioningResult({
        ok: true,
        outcome: 'provisioned',
        proof: { ...obligationProof, providerId: 'secret' }
      })
    ).toBe(false);
    expect(provisioned.ok && provisioned.proof.provisioningDeadlineAt).toBe(
      obligationProvisioningRequest.provisioningDeadlineAt
    );
    const proofWithoutDeadline = { ...obligationProof } as Record<
      string,
      unknown
    >;
    delete proofWithoutDeadline.provisioningDeadlineAt;
    expect(
      isValidPaymentObligationProvisioningResult({
        ok: true,
        outcome: 'provisioned',
        proof: proofWithoutDeadline
      })
    ).toBe(false);
    expect(() =>
      normalizePaymentObligationProvisioningResult({
        ok: true,
        outcome: 'provisioned',
        proof: proofWithoutDeadline
      })
    ).toThrow();
    for (const code of ['expired', 'not-provisioned'] as const) {
      const terminal = normalizePaymentObligationProvisioningResult({
        ok: false,
        error: {
          code,
          retryable: false,
          correlationId: obligationProvisioningRequest.correlationId
        }
      });
      expect(terminal).toEqual({
        ok: false,
        error: {
          code,
          retryable: false,
          correlationId: obligationProvisioningRequest.correlationId
        }
      });
      expect(isValidPaymentObligationProvisioningResult(terminal)).toBe(true);
    }
    expect(
      isValidPaymentObligationProvisioningResult({
        ok: false,
        error: {
          code: 'expired',
          retryable: true,
          correlationId: obligationProvisioningRequest.correlationId
        }
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationProvisioningResult({
        ok: false,
        error: {
          code: 'not-provisioned',
          retryable: true,
          correlationId: obligationProvisioningRequest.correlationId
        }
      })
    ).toBe(false);
    expect(() =>
      normalizePaymentObligationProvisioningResult({
        ok: false,
        error: {
          code: 'invalid-input',
          retryable: false,
          correlationId: obligationProvisioningRequest.correlationId,
          details: 'provider error'
        }
      })
    ).toThrow();
  });

  it('freezes valid collection requests and returns only a hosted action result', async () => {
    const request = freezePaymentCollectionRequest(collectionRequest);
    expect(request).toEqual(collectionRequest);
    expect(request).not.toHaveProperty('collectionDeadlineAt');
    expect(Object.isFrozen(request)).toBe(true);
    expect(isValidPaymentCollectionRequest(request)).toBe(true);

    const provider: PaymentCollectionContract = {
      async initiateCollection(received) {
        expect(Object.isFrozen(received)).toBe(true);
        return normalizePaymentCollectionResult({
          ok: true,
          outcome: 'initiated',
          value: {
            attemptId: 'attempt-1',
            obligationId: received.obligationId,
            amountMinor: received.amountMinor,
            currency: received.currency,
            hostedAction: {
              kind: 'redirect',
              url: 'https://payments.example.test/continue/opaque-action',
              expiresAt: '2026-08-28T10:15:00.000Z'
            },
            correlationId: received.correlationId
          }
        });
      }
    };

    const result = await provider.initiateCollection(request);
    expect(result).toMatchObject({
      ok: true,
      outcome: 'initiated',
      value: {
        attemptId: 'attempt-1',
        obligationId: collectionRequest.obligationId,
        hostedAction: { kind: 'redirect' }
      }
    });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.hostedAction)).toBe(true);
      expect(result.value).not.toHaveProperty('settledAt');
      expect(result.value).not.toHaveProperty('providerPayload');
    }
  });

  it('keeps deadline-aware collection in the explicit v2 contract', async () => {
    const request = normalizePaymentCollectionRequestV2(collectionRequestV2);
    expect(request).toEqual(collectionRequestV2);
    expect(Object.isFrozen(request)).toBe(true);
    expect(isValidPaymentCollectionRequestV2(request)).toBe(true);

    const provider: PaymentCollectionContractV2 = {
      async initiateCollection(received) {
        expect(received.collectionDeadlineAt).toBe(
          collectionRequestV2.collectionDeadlineAt
        );
        return normalizePaymentCollectionResultV2({
          ok: true,
          outcome: 'initiated',
          value: {
            attemptId: 'attempt-v2',
            obligationId: received.obligationId,
            amountMinor: received.amountMinor,
            currency: received.currency,
            collectionDeadlineAt: received.collectionDeadlineAt,
            hostedAction: {
              kind: 'redirect',
              url: 'https://payments.example.test/continue/opaque-action'
            },
            correlationId: received.correlationId
          }
        });
      }
    };

    const result = await provider.initiateCollection(request);
    expect(result).toEqual({
      ok: true,
      outcome: 'initiated',
      value: {
        attemptId: 'attempt-v2',
        obligationId: collectionRequestV2.obligationId,
        amountMinor: collectionRequestV2.amountMinor,
        currency: collectionRequestV2.currency,
        collectionDeadlineAt: collectionRequestV2.collectionDeadlineAt,
        hostedAction: {
          kind: 'redirect',
          url: 'https://payments.example.test/continue/opaque-action'
        },
        correlationId: collectionRequestV2.correlationId
      }
    });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.hostedAction)).toBe(true);
      expect(result.value.collectionDeadlineAt).toBe(
        request.collectionDeadlineAt
      );
    }

    const receipt = {
      attemptId: 'attempt-v2',
      obligationId: 'obligation-1',
      amountMinor: 1,
      currency: 'PLN',
      collectionDeadlineAt: collectionRequestV2.collectionDeadlineAt,
      hostedAction: {
        kind: 'redirect' as const,
        url: 'https://payments.example.test/action'
      },
      correlationId: 'correlation-1'
    };
    expect(isValidPaymentCollectionReceiptV2(receipt)).toBe(true);
    expect(freezePaymentCollectionReceiptV2(receipt)).toEqual(receipt);

    const missingDeadline = { ...collectionRequestV2 } as Record<
      string,
      unknown
    >;
    delete missingDeadline.collectionDeadlineAt;
    expect(isValidPaymentCollectionRequestV2(missingDeadline)).toBe(false);
    expect(() =>
      normalizePaymentCollectionRequestV2(missingDeadline)
    ).toThrow();
    expect(
      isValidPaymentCollectionRequestV2({
        ...collectionRequestV2,
        collectionDeadlineAt: '2026-08-28T10:10:00Z'
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequestV2({
        ...collectionRequestV2,
        collectionDeadlineAt: new Date(collectionRequestV2.collectionDeadlineAt)
      })
    ).toBe(false);

    const missingReceiptDeadline = { ...receipt } as Record<string, unknown>;
    delete missingReceiptDeadline.collectionDeadlineAt;
    expect(isValidPaymentCollectionReceiptV2(missingReceiptDeadline)).toBe(
      false
    );
    expect(
      isValidPaymentCollectionResultV2({
        ok: true,
        outcome: 'initiated',
        value: missingReceiptDeadline
      })
    ).toBe(false);
    expect(() =>
      normalizePaymentCollectionResultV2({
        ok: true,
        outcome: 'initiated',
        value: { ...receipt, collectionDeadlineAt: '2026-08-28T10:10:00Z' }
      })
    ).toThrow();
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        collectionDeadlineAt: collectionRequestV2.collectionDeadlineAt
      })
    ).toBe(false);
  });

  it('rejects unsafe collection request shapes and money values', () => {
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        amountMinor: Number.MAX_SAFE_INTEGER,
        obligationId: 'x'.repeat(privateDomainBounds.paymentIdCharacters),
        idempotencyKey: 'x'.repeat(
          privateDomainBounds.paymentIdempotencyKeyCharacters
        )
      })
    ).toBe(true);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        amountMinor: 0
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        amountMinor: -1
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        amountMinor: 1.5
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        amountMinor: Number.MAX_SAFE_INTEGER + 1
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        obligationId: 'x'.repeat(privateDomainBounds.paymentIdCharacters + 1)
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        currency: 'pln'
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        collectionDeadlineAt: collectionRequestV2.collectionDeadlineAt
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        obligationId: 'guest@example.com'
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        email: 'guest@example.com'
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        secret: 'credential'
      })
    ).toBe(false);
    expect(
      isValidPaymentCollectionRequest({
        ...collectionRequest,
        idempotencyKey: 'x'.repeat(
          privateDomainBounds.paymentIdempotencyKeyCharacters + 1
        )
      })
    ).toBe(false);
    const accessor = { ...collectionRequest } as Record<string, unknown>;
    Object.defineProperty(accessor, 'currency', {
      enumerable: true,
      get: () => collectionRequest.currency
    });
    expect(isValidPaymentCollectionRequest(accessor)).toBe(false);
  });

  it('rejects provider payloads, unsafe redirects, and browser settlement claims', () => {
    expect(() =>
      normalizePaymentCollectionResult({
        ok: true,
        outcome: 'initiated',
        value: {
          attemptId: 'attempt-1',
          obligationId: 'obligation-1',
          amountMinor: 1,
          currency: 'PLN',
          hostedAction: {
            kind: 'redirect',
            url: 'http://payments.example.test/action'
          },
          correlationId: 'correlation-1'
        }
      })
    ).toThrow();
    expect(() =>
      normalizePaymentCollectionResult({
        ok: true,
        outcome: 'initiated',
        value: {
          attemptId: 'attempt-1',
          obligationId: 'obligation-1',
          amountMinor: 1,
          currency: 'PLN',
          hostedAction: {
            kind: 'redirect',
            url: 'https://payments.example.test/action',
            providerSessionId: 'secret'
          },
          correlationId: 'correlation-1'
        }
      })
    ).toThrow();
    expect(() =>
      normalizePaymentCollectionResult({
        ok: true,
        outcome: 'initiated',
        value: {
          attemptId: 'attempt-1',
          obligationId: 'obligation-1',
          amountMinor: 1,
          currency: 'PLN',
          hostedAction: {
            kind: 'redirect',
            url: 'https://payments.example.test/action'
          },
          correlationId: 'correlation-1',
          settledAt: '2026-08-28T10:00:00.000Z'
        }
      })
    ).toThrow();
  });

  it('freezes and idempotently consumes settlement evidence without provider data', async () => {
    const evidence = freezePaymentSettlementEvidence(settlementEvidence);
    expect(Object.isFrozen(evidence)).toBe(true);
    expect(isValidPaymentSettlementEvidence(evidence)).toBe(true);

    const consumer: PaymentSettlementConsumerContract = {
      async consumeSettlement(received) {
        expect(Object.isFrozen(received)).toBe(true);
        return normalizePaymentSettlementConsumerResult({
          ok: true,
          outcome: 'recorded',
          value: received
        });
      }
    };
    const result = await consumer.consumeSettlement(evidence);
    expect(result).toMatchObject({
      ok: true,
      outcome: 'recorded',
      value: settlementEvidence
    });
    expect(Object.isFrozen(result)).toBe(true);
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(result.value).not.toHaveProperty('email');
      expect(result.value).not.toHaveProperty('rawPayload');
    }
  });

  it('rejects unsafe settlement evidence and non-discriminated results', () => {
    const maxId = 'x'.repeat(privateDomainBounds.paymentIdCharacters);
    const maxIdempotencyKey = 'x'.repeat(
      privateDomainBounds.paymentIdempotencyKeyCharacters
    );
    expect(
      isValidPaymentCollectionResult({
        ok: true,
        outcome: 'replayed',
        value: {
          attemptId: maxId,
          obligationId: maxId,
          amountMinor: Number.MAX_SAFE_INTEGER,
          currency: 'PLN',
          hostedAction: {
            kind: 'redirect',
            url: 'https://payments.example.test/action'
          },
          correlationId: 'correlation-1'
        }
      })
    ).toBe(true);
    expect(
      isValidPaymentCollectionResult({
        ok: true,
        outcome: 'replayed',
        value: {
          attemptId: 'attempt-1',
          obligationId: 'obligation-1',
          amountMinor: 0,
          currency: 'PLN',
          hostedAction: {
            kind: 'redirect',
            url: 'https://payments.example.test/action'
          },
          correlationId: 'correlation-1'
        }
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        amountMinor: -1
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        amountMinor: 0
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        amountMinor: Number.MAX_SAFE_INTEGER,
        settlementId: maxId,
        idempotencyKey: maxIdempotencyKey
      })
    ).toBe(true);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        settlementId: `${maxId}x`
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        idempotencyKey: `${maxIdempotencyKey}x`
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        settledAt: '2026-08-28T10:00:00Z'
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        providerEventId: 'provider-secret'
      })
    ).toBe(false);
    expect(
      isValidPaymentSettlementEvidence({
        ...settlementEvidence,
        correlationId: 'contains whitespace'
      })
    ).toBe(false);
    expect(() =>
      normalizePaymentSettlementConsumerResult({
        ok: true,
        outcome: 'recorded',
        value: settlementEvidence,
        providerPayload: {}
      })
    ).toThrow();
    expect(() =>
      normalizePaymentSettlementConsumerResult({
        ok: false,
        error: {
          code: 'unavailable',
          retryable: true,
          correlationId: 'correlation-1',
          details: 'provider error'
        }
      })
    ).toThrow();
  });
});
