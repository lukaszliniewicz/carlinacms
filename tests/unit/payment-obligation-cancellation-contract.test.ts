import { describe, expect, it } from 'vitest';
import {
  freezePaymentObligationCancellationRequest,
  freezePaymentObligationCancellationResult,
  isValidPaymentObligationCancellationRequest,
  isValidPaymentObligationCancellationResult,
  normalizePaymentObligationCancellationRequest,
  normalizePaymentObligationCancellationResult,
  paymentObligationCancellationCapability,
  privateDomainCapabilityCatalog,
  type PaymentObligationCancellationProofV1,
  type PaymentObligationCancellationRequest
} from '../../packages/cms-core/src/private-domain-capabilities';

const request: PaymentObligationCancellationRequest = {
  obligationId: 'a1234567-b89c-4def-8123-456789abcdef',
  ownerReference: 'booking:reservation-1:deposit',
  lockVersion: 7,
  idempotencyKey: 'booking:cancel-1',
  correlationId: 'booking-correlation-1'
};

function proof(overrides: Partial<PaymentObligationCancellationProofV1> = {}) {
  return {
    ...request,
    proofVersion: 'payment-obligation-cancellation-proof-v1',
    state: 'cancelled',
    cancelledLockVersion: request.lockVersion + 1,
    ...overrides
  } as const;
}

