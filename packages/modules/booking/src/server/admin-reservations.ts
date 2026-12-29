import { loadAdminBookingCancellation } from './admin-cancellation';
import { randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  BookingAdminReservationPage,
  BookingAdminReservation,
  BookingAdminReservationActionData
} from '../admin-reservation-types';
import type {
  BookingReservationDetail,
  BookingReservationSummary
} from '../types';
import type {
  BookingAwaitingPayment,
  BookingReservationPrice
} from '../price-adjustment-types';
import type { BookingUnconfirmedRefund } from '../refund-settlement-types';
import type { BookingResult, BookingQuoteDetail } from './contracts';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u;
const PAGE_SIZE = 25;
function projection(value: BookingReservationSummary): BookingAdminReservation {
  return {
    id: value.id,
    arrival: value.arrival,
    departure: value.departure,
    confirmedAt: value.confirmedAt,
    state: value.state,
    version: value.version,
    ...(value.checkedInAt ? { checkedInAt: value.checkedInAt } : {}),
    ...(value.completedAt ? { completedAt: value.completedAt } : {}),
    ...(value.cancelledAt ? { cancelledAt: value.cancelledAt } : {})
  };
}

/** Authenticated, read-only projection. Never serialize a quote snapshot or intake linkage. */
export async function loadAdminBookingReservations(
  event: {
    readonly locals: App.Locals;
    readonly getClientAddress: () => string;
    readonly url: URL;
    readonly setHeaders: (headers: Record<string, string>) => void;
  },
  registry: ServerOperationRegistry,
  options: {
    readonly cancellation?: boolean;
    /** Show refunds that the payment provider never confirmed. */
    readonly refunds?: boolean;
  } = {}
): Promise<BookingAdminReservationPage> {
  const access = requireAdmin(event.locals);
  event.setHeaders({
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex, nofollow'
  });
  const context = operationContextFromEditor(
    access,
    event.getClientAddress(),
    'admin'
  );
  const parameters = event.url.searchParams;
  const reference = parameters.get('reservationId') ?? '';
  const intakeId = parameters.get('intakeId');
  const beforeAt = parameters.get('beforeAt');
  const beforeId = parameters.get('beforeId');
  const base = {
    items: [],
    mutationRequestId: randomUUID(),
    reference: reference.slice(0, 36)
  };
  if (
    ['reservationId', 'intakeId', 'beforeAt', 'beforeId'].some(
      (key) => parameters.getAll(key).length > 1
    ) ||
    (reference !== '' && !ID.test(reference)) ||
    (intakeId !== null && (reference !== '' || !ID.test(intakeId))) ||
    (beforeAt === null) !== (beforeId === null) ||
    (beforeId !== null &&
      (!ID.test(beforeId) ||
        !beforeAt ||
        !Number.isFinite(Date.parse(beforeAt)) ||
        new Date(beforeAt).toISOString() !== beforeAt))
  ) {
    return { ...base, error: 'invalid' };
  }
  const before =
    beforeAt && beforeId ? { createdAt: beforeAt, id: beforeId } : undefined;
  try {
    const list = await registry.invoke<
      BookingResult<readonly BookingReservationSummary[]>
    >(
      'booking.reservation.list',
      { limit: PAGE_SIZE + 1, ...(before ? { before } : {}) },
      context
    );
    const waiting = await registry.invoke<
      BookingResult<readonly BookingAwaitingPayment[]>
    >('booking.reservation.awaiting.list', { limit: 100 }, context);
    const refunds = options.refunds
      ? await registry.invoke<
          BookingResult<readonly BookingUnconfirmedRefund[]>
        >(
          'booking.reservation.refund.unconfirmed.list',
          { limit: 100 },
          context
        )
      : undefined;
    if (!list.ok)
      return {
        ...base,
        before,
        error: list.code === 'invalid-input' ? 'invalid' : 'unavailable'
      };
    const rows = list.data.slice(0, PAGE_SIZE);
    const last = rows.at(-1);
    const page = {
      ...base,
      before,
      items: rows.map(projection),
      awaiting: waiting.ok ? waiting.data : null,
      ...(refunds
        ? { unconfirmedRefunds: refunds.ok ? refunds.data : null }
        : {}),
      ...(list.data.length > PAGE_SIZE && last
        ? { next: { createdAt: last.createdAt, id: last.id } }
        : {})
    };
    let selectedId = reference || rows[0]?.id;
    if (intakeId) {
      const read = await registry.invoke<
        BookingResult<BookingReservationPrice>
      >('booking.reservation.price.read', { intakeId }, context);
      if (!read.ok)
        return {
          ...page,
          error: read.code === 'not-found' ? 'not-found' : 'unavailable'
        };
      if (read.data.reservationId === null) {
        const selectedAwaiting = page.awaiting?.find(
          (booking) => booking.intakeId === intakeId
        );
        return selectedAwaiting
          ? { ...page, selectedAwaiting, currentPrice: read.data }
          : {
              ...page,
              error:
                read.data.blockedBy === 'expired' ? 'expired' : 'unavailable'
            };
      }
      // Paid in the meantime, so there is a reservation to show.
      selectedId = read.data.reservationId;
    }
    if (!selectedId) return page;
    const result = await registry.invoke<
      BookingResult<BookingReservationDetail>
    >('booking.reservation.read', { reservationId: selectedId }, context);
    if (!result.ok)
      return {
        ...page,
        error: result.code === 'not-found' ? 'not-found' : 'unavailable'
      };
    const selected = projection(result.data);
    const quote = await registry.invoke<BookingResult<BookingQuoteDetail>>(
      'booking.quote.read',
      { quoteId: result.data.quoteId },
      context
    );
    if (
      !quote.ok ||
      quote.data.id !== result.data.quoteId ||
      quote.data.snapshotHash !== result.data.quoteSnapshotHash ||
      quote.data.resourceId !== result.data.resourceId ||
      quote.data.arrival !== selected.arrival ||
      quote.data.departure !== selected.departure
    )
      return { ...page, selected, error: 'unavailable' };
    const value = quote.data;
    const localParts = new Intl.DateTimeFormat('en', {
      timeZone: value.resourceTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const part = (type: string) =>
      localParts.find((item) => item.type === type)?.value;
    const today = `${part('year')}-${part('month')}-${part('day')}`;
    const cancellation = options.cancellation
      ? await loadAdminBookingCancellation(registry, selected.id, context)
      : undefined;
    const currentPrice = await registry.invoke<
      BookingResult<BookingReservationPrice>
    >(
      'booking.reservation.price.read',
      { reservationId: selected.id },
      context
    );
    return {
      ...page,
      selected,
      currentPrice: currentPrice.ok ? currentPrice.data : null,
      ...(cancellation ? { cancellation } : {}),
      canCheckIn:
        !cancellation?.progress &&
        !cancellation?.error &&
        selected.state === 'confirmed' &&
        selected.arrival <= today &&
        today < selected.departure,
      price: {
        resourceLabel: value.resourceLabel,
        timezone: value.resourceTimezone,
        currency: value.resourceCurrency,
        adults: value.adults,
        children: value.children,
        pets: value.pets,
        accommodation: value.accommodationTotalMinor,
        fees: value.mandatoryFeesTotalMinor,
        discount: value.discountTotalMinor,
        total: value.grandTotalMinor
      }
    };
  } catch {
    return { ...base, before, error: 'unavailable' };
  }
}

/** Native same-origin staff forms; the registered operation owns every mutation. */
export function createAdminBookingReservationActions(
  registry: ServerOperationRegistry
) {
  async function mutate(
    event: {
      readonly locals: App.Locals;
      readonly getClientAddress: () => string;
      readonly request: Request;
      readonly url: URL;
    },
    action: 'checkIn' | 'complete'
  ) {
    const access = requireAdmin(event.locals);
    const failure = (status: number, data: BookingAdminReservationActionData) =>
      fail(status, data);
    if (event.request.headers.get('origin') !== event.url.origin) {
      return failure(403, { error: 'forbidden' });
    }
    const form = await event.request.formData();
    const fields = [
      'reservationId',
      'expectedVersion',
      'requestId',
      'confirmation'
    ];
    if (fields.some((name) => form.getAll(name).length !== 1))
      return failure(400, { error: 'invalid-action' });
    const reservationId = form.get('reservationId');
    const version = form.get('expectedVersion');
    const requestId = form.get('requestId');
    if (
      typeof reservationId !== 'string' ||
      !ID.test(reservationId) ||
      typeof version !== 'string' ||
      !/^[1-9][0-9]*$/u.test(version) ||
      !Number.isSafeInteger(Number(version)) ||
      typeof requestId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
        requestId
      ) ||
      form.get('confirmation') !== action
    )
      return failure(400, { error: 'invalid-action' });
    const input = {
      reservationId,
      expectedVersion: Number(version),
      requestId
    };
    let result: BookingResult<BookingReservationDetail>;
    try {
      result = await registry.invoke<BookingResult<BookingReservationDetail>>(
        action === 'checkIn'
          ? 'booking.reservation.check-in'
          : 'booking.reservation.complete',
        { reservationId, lockVersion: input.expectedVersion, requestId },
        operationContextFromEditor(access, event.getClientAddress(), 'admin')
      );
    } catch {
      return failure(503, {
        error: 'action-unavailable',
        retry: { ...input, action }
      });
    }
    if (!result.ok) {
      if (result.status === 503)
        return failure(503, {
          error: 'action-unavailable',
          retry: { ...input, action }
        });
      if (result.status === 403) return failure(403, { error: 'forbidden' });
      return failure(
        result.status === 409 || result.status === 404 ? 409 : 400,
        {
          error:
            result.status === 409 || result.status === 404
              ? 'conflict'
              : 'invalid-action'
        }
      );
    }
    redirect(
      303,
      `/admin/booking/reservations?${new URLSearchParams({ reservationId })}#reservation-detail`
    );
  }
  return {
    checkIn: (event: Parameters<typeof mutate>[0]) => mutate(event, 'checkIn'),
    complete: (event: Parameters<typeof mutate>[0]) => mutate(event, 'complete')
  };
}
