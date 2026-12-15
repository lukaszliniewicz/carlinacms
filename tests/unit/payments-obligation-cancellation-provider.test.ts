import { describe, expect, it, vi } from 'vitest';
import {
  paymentObligationCancellationCapability,
  type PaymentObligationCancellationRequest
} from '@carlinacms/core/private-domain-capabilities';
import { createCapabilityContainer } from '@carlinacms/sveltekit/server/capabilities';
import { createPaymentsObligationCancellationProvider } from '../../packages/modules/payments/src/server/obligation-cancellation';
import type { createPaymentsService } from '../../packages/modules/payments/src/server/service';

type Service = Pick<
  ReturnType<typeof createPaymentsService>,
  'cancelObligation'
>;
const request: PaymentObligationCancellationRequest = {
  obligationId: '11111111-1111-4111-8111-111111111111',
  ownerReference: 'booking:schedule-1:deposit',
  lockVersion: 2,
  idempotencyKey: 'booking:cancel-1',
  correlationId: 'booking:correlation-1'
};
const systemActorId = 'booking-cancellation-bridge';

function success(replayed = false) {
  return {
    ok: true as const,
    status: 200 as const,
    replayed,
    data: {
      kind: replayed ? ('replay' as const) : ('applied' as const),
      obligation: {
        id: request.obligationId,
        ownerReference: request.ownerReference,
        state: 'cancelled' as const,
        lockVersion: 3,
        kind: 'deposit' as const,
        currency: 'PLN',
        amountMinor: 1000,
        settledMinor: 500,
        refundedMinor: 0
      }
    }
  };
}

function fixture() {
  const cancelObligation = vi
    .fn<Service['cancelObligation']>()
    .mockResolvedValue(success());
  const provider = createPaymentsObligationCancellationProvider({
    service: { cancelObligation },
    systemActorId
  });
  return { cancelObligation, provider };
}

