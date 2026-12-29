import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import {
  operationContextFromEditor,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  BookingAdminCancellation,
  BookingAdminCancellationPreview
} from '../admin-cancellation-types';
import type { BookingCancellationPreflightResult } from './cancellation-preflight';
import type { BookingCancellationRequestResult } from './cancellation-request-model';
import type { createBookingCancellationStatusReader } from './cancellation-status';
import { normalizeBookingCancellationResolution } from './cancellation-request-model';

type Status = Awaited<
  ReturnType<ReturnType<typeof createBookingCancellationStatusReader>>
> & { readonly available?: boolean };
export async function loadAdminBookingCancellation(
  registry: ServerOperationRegistry,
  reservationId: string,
  context: OperationContext
): Promise<BookingAdminCancellation> {
  try {
    const result = await registry.invoke<Status>(
      'booking.reservation.cancellation.read',
      { reservationId },
      context
    );
    if (!result.ok) return { available: false, error: true };
    if (!result.available) return { available: false };
    return {
      available: true,
      ...(result.value
        ? {
            progress: {
              state: result.value.request.state,
              delivery: result.value.delivery,
              ...(result.value.failedRefund
                ? { failedRefund: result.value.failedRefund }
                : {}),
              requestedAt: result.value.request.requestedAt,
              completedAt: result.value.request.completedAt
            }
          }
        : {})
    };
  } catch {
    return { available: false, error: true };
  }
}
interface Event {
  readonly locals: App.Locals;
  readonly request: Request;
  readonly url: URL;
  readonly getClientAddress: () => string;
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export function createAdminBookingCancellationActions(
  registry: ServerOperationRegistry
) {
  async function run(event: Event, confirm: boolean) {
    const access = requireAdmin(event.locals);
    if (event.request.headers.get('origin') !== event.url.origin)
      return fail(403, { error: 'forbidden' as const });
    let fields: FormData;
    try {
      fields = await event.request.formData();
    } catch {
      return fail(400, { error: 'invalid-action' as const });
    }
    const retained = confirm && fields.has('retainedMinor');
    const requiredNames = confirm
      ? [
          'reservationId',
          'expectedVersion',
          'requestId',
          retained ? 'retainedMinor' : 'refundBasisPoints',
          'confirmation'
        ]
      : ['reservationId', 'expectedVersion', 'requestId'];
    const names = [...requiredNames, 'resolutionReason', 'evidenceReference'];
    if (
      [...fields.keys()].some((name) => !names.includes(name)) ||
      requiredNames.some((name) => fields.getAll(name).length !== 1) ||
      ['resolutionReason', 'evidenceReference'].some(
        (name) => fields.getAll(name).length > 1
      )
    )
      return fail(400, { error: 'invalid-action' as const });
    const reservationId = fields.get('reservationId');
    const requestId = fields.get('requestId');
    const version = fields.get('expectedVersion');
    const rate = fields.get(retained ? 'retainedMinor' : 'refundBasisPoints');
    const reason = fields.get('resolutionReason') ?? 'policy';
    const resolution = normalizeBookingCancellationResolution(
      reason === 'policy'
        ? { mode: 'policy' }
        : {
            mode: 'return-all',
            reason,
            evidenceReference: fields.get('evidenceReference')
          }
    );
    if (
      typeof reservationId !== 'string' ||
      !uuid.test(reservationId) ||
      typeof requestId !== 'string' ||
      !uuid.test(requestId) ||
      typeof version !== 'string' ||
      !/^[1-9][0-9]{0,9}$/u.test(version) ||
      Number(version) > 2147483647 ||
      !resolution ||
      (confirm &&
        (fields.get('confirmation') !== 'cancel' ||
          typeof rate !== 'string' ||
          !/^(?:0|[1-9][0-9]{0,15})$/u.test(rate) ||
          !Number.isSafeInteger(Number(rate)) ||
          Number(rate) > (retained ? Number.MAX_SAFE_INTEGER : 10000) ||
          (!retained && resolution.mode !== 'policy')))
    )
      return fail(400, { error: 'invalid-action' as const });
    const input = { reservationId, lockVersion: Number(version), requestId };
    const context = operationContextFromEditor(
      access,
      event.getClientAddress(),
      'admin'
    );
    try {
      if (!confirm) {
        const result =
          await registry.invoke<BookingCancellationPreflightResult>(
            'booking.reservation.cancellation.preview',
            {
              ...input,
              ...(resolution.mode === 'return-all' ? { resolution } : {})
            },
            context
          );
        if (!result.ok)
          return fail(result.code === 'unavailable' ? 503 : 409, {
            error:
              result.code === 'price-adjustment-pending'
                ? ('cancellation-price-pending' as const)
                : ('cancellation-unavailable' as const)
          });
        const preview: BookingAdminCancellationPreview = {
          reservationId,
          expectedVersion: Number(version),
          requestId,
          refundBasisPoints: result.policy.refundBasisPoints,
          ...(result.policy.refundBasisPoints === null
            ? {
                retainedMinor: result.policy.refundRule?.amountMinor,
                resolution
              }
            : {}),
          currency: result.policy.currency,
          settledMinor: result.recordedSettledMinor,
          refundedMinor: result.recordedRefundedMinor,
          failedPriceRefundMinor: result.failedPriceRefundMinor,
          additionalRefundMinor: result.indicatedAdditionalRefundMinor,
          evaluatedAt: result.policy.evaluatedAt
        };
        return { cancellationPreview: preview };
      }
      const result = await registry.invoke<BookingCancellationRequestResult>(
        'booking.reservation.cancellation.request',
        {
          ...input,
          ...(retained
            ? { reviewedRetentionMinor: Number(rate), resolution }
            : { reviewedRefundBasisPoints: Number(rate) })
        },
        context
      );
      if (!result.ok)
        return fail(result.code === 'unavailable' ? 503 : 409, {
          error:
            result.code === 'unavailable'
              ? ('action-unavailable' as const)
              : ('cancellation-changed' as const)
        });
    } catch {
      return fail(503, { error: 'action-unavailable' as const });
    }
    redirect(
      303,
      `/admin/booking/reservations?reservationId=${encodeURIComponent(reservationId)}#reservation-detail`
    );
  }
  return {
    previewCancellation: (event: Event) => run(event, false),
    cancelReservation: (event: Event) => run(event, true)
  };
}