describe('payment obligation cancellation capability contract', () => {
  it('publishes a versioned capability with an explicit single-obligation boundary', () => {
    expect(paymentObligationCancellationCapability).toMatchObject({
      id: 'payments.obligation-cancellation',
      version: 1,
      description: expect.stringContaining('one payment obligation')
    });
    expect(paymentObligationCancellationCapability.description).toContain(
      'owner-wide collection fence'
    );
    expect(paymentObligationCancellationCapability.description).toContain(
      'refund'
    );
    expect(Object.isFrozen(paymentObligationCancellationCapability)).toBe(true);
    expect(privateDomainCapabilityCatalog).toContain(
      paymentObligationCancellationCapability
    );
  });

  it('validates UUIDv4 identifiers, bounded opaque tokens, and lock versions', () => {
    expect(isValidPaymentObligationCancellationRequest(request)).toBe(true);
    expect(
      isValidPaymentObligationCancellationRequest({
        ...request,
        obligationId: 'A1234567-B89C-4DEF-8123-456789ABCDEF',
        ownerReference: 'A'.repeat(120),
        idempotencyKey: 'B'.repeat(128),
        correlationId: 'C'.repeat(128),
        lockVersion: 2_147_483_646
      })
    ).toBe(true);

    for (const obligationId of [
      'a1234567-b89c-5def-8123-456789abcdef',
      'a1234567-b89c-4def-7123-456789abcdef',
      'not-a-uuid',
      `${request.obligationId}\n`
    ]) {
      expect(
        isValidPaymentObligationCancellationRequest({
          ...request,
          obligationId
        })
      ).toBe(false);
    }
    for (const ownerReference of [
      '',
      ' has-space',
      'has-space ',
      'éclair',
      'A'.repeat(121),
      `${request.ownerReference}\n`
    ]) {
      expect(
        isValidPaymentObligationCancellationRequest({
          ...request,
          ownerReference
        })
      ).toBe(false);
    }
    for (const idempotencyKey of [
      '',
      'contains space',
      'slash/value',
      'A'.repeat(129),
      `${request.idempotencyKey}\n`
    ]) {
      expect(
        isValidPaymentObligationCancellationRequest({
          ...request,
          idempotencyKey
        })
      ).toBe(false);
    }
    for (const correlationId of [
      '',
      'contains space',
      'slash/value',
      'A'.repeat(129),
      `${request.correlationId}\r`
    ]) {
      expect(
        isValidPaymentObligationCancellationRequest({
          ...request,
          correlationId
        })
      ).toBe(false);
    }
    for (const lockVersion of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      2_147_483_647
    ]) {
      expect(
        isValidPaymentObligationCancellationRequest({ ...request, lockVersion })
      ).toBe(false);
    }
    expect(
      isValidPaymentObligationCancellationRequest({
        ...request,
        lockVersion: 1
      })
    ).toBe(true);
  });

  it('rejects non-exact plain data records, hidden fields, accessors, symbols, and hostile proxies', () => {
    expect(
      isValidPaymentObligationCancellationRequest([...Object.values(request)])
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationRequest({
        ...request,
        providerPayload: 'private'
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationRequest(
        Object.assign({ ...request }, { [Symbol('extra')]: true })
      )
    ).toBe(false);

    const hidden = { ...request } as Record<string, unknown>;
    Object.defineProperty(hidden, 'providerPayload', { value: 'private' });
    expect(isValidPaymentObligationCancellationRequest(hidden)).toBe(false);

    const accessor = { ...request } as Record<string, unknown>;
    Object.defineProperty(accessor, 'ownerReference', {
      enumerable: true,
      get: () => request.ownerReference
    });
    expect(isValidPaymentObligationCancellationRequest(accessor)).toBe(false);
    expect(
      isValidPaymentObligationCancellationRequest(
        Object.assign(Object.create({ inherited: true }) as object, request)
      )
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationRequest(
        Object.assign(Object.create(null), request)
      )
    ).toBe(false);

    const hostile = new Proxy(
      { ...request },
      {
        ownKeys: () => {
          throw new Error('hostile proxy');
        }
      }
    );
    expect(isValidPaymentObligationCancellationRequest(hostile)).toBe(false);
    expect(() =>
      normalizePaymentObligationCancellationRequest(hostile)
    ).toThrow(TypeError);
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    expect(isValidPaymentObligationCancellationRequest(revoked.proxy)).toBe(
      false
    );
    expect(() =>
      normalizePaymentObligationCancellationRequest(revoked.proxy)
    ).toThrow(TypeError);
    expect(() =>
      normalizePaymentObligationCancellationRequest({ ...request, extra: true })
    ).toThrow(TypeError);
  });

  it('returns detached frozen request copies without freezing caller data', () => {
    const input = { ...request };
    const normalized = normalizePaymentObligationCancellationRequest(input);
    expect(normalized).toEqual(request);
    expect(normalized).not.toBe(input);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(Object.isFrozen(input)).toBe(false);
    expect(Reflect.set(normalized, 'ownerReference', 'changed')).toBe(false);
    expect(normalized.ownerReference).toBe(request.ownerReference);
    expect(freezePaymentObligationCancellationRequest(input)).not.toBe(input);
  });

  it('validates cancellation proofs, result outcomes, and their internal version relation', () => {
    const cancelled = {
      ok: true,
      outcome: 'cancelled',
      proof: proof()
    } as const;
    const replayed = { ok: true, outcome: 'replayed', proof: proof() } as const;
    expect(isValidPaymentObligationCancellationResult(cancelled)).toBe(true);
    expect(isValidPaymentObligationCancellationResult(replayed)).toBe(true);

    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ proofVersion: 'payment-obligation-proof-v1' as never })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ state: 'active' as never })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ obligationId: 'not-a-uuid' })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ ownerReference: 'invalid reference' })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ idempotencyKey: 'invalid key' })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ correlationId: 'invalid correlation' })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ lockVersion: 0 })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ cancelledLockVersion: request.lockVersion })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        proof: proof({ cancelledLockVersion: request.lockVersion + 2 })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...cancelled,
        outcome: 'pending'
      })
    ).toBe(false);
  });

  it('validates bounded error shapes and requires retryability exactly for unavailable', () => {
    for (const code of ['invalid-input', 'conflict', 'not-found'] as const) {
      expect(
        isValidPaymentObligationCancellationResult({
          ok: false,
          error: {
            code,
            retryable: false,
            correlationId: request.correlationId
          }
        })
      ).toBe(true);
      expect(
        isValidPaymentObligationCancellationResult({
          ok: false,
          error: { code, retryable: true, correlationId: request.correlationId }
        })
      ).toBe(false);
    }
    expect(
      isValidPaymentObligationCancellationResult({
        ok: false,
        error: {
          code: 'unavailable',
          retryable: true,
          correlationId: request.correlationId
        }
      })
    ).toBe(true);
    expect(
      isValidPaymentObligationCancellationResult({
        ok: false,
        error: {
          code: 'unavailable',
          retryable: false,
          correlationId: request.correlationId
        }
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ok: false,
        error: {
          code: 'other',
          retryable: false,
          correlationId: request.correlationId
        }
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ok: false,
        error: {
          code: 'conflict',
          retryable: false,
          correlationId: 'bad correlation'
        }
      })
    ).toBe(false);
  });

  it('recursively rejects non-exact proof and error records and freezes detached result copies', () => {
    const success = { ok: true, outcome: 'cancelled', proof: proof() } as const;
    expect(
      isValidPaymentObligationCancellationResult({
        ...success,
        proof: { ...success.proof, extra: true }
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...success,
        proof: Object.assign({ ...success.proof }, { [Symbol('extra')]: true })
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...success,
        proof: Object.assign(
          Object.create({ inherited: true }) as object,
          success.proof
        )
      })
    ).toBe(false);
    const accessorProof = { ...success.proof } as Record<string, unknown>;
    Object.defineProperty(accessorProof, 'correlationId', {
      enumerable: true,
      get: () => request.correlationId
    });
    expect(
      isValidPaymentObligationCancellationResult({
        ...success,
        proof: accessorProof
      })
    ).toBe(false);

    const errorResult = {
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    } as const;
    expect(
      isValidPaymentObligationCancellationResult({
        ...errorResult,
        error: { ...errorResult.error, providerMessage: 'private' }
      })
    ).toBe(false);
    const hiddenError = { ...errorResult.error } as Record<string, unknown>;
    Object.defineProperty(hiddenError, 'providerMessage', { value: 'private' });
    expect(
      isValidPaymentObligationCancellationResult({
        ...errorResult,
        error: hiddenError
      })
    ).toBe(false);
    expect(
      isValidPaymentObligationCancellationResult({
        ...errorResult,
        error: Object.assign(
          { ...errorResult.error },
          { [Symbol('extra')]: true }
        )
      })
    ).toBe(false);

    const normalizedSuccess =
      normalizePaymentObligationCancellationResult(success);
    expect(normalizedSuccess).toEqual(success);
    expect(Object.isFrozen(normalizedSuccess)).toBe(true);
    expect(
      normalizedSuccess.ok && Object.isFrozen(normalizedSuccess.proof)
    ).toBe(true);
    expect(Object.isFrozen(success)).toBe(false);
    expect(Object.isFrozen(success.proof)).toBe(false);
    expect(
      normalizedSuccess.ok &&
        Reflect.set(normalizedSuccess.proof, 'state', 'active')
    ).toBe(false);
    expect(freezePaymentObligationCancellationResult(success)).not.toBe(
      success
    );

    const normalizedError =
      normalizePaymentObligationCancellationResult(errorResult);
    expect(Object.isFrozen(normalizedError)).toBe(true);
    expect(!normalizedError.ok && Object.isFrozen(normalizedError.error)).toBe(
      true
    );
    expect(Object.isFrozen(errorResult.error)).toBe(false);
    expect(
      !normalizedError.ok &&
        Reflect.set(normalizedError.error, 'code', 'conflict')
    ).toBe(false);
  });
});