describe('Payments obligation cancellation capability provider', () => {
  it('uses the registered versioned capability and exact trusted service input', async () => {
    const { cancelObligation, provider } = fixture();
    const container = createCapabilityContainer();
    container.register(paymentObligationCancellationCapability, {
      capability: paymentObligationCancellationCapability,
      value: provider
    });
    const resolved = container.resolve(paymentObligationCancellationCapability);
    expect(resolved).toBe(provider);
    const result = await provider.cancelObligation(request);
    expect(cancelObligation).toHaveBeenCalledExactlyOnceWith(
      {
        obligationId: request.obligationId,
        ownerReference: request.ownerReference,
        lockVersion: request.lockVersion,
        requestId: request.idempotencyKey,
        correlationId: request.correlationId
      },
      { surface: 'system', systemActorId }
    );
    expect(result).toEqual({
      ok: true,
      outcome: 'cancelled',
      proof: {
        ...request,
        proofVersion: 'payment-obligation-cancellation-proof-v1',
        state: 'cancelled',
        cancelledLockVersion: 3
      }
    });
    expect(Object.isFrozen(provider)).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(cancelObligation.mock.calls[0]?.[1])).toBe(true);
    if (!result.ok) throw new Error('Expected proof');
    expect(Object.isFrozen(result.proof)).toBe(true);
    expect(JSON.stringify(result)).not.toContain('settledMinor');
    cancelObligation.mockResolvedValue(success(true));
    await expect(provider.cancelObligation(request)).resolves.toEqual({
      ...result,
      outcome: 'replayed'
    });
  });

  it('preserves the original cancellation proof when refunds advance the current row', async () => {
    const { cancelObligation, provider } = fixture();
    const original = await provider.cancelObligation(request);
    const replay = success(true);
    replay.data.obligation.lockVersion = 5;
    replay.data.obligation.refundedMinor = 200;
    cancelObligation.mockResolvedValue(replay);
    await expect(provider.cancelObligation(request)).resolves.toEqual({
      ...original,
      outcome: 'replayed'
    });
    for (const lockVersion of [2, 3.5, NaN, 2_147_483_648]) {
      cancelObligation.mockResolvedValue({
        ...replay,
        data: {
          ...replay.data,
          obligation: { ...replay.data.obligation, lockVersion }
        }
      });
      await expect(provider.cancelObligation(request)).resolves.toMatchObject({
        ok: false,
        error: { code: 'unavailable' }
      });
    }
  });

  it('rejects untrusted request fields and accessors before invoking the service', async () => {
    const { cancelObligation, provider } = fixture();
    const getter = vi.fn(() => request.correlationId);
    const accessor = Object.defineProperty({ ...request }, 'correlationId', {
      get: getter
    });
    for (const invalid of [
      { ...request, actor: { surface: 'admin', actorId: 'spoof' } },
      { ...request, ownerReference: 'private@example.test' },
      { ...request, lockVersion: 0 },
      { ...request, lockVersion: 2_147_483_647 },
      accessor,
      null,
      new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error('secret');
          }
        }
      )
    ]) {
      await expect(
        provider.cancelObligation(
          invalid as PaymentObligationCancellationRequest
        )
      ).resolves.toEqual({
        ok: false,
        error: {
          code: 'invalid-input',
          retryable: false,
          correlationId: 'invalid-input'
        }
      });
    }
    expect(getter).not.toHaveBeenCalled();
    expect(cancelObligation).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid-input', 400],
    ['conflict', 409],
    ['not-found', 404],
    ['unavailable', 503]
  ] as const)(
    'maps %s without exposing service diagnostics',
    async (code, status) => {
      const { cancelObligation, provider } = fixture();
      cancelObligation.mockResolvedValue({
        ok: false,
        code,
        status,
        message: 'private diagnostic'
      });
      await expect(provider.cancelObligation(request)).resolves.toEqual({
        ok: false,
        error: {
          code,
          retryable: code === 'unavailable',
          correlationId: request.correlationId
        }
      });
    }
  );

  it('fails closed on exceptions and inconsistent service success evidence', async () => {
    const { cancelObligation, provider } = fixture();
    const original = success();
    const changed = [
      { ...original, status: 201 },
      { ...original, replayed: true },
      { ...original, replayed: undefined },
      null,
      ...[
        { id: '22222222-2222-4222-8222-222222222222' },
        { ownerReference: 'different-owner' },
        { state: 'open' },
        { lockVersion: 4 }
      ].map((patch) => ({
        ...original,
        data: {
          ...original.data,
          obligation: { ...original.data.obligation, ...patch }
        }
      }))
    ];
    const expected = {
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: request.correlationId
      }
    };
    for (const value of changed) {
      cancelObligation.mockResolvedValue(
        value as Awaited<ReturnType<Service['cancelObligation']>>
      );
      await expect(provider.cancelObligation(request)).resolves.toEqual(
        expected
      );
    }
    cancelObligation.mockRejectedValue(new Error('provider secret'));
    await expect(provider.cancelObligation(request)).resolves.toEqual(expected);
  });

  it('captures request evidence before awaiting service completion', async () => {
    const { cancelObligation, provider } = fixture();
    const mutable = { ...request };
    cancelObligation.mockImplementation(async () => {
      mutable.ownerReference = 'changed-while-awaiting';
      mutable.correlationId = 'changed-while-awaiting';
      return success();
    });
    const result = await provider.cancelObligation(mutable);
    expect(result.ok && result.proof).toMatchObject(request);
  });

  it('rejects missing service and invalid installation actor configuration', () => {
    const { cancelObligation } = fixture();
    for (const invalid of [
      '',
      'private@example.test',
      'a'.repeat(121),
      'actor\n',
      ' spaced '
    ]) {
      expect(() =>
        createPaymentsObligationCancellationProvider({
          service: { cancelObligation },
          systemActorId: invalid
        })
      ).toThrow(TypeError);
    }
    expect(() =>
      createPaymentsObligationCancellationProvider({
        service: {} as Service,
        systemActorId
      })
    ).toThrow(TypeError);
  });
});
