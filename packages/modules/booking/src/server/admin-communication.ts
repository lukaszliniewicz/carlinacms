import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type { listBookingCommunicationDeliveryStatus } from './communication-delivery';

export type BookingCommunicationStatusItems = Awaited<
  ReturnType<typeof listBookingCommunicationDeliveryStatus>
>;

/**
 * Only operational metadata crosses this private administration boundary.
 * The enclosing reservations loader owns the response's private/no-store and
 * noindex headers; SvelteKit permits each header to be set only once.
 */
export async function loadAdminBookingCommunication(
  event: {
    readonly locals: App.Locals;
    readonly getClientAddress: () => string;
  },
  registry: ServerOperationRegistry
): Promise<{
  readonly items: BookingCommunicationStatusItems;
  readonly unavailable: boolean;
}> {
  const access = requireAdmin(event.locals);
  try {
    const result = await registry.invoke<{
      readonly ok: true;
      readonly available: boolean;
      readonly value: BookingCommunicationStatusItems;
    }>(
      'booking.communication.status.list',
      { limit: 25 },
      operationContextFromEditor(access, event.getClientAddress(), 'admin')
    );
    return { items: result.value, unavailable: !result.available };
  } catch {
    return { items: [], unavailable: true };
  }
}
