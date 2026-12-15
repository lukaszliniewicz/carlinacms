import { describe, expect, it, vi } from 'vitest';
import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import {
  createBookingStaffCancellationRegistrations,
  type BookingStaffCancellationBinding
} from '../../packages/modules/booking/src/server/cancellation-operations';
import { bookingMcpInputSchemas } from '../../packages/modules/booking/src/server/mcp-schemas';

const input = {
  reservationId: '22222222-2222-4222-8222-222222222222',
  lockVersion: 1,
  requestId: '44444444-4444-4444-8444-444444444444'
};
const context = {
  surface: 'mcp',
  principal: {
    kind: 'api',
    isAdmin: true,
    userId: 'admin',
    ipAddress: '127.0.0.1'
  }
} as unknown as OperationContext;
function fixture() {
  const request = vi.fn().mockResolvedValue({ ok: true });
  const binding = {
    preview: vi.fn(),
    read: vi.fn(),
    request
  } as unknown as BookingStaffCancellationBinding;
  const registration = createBookingStaffCancellationRegistrations({
    resolveBinding: () => binding
  }).find((row) => row.id === 'booking.reservation.cancellation.request')!;
  return { request, handler: registration.handler };
}

describe('cancellation operation financial review DTO', () => {
  it('preserves the legacy percentage command and forwards explicit resolution', async () => {
    const { request, handler } = fixture();
    const legacy = { ...input, reviewedRefundBasisPoints: 5000 };
    const retained = {
      ...input,
      reviewedRetentionMinor: 20000,
      resolution: { mode: 'policy' }
    };
    const exception = {
      ...input,
      reviewedRetentionMinor: 0,
      resolution: {
        mode: 'return-all',
        reason: 'operator-non-performance',
        evidenceReference: 'case:1234'
      }
    };
    for (const command of [legacy, retained, exception]) {
      expect(await handler(command, context)).toEqual({ ok: true });
      const { lockVersion, ...forwarded } = command;
      expect(request).toHaveBeenLastCalledWith(
        {
          ...forwarded,
          expectedVersion: lockVersion,
          correlationId: `staff-cancellation:${input.requestId}`
        },
        { userId: 'admin', ipAddress: '127.0.0.1', surface: 'mcp' }
      );
      expect(
        bookingMcpInputSchemas[
          'booking.reservation.cancellation.request'
        ].safeParse({ ...command, operatorAttested: true }).success
      ).toBe(true);
    }
  });
  it('rejects hybrids, unknown fields and getters before forwarding', async () => {
    const { request, handler } = fixture();
    const retained = {
      ...input,
      reviewedRetentionMinor: 20000,
      resolution: { mode: 'policy' }
    };
    const getter = vi.fn(() => 20000);
    for (const command of [
      { ...retained, reviewedRefundBasisPoints: 0 },
      { ...retained, extra: true },
      { ...input, reviewedRetentionMinor: 20000 },
      { ...retained, resolution: { mode: 'policy', extra: true } },
      Object.defineProperty({ ...retained }, 'reviewedRetentionMinor', {
        enumerable: true,
        get: getter
      }),
      { ...retained, [Symbol('extra')]: true }
    ])
      expect(await handler(command, context)).toEqual({
        ok: false,
        code: 'invalid-input'
      });
    expect(request).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
    expect(
      bookingMcpInputSchemas[
        'booking.reservation.cancellation.request'
      ].safeParse({
        ...retained,
        reviewedRefundBasisPoints: 0,
        operatorAttested: true
      }).success
    ).toBe(false);
  });
});

describe('cancellation preview resolution parity', () => {
  it('accepts the original preview and forwards an optional strict resolution', async () => {
    const preview = vi.fn().mockResolvedValue({ ok: true });
    const binding = {
      preview,
      read: vi.fn(),
      request: vi.fn()
    } as unknown as BookingStaffCancellationBinding;
    const handler = createBookingStaffCancellationRegistrations({
      resolveBinding: () => binding
    }).find(
      (row) => row.id === 'booking.reservation.cancellation.preview'
    )!.handler;
    const resolution = {
      mode: 'return-all',
      reason: 'mutual-agreement',
      evidenceReference: 'case:1234'
    };
    for (const command of [input, { ...input, resolution }]) {
      expect(await handler(command, context)).toEqual({ ok: true });
      expect(
        bookingMcpInputSchemas[
          'booking.reservation.cancellation.preview'
        ].safeParse(command).success
      ).toBe(true);
    }
    expect(preview.mock.calls[0]![0]).toEqual({
      reservationId: input.reservationId,
      expectedVersion: input.lockVersion,
      correlationId: `staff-cancellation:${input.requestId}`
    });
    expect(preview.mock.calls[1]![0]).toEqual({
      ...preview.mock.calls[0]![0],
      resolution
    });
    for (const invalid of [
      { ...input, resolution: { ...resolution, extra: true } },
      { ...input, resolution, reviewedRetentionMinor: 0 },
      { ...input, resolution: null }
    ]) {
      expect(await handler(invalid, context)).toEqual({
        ok: false,
        code: 'invalid-input'
      });
      expect(
        bookingMcpInputSchemas[
          'booking.reservation.cancellation.preview'
        ].safeParse(invalid).success
      ).toBe(false);
    }
    expect(preview).toHaveBeenCalledTimes(2);
  });
});
