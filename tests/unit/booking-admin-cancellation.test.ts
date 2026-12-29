import { describe, expect, it, vi } from 'vitest';
import {
  createAdminBookingCancellationActions,
  loadAdminBookingCancellation
} from '@carlinacms/module-booking/server/admin-cancellation';
import { createBookingStaffCancellationRegistrations } from '@carlinacms/module-booking/server/cancellation-operations';
const reservationId = '00000000-0000-4000-8000-000000000001';
const requestId = '00000000-0000-4000-8000-000000000002';
const context = {
  surface: 'admin',
  principal: {
    kind: 'staff',
    isAdmin: true,
    canPublish: true,
    userId: 'admin-1',
    ipAddress: '127.0.0.1'
  }
} as const;
function event(
  fields: Record<string, string | undefined> = {},
  origin = 'http://localhost'
) {
  const body = new FormData();
  for (const [key, value] of Object.entries({
    reservationId,
    expectedVersion: '1',
    requestId,
    ...fields
  }))
    if (value !== undefined) body.set(key, value);
  return {
    locals: {
      user: { id: 'admin-1', role: 'admin' },
      session: { id: 'session-1' }
    },
    getClientAddress: () => '127.0.0.1',
    url: new URL('http://localhost/admin/booking/reservations'),
    request: new Request('http://localhost/admin/booking/reservations', {
      method: 'POST',
      headers: { origin },
      body
    })
  };
}
const preflight = {
  ok: true,
  executionAvailable: false,
  reservationId,
  reservationVersion: 1,
  scheduleId: 'secret-schedule',
  bookingRecheckedAt: '2026-09-28T10:00:00.000Z',
  payments: { private: 'provider-secret' },
  policy: {
    refundBasisPoints: 5000,
    currency: 'PLN',
    evaluatedAt: '2026-09-28T10:00:00.000Z',
    policyHash: 'private-policy'
  },
  recordedSettledMinor: 10000,
  recordedRefundedMinor: 1000,
  failedPriceRefundMinor: 0,
  indicatedAdditionalRefundMinor: 4000
};

