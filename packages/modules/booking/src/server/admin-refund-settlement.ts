import { fail } from '@sveltejs/kit';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type { BookingAdminReservationActionData } from '../admin-reservation-types';
import type { BookingRefundSettlement } from '../refund-settlement-types';
import type { BookingRefundSettlementResult } from './refund-settlement';

interface Event {
  readonly locals: App.Locals;
  readonly getClientAddress: () => string;
  readonly request: Request;
  readonly url: URL;
}

const ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const FIELDS = ['reservationId', 'refundId', 'requestId'] as const;

/** Native same-origin staff forms: a lookup first, then the attestation. */
export function createAdminBookingRefundActions(
  registry: ServerOperationRegistry
) {
  const respond = (status: number, data: BookingAdminReservationActionData) =>
    fail(status, data);

  async function run(event: Event, action: 'check' | 'settle') {
    const access = requireAdmin(event.locals);
    if (event.request.headers.get('origin') !== event.url.origin)
      return respond(403, { error: 'forbidden' });
    const form = await event.request.formData();
    const [reservationId, refundId, requestId] = FIELDS.map((name) => {
      const values = form.getAll(name);
      return values.length === 1 && typeof values[0] === 'string'
        ? values[0]
        : '';
    }) as [string, string, string];
    if (
      ![reservationId, refundId, requestId].every((value) => ID.test(value)) ||
      (action === 'settle' && form.get('confirmation') !== 'absent')
    )
      return respond(400, { error: 'invalid-action' });
    const refused = (
      status: number,
      error: NonNullable<
        BookingAdminReservationActionData['refundSettlement']
      >['error']
    ) =>
      respond(status, { refundSettlement: { reservationId, refundId, error } });
    try {
      const result = await registry.invoke<
        BookingRefundSettlementResult<BookingRefundSettlement>
      >(
        `booking.reservation.refund.${action}`,
        { reservationId, refundId, requestId },
        operationContextFromEditor(access, event.getClientAddress(), 'admin')
      );
      if (!result.ok)
        return refused(
          result.status,
          result.reason ?? (result.status === 503 ? 'unavailable' : 'refused')
        );
      return {
        refundSettlement: {
          reservationId,
          refundId,
          requestId,
          result: result.data
        }
      } satisfies BookingAdminReservationActionData;
    } catch {
      return refused(503, 'unavailable');
    }
  }

  return {
    checkRefund: (event: Event) => run(event, 'check'),
    settleRefund: (event: Event) => run(event, 'settle')
  };
}
