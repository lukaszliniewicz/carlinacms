import { normalize } from './cancellation-request-model';
import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type { BookingAdminActor } from './contracts';
import type { createBookingCancellationPreflight } from './cancellation-preflight';
import type { createBookingCancellationService } from './cancellation-requests';
import type { createBookingCancellationStatusReader } from './cancellation-status';

/** Installation opt-in must supply the complete durable cancellation workflow. */
export interface BookingStaffCancellationBinding {
  readonly preview: ReturnType<typeof createBookingCancellationPreflight>;
  readonly request: ReturnType<
    typeof createBookingCancellationService
  >['requestCancellation'];
  readonly read: ReturnType<typeof createBookingCancellationStatusReader>;
}
export interface BookingStaffCancellationOptions {
  readonly resolveBinding: () => BookingStaffCancellationBinding | undefined;
}
function actor(context: OperationContext): BookingAdminActor {
  const principal = context.principal;
  if (
    !(
      (context.surface === 'admin' && principal.kind === 'staff') ||
      (context.surface === 'mcp' && principal.kind === 'api')
    ) ||
    !principal.isAdmin
  ) {
    throw new Error(
      'Booking administration requires an authenticated administrator.'
    );
  }
  return {
    userId: principal.userId,
    ipAddress: principal.ipAddress,
    surface: context.surface
  };
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function request(value: unknown, confirming: boolean) {
  try {
    if (
      !value ||
      typeof value !== 'object' ||
      Object.getPrototypeOf(value) !== Object.prototype
    )
      return null;
    const retained =
      confirming &&
      (Object.hasOwn(value, 'resolution') ||
        Object.hasOwn(value, 'reviewedRetentionMinor'));
    const keys = confirming
      ? retained
        ? [
            'reservationId',
            'lockVersion',
            'requestId',
            'reviewedRetentionMinor',
            'resolution'
          ]
        : [
            'reservationId',
            'lockVersion',
            'requestId',
            'reviewedRefundBasisPoints'
          ]
      : [
          'reservationId',
          'lockVersion',
          'requestId',
          ...(Object.hasOwn(value, 'resolution') ? ['resolution'] : [])
        ];
    if (Reflect.ownKeys(value).length !== keys.length) return null;
    const fields: Record<string, unknown> = {};
    for (const key of keys) {
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return null;
      fields[key] = field.value;
    }
    if (typeof fields.requestId !== 'string' || !uuid.test(fields.requestId))
      return null;
    return normalize({
      reservationId: fields.reservationId,
      expectedVersion: fields.lockVersion,
      requestId: fields.requestId,
      correlationId: `staff-cancellation:${fields.requestId}`,
      ...(confirming
        ? retained
          ? {
              reviewedRetentionMinor: fields.reviewedRetentionMinor,
              resolution: fields.resolution
            }
          : { reviewedRefundBasisPoints: fields.reviewedRefundBasisPoints }
        : Object.hasOwn(fields, 'resolution')
          ? { resolution: fields.resolution }
          : {})
    });
  } catch {
    return null;
  }
}
export function createBookingStaffCancellationRegistrations(
  options?: BookingStaffCancellationOptions
): readonly OperationRegistration[] {
  return [
    {
      id: 'booking.reservation.cancellation.read',
      async handler(input: unknown, context) {
        actor(context);
        const binding = options?.resolveBinding();
        if (!binding) return { ok: true, available: false, value: null };
        if (
          !input ||
          typeof input !== 'object' ||
          Object.getPrototypeOf(input) !== Object.prototype ||
          Reflect.ownKeys(input).length !== 1
        )
          return { ok: false, code: 'invalid-input' };
        const field = Object.getOwnPropertyDescriptor(input, 'reservationId');
        if (
          !field?.enumerable ||
          !Object.hasOwn(field, 'value') ||
          typeof field.value !== 'string'
        )
          return { ok: false, code: 'invalid-input' };
        return { ...(await binding.read(field.value)), available: true };
      }
    },
    {
      id: 'booking.reservation.cancellation.preview',
      async handler(input: unknown, context) {
        actor(context);
        const binding = options?.resolveBinding();
        if (!binding) return { ok: false, code: 'disabled' };
        const value = request(input, false);
        if (!value) return { ok: false, code: 'invalid-input' };
        return binding.preview({
          reservationId: value.reservationId,
          expectedVersion: value.expectedVersion,
          correlationId: value.correlationId,
          ...(value.resolution ? { resolution: value.resolution } : {})
        });
      }
    },
    {
      id: 'booking.reservation.cancellation.request',
      async handler(input: unknown, context) {
        const staff = actor(context);
        const binding = options?.resolveBinding();
        if (!binding) return { ok: false, code: 'disabled' };
        const value = request(input, true);
        if (!value) return { ok: false, code: 'invalid-input' };
        return binding.request(value, staff);
      }
    }
  ];
}