describe('staff cancellation forms', () => {
  it('freezes a reviewed return-all resolution and exact retention without exposing identifiers', async () => {
    const resolution = {
      mode: 'return-all',
      reason: 'mutual-agreement',
      evidenceReference: 'operator-review-123'
    };
    const invoke = vi.fn().mockResolvedValue({
      ...preflight,
      policy: {
        ...preflight.policy,
        refundBasisPoints: null,
        refundRule: { mode: 'retain-fixed-minor', amountMinor: 0 }
      },
      indicatedAdditionalRefundMinor: 9000
    });
    const actions = createAdminBookingCancellationActions({ invoke } as never);
    const fields = {
      resolutionReason: 'mutual-agreement',
      evidenceReference: 'operator-review-123'
    };
    const preview = await actions.previewCancellation(event(fields) as never);
    expect(invoke).toHaveBeenCalledWith(
      'booking.reservation.cancellation.preview',
      { reservationId, lockVersion: 1, requestId, resolution },
      expect.anything()
    );
    expect(preview).toMatchObject({
      cancellationPreview: {
        retainedMinor: 0,
        refundBasisPoints: null,
        resolution,
        additionalRefundMinor: 9000
      }
    });
    expect(JSON.stringify(preview)).not.toMatch(
      /secret-schedule|private-policy|payments/
    );
    invoke.mockResolvedValue({ ok: true });
    await expect(
      actions.cancelReservation(
        event({
          ...fields,
          retainedMinor: '0',
          confirmation: 'cancel'
        }) as never
      )
    ).rejects.toMatchObject({ status: 303 });
    expect(invoke).toHaveBeenLastCalledWith(
      'booking.reservation.cancellation.request',
      {
        reservationId,
        lockVersion: 1,
        requestId,
        reviewedRetentionMinor: 0,
        resolution
      },
      expect.anything()
    );
  });
  it('rejects unreviewed exceptions and mixed legacy/retention amounts', async () => {
    const invoke = vi.fn();
    const actions = createAdminBookingCancellationActions({ invoke } as never);
    for (const fields of [
      {
        retainedMinor: '0',
        confirmation: 'cancel',
        resolutionReason: 'mutual-agreement'
      },
      {
        retainedMinor: '20000',
        refundBasisPoints: '0',
        confirmation: 'cancel'
      },
      {
        refundBasisPoints: '10000',
        confirmation: 'cancel',
        resolutionReason: 'operator-non-performance',
        evidenceReference: 'review-123'
      }
    ])
      expect(
        await actions.cancelReservation(event(fields) as never)
      ).toMatchObject({ status: 400 });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('projects a preview without starting cancellation or exposing financial identifiers', async () => {
    const invoke = vi.fn().mockResolvedValue(preflight);
    const result = await createAdminBookingCancellationActions({
      invoke
    } as never).previewCancellation(event() as never);
    expect(invoke).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith(
      'booking.reservation.cancellation.preview',
      { reservationId, lockVersion: 1, requestId },
      expect.anything()
    );
    expect(result).toMatchObject({
      cancellationPreview: {
        refundBasisPoints: 5000,
        additionalRefundMinor: 4000
      }
    });
    expect(JSON.stringify(result)).not.toMatch(
      /secret|private-policy|scheduleId|payments/
    );
  });
  it('requires admin, exact origin, complete attestation and canonical single fields before invoking', async () => {
    const invoke = vi.fn();
    const actions = createAdminBookingCancellationActions({ invoke } as never);
    const guest = event();
    guest.locals = {} as never;
    await expect(
      actions.previewCancellation(guest as never)
    ).rejects.toBeDefined();
    expect(
      await actions.cancelReservation(
        event(
          { refundBasisPoints: '5000', confirmation: 'cancel' },
          'https://other.test'
        ) as never
      )
    ).toMatchObject({ status: 403 });
    for (const fields of [
      { refundBasisPoints: '5000' },
      { refundBasisPoints: '10001', confirmation: 'cancel' },
      { refundBasisPoints: '05000', confirmation: 'cancel' },
      { refundBasisPoints: '5000', confirmation: 'cancel', forgedAmount: '999' }
    ]) {
      expect(
        await actions.cancelReservation(event(fields) as never)
      ).toMatchObject({ status: 400 });
    }
    const repeated = event();
    const body = await repeated.request.formData();
    body.append('reservationId', reservationId);
    repeated.request = new Request(repeated.url, {
      method: 'POST',
      headers: { origin: repeated.url.origin },
      body
    });
    expect(await actions.previewCancellation(repeated as never)).toMatchObject({
      status: 400
    });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('passes the reviewed rate and stable request identity to the canonical command', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true });
    await expect(
      createAdminBookingCancellationActions({
        invoke
      } as never).cancelReservation(
        event({ refundBasisPoints: '5000', confirmation: 'cancel' }) as never
      )
    ).rejects.toMatchObject({ status: 303 });
    expect(invoke).toHaveBeenCalledWith(
      'booking.reservation.cancellation.request',
      {
        reservationId,
        lockVersion: 1,
        requestId,
        reviewedRefundBasisPoints: 5000
      },
      expect.anything()
    );
  });
  it('bounds changed and unavailable outcomes without disclosing error details', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: false, code: 'conflict' });
    const actions = createAdminBookingCancellationActions({ invoke } as never);
    expect(
      await actions.cancelReservation(
        event({ refundBasisPoints: '5000', confirmation: 'cancel' }) as never
      )
    ).toMatchObject({ status: 409, data: { error: 'cancellation-changed' } });
    invoke.mockRejectedValue(new Error('secret-password'));
    expect(await actions.previewCancellation(event() as never)).toMatchObject({
      status: 503,
      data: { error: 'action-unavailable' }
    });
  });
  it('projects only lifecycle and bounded delivery status', async () => {
    const invoke = vi.fn().mockResolvedValue({
      ok: true,
      available: true,
      value: {
        request: {
          id: 'private-id',
          state: 'collection-stopped',
          requestedAt: 'date',
          completedAt: null,
          financialProof: 'secret'
        },
        delivery: 'attention'
      }
    });
    expect(
      await loadAdminBookingCancellation(
        { invoke } as never,
        reservationId,
        context as never
      )
    ).toEqual({
      available: true,
      progress: {
        state: 'collection-stopped',
        delivery: 'attention',
        requestedAt: 'date',
        completedAt: null
      }
    });
  });
});
describe('staff cancellation operation authority', () => {
  it('keeps absent installation bindings inert', async () => {
    const registrations = createBookingStaffCancellationRegistrations();
    expect(await registrations[0]!.handler({}, context as never)).toEqual({
      ok: true,
      available: false,
      value: null
    });
    expect(await registrations[2]!.handler({}, context as never)).toEqual({
      ok: false,
      code: 'disabled'
    });
  });
  it('rejects non-admin and non-staff before resolving a binding', async () => {
    const resolveBinding = vi.fn();
    const registrations = createBookingStaffCancellationRegistrations({
      resolveBinding
    });
    for (const registration of registrations) {
      await expect(
        registration.handler({}, { ...context, surface: 'mcp' } as never)
      ).rejects.toThrow();
      await expect(
        registration.handler({}, {
          ...context,
          principal: { ...context.principal, isAdmin: false }
        } as never)
      ).rejects.toThrow();
    }
    expect(resolveBinding).not.toHaveBeenCalled();
  });
  it('requires a reviewed rate on commands and strips all client amounts', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true });
    const resolveBinding = () => ({ request, read: vi.fn(), preview: vi.fn() });
    const registration = createBookingStaffCancellationRegistrations({
      resolveBinding
    })[2]!;
    const input = { reservationId, lockVersion: 1, requestId };
    expect(await registration.handler(input, context as never)).toEqual({
      ok: false,
      code: 'invalid-input'
    });
    expect(
      await registration.handler(
        { ...input, reviewedRefundBasisPoints: 5000, amount: 1 },
        context as never
      )
    ).toEqual({ ok: false, code: 'invalid-input' });
    await registration.handler(
      { ...input, reviewedRefundBasisPoints: 5000 },
      context as never
    );
    expect(request).toHaveBeenCalledWith(
      {
        reservationId,
        expectedVersion: 1,
        requestId,
        reviewedRefundBasisPoints: 5000,
        correlationId: `staff-cancellation:${requestId}`
      },
      expect.objectContaining({ userId: 'admin-1', surface: 'admin' })
    );
  });
});
