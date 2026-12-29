import { randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  BookingAdminPriceDraft,
  BookingAdminReservationActionData
} from '../admin-reservation-types';
import type {
  BookingPriceAdjustmentChange,
  BookingPriceAdjustmentPreview,
  BookingPriceTarget,
  BookingReservationPrice
} from '../price-adjustment-types';
import {
  normalizeBookingPriceAdjustment,
  normalizeBookingPricePreview
} from './price-adjustment-model';
import type { BookingPriceResult } from './price-adjustments';

interface Event {
  readonly locals: App.Locals;
  readonly getClientAddress: () => string;
  readonly request: Request;
  readonly url: URL;
}

const DRAFT_FIELDS = [
  'amount',
  'unit',
  'adults',
  'children',
  'pets',
  'priceChange',
  'reason'
];

/** "1 234,50" or "-20" in a currency's minor units, or in basis points. */
export function parseBookingAmount(
  text: string,
  digits: number
): number | null {
  const compact = text
    .replace(/[\s\u00a0\u202f']/gu, '')
    .replace('\u2212', '-');
  const match = /^([+-]?)(\d{1,13})(?:[.,](\d{1,4}))?$/u.exec(compact);
  if (!match || (match[3]?.length ?? 0) > digits) return null;
  const value = Number(match[2] + (match[3] ?? '').padEnd(digits, '0'));
  if (!Number.isSafeInteger(value)) return null;
  return match[1] === '-' && value > 0 ? -value : value;
}

function currencyDigits(currency: string): number {
  return (
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

/** The typed change, or null when a field does not hold what it should. */
function readChange(
  kind: BookingPriceAdjustmentChange['kind'],
  values: Readonly<Record<string, string>>,
  digits: number
): BookingPriceAdjustmentChange | null {
  if (kind === 'discount' && values.unit === 'percent') {
    const basisPoints = parseBookingAmount(values.amount ?? '', 2);
    return basisPoints === null ? null : { kind, basisPoints };
  }
  if (kind !== 'guests') {
    const amountMinor = parseBookingAmount(values.amount ?? '', digits);
    if (amountMinor === null) return null;
    return kind === 'discount' ? { kind, amountMinor } : { kind, amountMinor };
  }
  const [adults, children, pets] = [
    values.adults,
    values.children,
    values.pets
  ].map((value) => (/^\d{1,4}$/u.test(value ?? '') ? Number(value) : NaN));
  const own = values.priceChange?.trim();
  const priceChangeMinor = own ? parseBookingAmount(own, digits) : undefined;
  return priceChangeMinor === null
    ? null
    : {
        kind,
        adults: adults!,
        children: children!,
        pets: pets!,
        ...(priceChangeMinor === undefined ? {} : { priceChangeMinor })
      };
}

/** The booking a form names, unchecked: the operation refuses a wrong one. */
function readTarget(text: (name: string) => string) {
  const intakeId = text('intakeId');
  const bookingId = intakeId || text('reservationId');
  const target: BookingPriceTarget = intakeId
    ? { intakeId }
    : { reservationId: bookingId };
  return { bookingId, target };
}

/** Native same-origin staff forms: a preview first, then its confirmation. */
export function createAdminBookingPriceActions(
  registry: ServerOperationRegistry
) {
  const respond = (status: number, data: BookingAdminReservationActionData) =>
    fail(status, data);

  async function open(event: Event) {
    const access = requireAdmin(event.locals);
    if (event.request.headers.get('origin') !== event.url.origin) return null;
    const form = await event.request.formData();
    const text = (name: string) => {
      const values = form.getAll(name);
      return values.length === 1 && typeof values[0] === 'string'
        ? values[0]
        : '';
    };
    return {
      text,
      context: operationContextFromEditor(
        access,
        event.getClientAddress(),
        'admin'
      )
    };
  }

  function refusal(
    result: Extract<BookingPriceResult<never>, { readonly ok: false }>,
    draft: Omit<BookingAdminPriceDraft, 'error'>
  ) {
    return respond(result.status, {
      priceDraft: {
        ...draft,
        error:
          result.reason ??
          (result.code === 'invalid-input' ? 'invalid' : 'unavailable')
      }
    });
  }

  return {
    async previewPrice(event: Event) {
      const opened = await open(event);
      if (!opened) return respond(403, { error: 'forbidden' });
      const { context, text } = opened;
      const kind = text('kind');
      if (kind !== 'discount' && kind !== 'charge' && kind !== 'guests')
        return respond(400, { error: 'invalid-action' });
      const values = Object.fromEntries(
        DRAFT_FIELDS.map((name) => [name, text(name).slice(0, 500)])
      );
      const { bookingId, target } = readTarget(text);
      const draft = { bookingId, kind, values } as const;
      const invalid = () =>
        respond(400, { priceDraft: { ...draft, error: 'invalid' } });
      const currency = text('currency');
      if (!/^[A-Z]{3}$/u.test(currency)) return invalid();
      const input = normalizeBookingPricePreview({
        ...target,
        change: readChange(kind, values, currencyDigits(currency))
      });
      const reason = values.reason?.trim();
      if (!input || !reason) return invalid();
      try {
        const result = await registry.invoke<
          BookingPriceResult<BookingPriceAdjustmentPreview>
        >('booking.reservation.price.preview', input, context);
        if (!result.ok) return refusal(result, draft);
        // The amounts were read with another currency's decimal places.
        if (result.data.currency !== currency) return invalid();
        return {
          pricePreview: {
            change: input.change,
            reason,
            requestId: randomUUID(),
            result: result.data
          }
        } satisfies BookingAdminReservationActionData;
      } catch {
        return respond(503, { priceDraft: { ...draft, error: 'unavailable' } });
      }
    },

    async adjustPrice(event: Event) {
      const opened = await open(event);
      if (!opened) return respond(403, { error: 'forbidden' });
      const { context, text } = opened;
      let change: unknown;
      try {
        change = JSON.parse(text('change'));
      } catch {
        change = null;
      }
      const amount = (name: string) =>
        /^\d{1,16}$/u.test(text(name)) ? Number(text(name)) : null;
      const { bookingId, target } = readTarget(text);
      const input = normalizeBookingPriceAdjustment({
        ...target,
        change,
        reason: text('reason'),
        reviewedTotalMinor: amount('reviewedTotalMinor'),
        reviewedRefundMinor: amount('reviewedRefundMinor'),
        requestId: text('requestId')
      });
      if (!input || text('confirmation') !== 'adjust')
        return respond(400, { error: 'invalid-action' });
      let booking = [target.intakeId ? 'intakeId' : 'reservationId', bookingId];
      const draft = {
        bookingId,
        kind: input.change.kind,
        values: { reason: input.reason }
      };
      try {
        const result = await registry.invoke<
          BookingPriceResult<BookingReservationPrice>
        >('booking.reservation.price.adjust', input, context);
        if (!result.ok) return refusal(result, draft);
        const { reservationId } = result.data;
        if (reservationId) booking = ['reservationId', reservationId];
      } catch {
        return respond(503, { priceDraft: { ...draft, error: 'unavailable' } });
      }
      redirect(
        303,
        `/admin/booking/reservations?${new URLSearchParams([booking])}#price-changes`
      );
    }
  };
}
