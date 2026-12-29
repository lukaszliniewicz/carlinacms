// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { page } from '$app/state';
import { render } from 'svelte/server';
import BookingReservationsScreen from '@carlinacms/module-booking/components/BookingReservationsScreen.svelte';
import BookingReservationsAdminScreen from '@carlinacms/module-booking/components/BookingReservationsAdminScreen.svelte';
import type {
  BookingAdminReservationActionData,
  BookingAdminReservationPage
} from '../../packages/modules/booking/src/admin-reservation-types';
import type { BookingReservationPrice } from '../../packages/modules/booking/src/price-adjustment-types';
import { bookingAdminScreenComponents } from '@carlinacms/module-booking/admin-screens';

afterEach(() => {
  delete page.data.interfaceLanguage;
});

describe('Booking reservation administration SSR', () => {
  it('renders native navigation, exact lookup, agreed prices and escaped labels and an explicit native stay attestation', () => {
    const selected = {
      id: 'reservation-1',
      arrival: '2026-10-03',
      departure: '2026-10-06',
      confirmedAt: '2026-09-23T08:00:00.000Z',
      state: 'confirmed' as const,
      version: 1
    };
    const { body } = render(BookingReservationsScreen, {
      props: {
        data: {
          canCheckIn: true,
          mutationRequestId: '0a37f58e-433e-4f94-933c-712088449a94',
          reference: '',
          items: [selected],
          selected,
          next: { createdAt: '2026-09-23T08:00:00.000Z', id: 'reservation-1' },
          price: {
            resourceLabel: '<script>private-label</script>',
            timezone: 'Europe/Warsaw',
            currency: 'PLN',
            adults: 2,
            children: 0,
            pets: 0,
            accommodation: 120000,
            fees: 15000,
            discount: 5000,
            total: 130000
          }
        }
      }
    });
    expect(body).toContain('method="GET"');
    expect(body).toContain('name="reservationId"');
    expect(body).toContain('beforeAt=');
    expect(body).toContain('Older reservations');
    expect(body).toContain('This is not a payment balance');
    expect(body).toContain('They do not settle payments');
    expect(body).not.toContain('<script>private-label</script>');
    expect(body).toContain(
      'action="?/checkIn&amp;reservationId=reservation-1"'
    );
    expect(body).toContain('method="POST"');
    expect(body).toContain('name="confirmation"');
    expect(body).toContain('Record check-in');
    expect(body).not.toContain('Complete stay');
    expect(body).toContain('aria-current="page"');
  });
  it('shows completed stay evidence without another transition form', () => {
    const selected = {
      id: 'reservation-1',
      arrival: '2026-10-03',
      departure: '2026-10-06',
      confirmedAt: '2026-09-23T08:00:00.000Z',
      state: 'completed' as const,
      version: 3,
      checkedInAt: '2026-10-03T15:00:00.000Z',
      completedAt: '2026-10-06T09:00:00.000Z'
    };
    const { body } = render(BookingReservationsScreen, {
      props: {
        data: {
          mutationRequestId: '0a37f58e-433e-4f94-933c-712088449a94',
          reference: '',
          items: [selected],
          selected
        }
      }
    });
    expect(body).toContain('Completed');
    expect(body).toContain('Completed at');
    expect(body).not.toContain('method="POST"');
  });
  it('shows cancellation evidence without another stay action', () => {
    const selected = {
      id: 'reservation-1',
      arrival: '2026-10-03',
      departure: '2026-10-06',
      confirmedAt: '2026-09-23T08:00:00.000Z',
      state: 'cancelled' as const,
      version: 2,
      cancelledAt: '2026-09-28T10:00:00.000Z'
    };
    const { body } = render(BookingReservationsScreen, {
      props: {
        data: {
          mutationRequestId: '0a37f58e-433e-4f94-933c-712088449a94',
          reference: '',
          items: [selected],
          selected
        }
      }
    });
    expect(body).toContain('Cancelled at');
    expect(body).toContain('2026-09-28T10:00:00.000Z');
    expect(body).not.toContain('method="POST"');
  });
});

describe('cancellation progress SSR', () => {
  const rendered = (
    progress: NonNullable<
      BookingAdminReservationPage['cancellation']
    >['progress']
  ) => {
    const selected = {
      id: 'reservation-1',
      arrival: '2026-10-03',
      departure: '2026-10-06',
      confirmedAt: '2026-09-23T08:00:00.000Z',
      state: progress?.completedAt
        ? ('cancelled' as const)
        : ('confirmed' as const),
      version: 1
    };
    return render(BookingReservationsScreen, {
      props: {
        data: {
          mutationRequestId: '0a37f58e-433e-4f94-933c-712088449a94',
          reference: '',
          items: [selected],
          selected,
          cancellation: { available: true, progress }
        }
      }
    }).body.replaceAll('\u00a0', ' ');
  };
  const failedRefund = { amountMinor: 12_500, currency: 'PLN' };
  const requestedAt = '2026-09-28T10:00:00.000Z';

  it('says what a cancellation with a failed refund still waits for', () => {
    const body = rendered({
      state: 'collection-stopped',
      delivery: 'refund-pending',
      failedRefund,
      requestedAt,
      completedAt: null
    });
    expect(body).toContain('A refund of PLN 125.00 did not reach the guest');
    expect(body).toContain('Waiting for the bank to finish the refund');
  });

  it('leaves only the payment to staff once the dates are free', () => {
    const body = rendered({
      state: 'completed',
      delivery: 'refund-failed',
      failedRefund,
      requestedAt,
      completedAt: requestedAt
    });
    expect(body).toContain('A refund of PLN 125.00 did not reach the guest');
    expect(body).not.toContain('Dates remain reserved');
    expect(body).not.toContain('refund-failed');
  });
});

describe('unconfirmed refund SSR', () => {
  const selected = {
    id: '00000000-0000-4000-8000-000000000001',
    arrival: '2026-10-03',
    departure: '2026-10-06',
    confirmedAt: '2026-09-23T08:00:00.000Z',
    state: 'confirmed' as const,
    version: 2
  };
  const refund = {
    refundId: '00000000-0000-4000-8000-000000000003',
    reservationId: selected.id,
    arrival: selected.arrival,
    departure: selected.departure,
    purpose: 'cancellation' as const,
    amountMinor: 12_500,
    currency: 'PLN',
    sentAt: '2026-09-28T10:00:00.000Z',
    providerKey: 'stripe',
    paymentReference: 'pi_example'
  };
  const data = {
    reference: '',
    items: [selected],
    selected,
    mutationRequestId: '00000000-0000-4000-8000-000000000002',
    unconfirmedRefunds: [refund]
  };
  const settlement = {
    reservationId: selected.id,
    refundId: refund.refundId,
    requestId: '00000000-0000-4000-8000-000000000004'
  };
  const html = (
    form?: BookingAdminReservationActionData,
    page: BookingAdminReservationPage = data
  ) => render(BookingReservationsScreen, { props: { data: page, form } }).body;
  const result = (state: 'absent' | 'settled' | 'paid', unsentMinor = 0) => ({
    refundSettlement: {
      ...settlement,
      result: {
        ...settlement,
        state,
        amountMinor: 12_500,
        currency: 'PLN',
        unsentMinor
      }
    }
  });

  it('asks the provider first and offers the attestation only when it is absent', () => {
    const initial = html();
    expect(initial).toContain('Refunds to check');
    expect(initial).toContain('pi_example');
    expect(initial).toContain('the dates remain reserved');
    expect(initial).toContain('action="?/checkRefund&amp;');
    expect(initial).not.toContain('settleRefund');

    const absent = html(result('absent'));
    expect(absent).toContain('action="?/settleRefund&amp;');
    expect(absent).toContain('value="absent" required');
    expect(absent).toContain(`value="${settlement.requestId}"`);
    expect(absent).not.toContain('checkRefund');
    expect(absent).not.toContain('has not been sent yet');
    expect(html(result('absent', 7_500))).toMatch(
      /A further PLN\s75\.00 of this return has not been sent yet/u
    );
    // Another refund of the same booking still has to be looked up.
    expect(
      html({
        refundSettlement: {
          ...result('absent').refundSettlement,
          refundId: '00000000-0000-4000-8000-000000000009'
        }
      })
    ).not.toContain('settleRefund');
  });

  it('says what came of it, also once the refund has left the list', () => {
    const page = { ...data, unconfirmedRefunds: [] };
    expect(html(undefined, page)).not.toContain('Unconfirmed refund');
    expect(html(result('settled'), page)).toContain(
      'Agree another way to pay the guest'
    );
    expect(html(result('paid'), page)).toContain(
      'The payment provider has paid the refund'
    );
    expect(
      html({ refundSettlement: { ...settlement, error: 'too-early' } })
    ).toContain('less than a day ago');
  });

  it('offers another look after an interruption, once and in either case', () => {
    const interrupted = {
      refundSettlement: { ...settlement, error: 'interrupted' as const }
    };
    for (const unconfirmedRefunds of [[], [refund]]) {
      const page = html(interrupted, { ...data, unconfirmedRefunds });
      expect(page).toContain('could not carry on with the booking');
      expect(page.split('action="?/checkRefund&amp;')).toHaveLength(2);
      expect(page).toContain(`name="refundId" value="${refund.refundId}"`);
      expect(page).not.toContain('settleRefund');
    }
  });

  it('says when the refunds could not be read', () => {
    expect(html(undefined, { ...data, unconfirmedRefunds: null })).toContain(
      'Refunds to check are temporarily unavailable'
    );
  });
});

describe('staff cancellation review and progress SSR', () => {
  const selected = {
    id: '00000000-0000-4000-8000-000000000001',
    arrival: '2026-10-03',
    departure: '2026-10-06',
    confirmedAt: '2026-09-23T08:00:00.000Z',
    state: 'confirmed' as const,
    version: 1
  };
  const data = {
    reference: '',
    items: [selected],
    selected,
    mutationRequestId: '00000000-0000-4000-8000-000000000002',
    cancellation: { available: true }
  };
  it('offers review first and only shows confirmation after a matching preview', () => {
    const initial = render(BookingReservationsScreen, { props: { data } }).body;
    expect(initial).toContain('Review cancellation');
    expect(initial).not.toContain('Confirm cancellation');
    const cancellationPreview = {
      reservationId: selected.id,
      expectedVersion: 1,
      requestId: data.mutationRequestId,
      refundBasisPoints: 5000,
      currency: 'PLN',
      settledMinor: 10000,
      refundedMinor: 1000,
      failedPriceRefundMinor: 0,
      additionalRefundMinor: 4000,
      evaluatedAt: '2026-09-28T10:00:00.000Z'
    };
    const reviewed = render(BookingReservationsScreen, {
      props: { data, form: { cancellationPreview } }
    }).body;
    expect(reviewed).toContain('Confirm cancellation');
    expect(reviewed).toContain('name="confirmation"');
    expect(reviewed).toContain('required');
    expect(reviewed).toContain('50%');
    expect(reviewed).toContain('Dates remain reserved');
    const separately = 'to be returned separately';
    expect(reviewed).not.toContain(separately);
    expect(
      render(BookingReservationsScreen, {
        props: {
          data,
          form: {
            cancellationPreview: {
              ...cancellationPreview,
              failedPriceRefundMinor: 2000
            }
          }
        }
      }).body
    ).toContain(separately);
    expect(
      render(BookingReservationsScreen, {
        props: {
          data,
          form: {
            cancellationPreview: { ...cancellationPreview, expectedVersion: 2 }
          }
        }
      }).body
    ).not.toContain('Confirm cancellation');
  });
  it('shows attention and completed states without another cancellation form', () => {
    for (const delivery of ['attention', 'completed'] as const) {
      const state =
        delivery === 'completed'
          ? ('completed' as const)
          : ('collection-stopped' as const);
      const result = render(BookingReservationsScreen, {
        props: {
          data: {
            ...data,
            cancellation: {
              available: true,
              progress: {
                state,
                delivery,
                requestedAt: '2026-09-28T10:00:00.000Z',
                completedAt:
                  delivery === 'completed' ? '2026-09-28T11:00:00.000Z' : null
              }
            }
          }
        }
      }).body;
      expect(result).toContain(
        delivery === 'completed' ? 'dates released' : 'operator attention'
      );
      expect(result).toContain('Refresh status');
      expect(result).not.toContain('?/cancelReservation');
      expect(result).not.toContain('?/previewCancellation');
    }
  });
  it('keeps cancellation inert when the installation has not opted in', () => {
    const result = render(BookingReservationsScreen, {
      props: { data: { ...data, cancellation: { available: false } } }
    }).body;
    expect(result).not.toContain('Review cancellation');
    expect(result).not.toContain('Confirm cancellation');
  });
});

describe('changing the price after booking SSR', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const selected = {
    id,
    arrival: '2026-10-03',
    departure: '2026-10-06',
    confirmedAt: '2026-09-23T08:00:00.000Z',
    state: 'confirmed' as const,
    version: 1
  };
  const currentPrice: BookingReservationPrice = {
    reservationId: id,
    intakeId: null,
    reservationState: 'confirmed',
    currency: 'PLN',
    quotedTotalMinor: 50_000,
    totalMinor: 43_000,
    adults: 3,
    children: 0,
    pets: 0,
    payments: { paidMinor: 50_000, refundedMinor: 0, outstandingMinor: 0 },
    adjustments: [
      {
        id: '00000000-0000-4000-8000-000000000003',
        sequence: 1,
        kind: 'discount',
        basisPoints: 1_400,
        deltaMinor: -7_000,
        totalMinor: 43_000,
        adults: 3,
        children: 0,
        pets: 0,
        reason: '<b>Late</b> check-in',
        state: 'applied',
        balanceChangeMinor: 0,
        refundMinor: 7_000,
        refundState: 'failed',
        refundedMinor: 0,
        createdAt: '2026-09-28T10:00:00.000Z'
      }
    ]
  };
  const data = {
    reference: '',
    items: [selected],
    selected,
    mutationRequestId: '00000000-0000-4000-8000-000000000002',
    price: {
      resourceLabel: 'House',
      timezone: 'Europe/Warsaw',
      currency: 'PLN',
      adults: 2,
      children: 0,
      pets: 0,
      accommodation: 50_000,
      fees: 0,
      discount: 0,
      total: 50_000
    },
    currentPrice
  };
  const html = (
    props: Partial<BookingAdminReservationPage> = {},
    form?: BookingAdminReservationActionData
  ) =>
    render(BookingReservationsScreen, {
      props: { data: { ...data, ...props }, form }
    }).body;

  it('lists each change with its reason and a refund that did not arrive', () => {
    const body = html();
    expect(body).toContain('Discount 14%');
    expect(body).toContain('&lt;b>Late&lt;/b> check-in');
    expect(body).toMatch(/A refund of PLN\s70\.00 did not reach the guest/u);
    expect(body).toMatch(/Price now[\s\S]*?PLN\s430\.00/u);
    // The guests shown are the present ones, not those of the quote.
    expect(body).toMatch(/Adults<\/dt>\s*<dd[^>]*>3<\/dd>/u);
    for (const kind of ['discount', 'charge', 'guests'])
      expect(body).toContain(`name="kind" value="${kind}"`);
    expect(body).not.toContain('?/adjustPrice');
  });

  it('confirms only a preview of the reservation on the page', () => {
    const pricePreview = {
      change: { kind: 'charge' as const, amountMinor: 4_000 },
      reason: 'Extra bed',
      requestId: '00000000-0000-4000-8000-000000000004',
      result: {
        reservationId: id,
        intakeId: null,
        currency: 'PLN',
        previousTotalMinor: 43_000,
        deltaMinor: 4_000,
        totalMinor: 47_000,
        adults: 3,
        children: 0,
        pets: 0,
        payments: {
          balanceChangeMinor: 4_000,
          outstandingMinor: 4_000,
          refundMinor: 0
        }
      }
    };
    const body = html({}, { pricePreview });
    expect(body).toContain('?/adjustPrice');
    expect(body).toContain('name="reviewedTotalMinor" value="47000"');
    expect(body).toContain('name="reviewedRefundMinor" value="0"');
    expect(body).toContain('Extra bed');
    expect(body).not.toContain('?/previewPrice');
    expect(
      html(
        {},
        {
          pricePreview: {
            ...pricePreview,
            result: { ...pricePreview.result, reservationId: 'another' }
          }
        }
      )
    ).not.toContain('?/adjustPrice');
  });

  it('returns a refused draft to its own form and explains it', () => {
    const body = html(
      {},
      {
        priceDraft: {
          bookingId: id,
          kind: 'charge',
          values: { amount: '12,345', reason: 'Extra bed' },
          error: 'invalid'
        }
      }
    );
    expect(body).toContain('Check the amounts and the number of guests');
    expect(body.match(/value="12,345"/gu)).toHaveLength(1);
    expect(body.match(/value="Extra bed"/gu)).toHaveLength(1);
    expect(body.match(/<details[^>]* open/gu)).toHaveLength(1);
  });

  it('shows a booking that waits for its first payment', () => {
    const intakeId = '00000000-0000-4000-8000-000000000005';
    const awaiting = {
      intakeId,
      resourceLabel: 'Garden <i>suite</i>',
      timezone: 'Europe/Warsaw',
      arrival: '2026-11-01',
      departure: '2026-11-03',
      adults: 2,
      children: 1,
      pets: 0,
      currency: 'PLN',
      totalMinor: 50_000,
      paidMinor: 0,
      dueMinor: 20_000,
      payBy: '2026-10-05T10:00:00.000Z',
      createdAt: '2026-10-01T10:00:00.000Z'
    };
    const body = html(
      {
        selected: undefined,
        price: undefined,
        awaiting: [awaiting],
        selectedAwaiting: awaiting,
        currentPrice: {
          ...currentPrice,
          reservationId: null,
          intakeId,
          reservationState: 'awaiting-payment',
          adjustments: []
        }
      },
      {
        priceDraft: {
          bookingId: intakeId,
          kind: 'discount',
          values: { amount: '400' },
          error: 'first-payment'
        }
      }
    );
    expect(body).toContain(`?intakeId=${intakeId}#reservation-detail`);
    expect(body).toContain('Garden &lt;i>suite&lt;/i>');
    expect(body).toMatch(/First payment<\/dt>\s*<dd[^>]*>PLN\s200\.00/u);
    expect(body).toMatch(/Payment due by[\s\S]*?12:00/u);
    expect(body).toContain('This would change the first payment');
    expect(body).toContain(`name="intakeId" value="${intakeId}"`);
    expect(body).toContain(`?/previewPrice&amp;intakeId=${intakeId}`);
    expect(body).not.toContain('name="requestId"');
    expect(html({ awaiting: null })).toContain(
      'Bookings waiting for payment are temporarily unavailable.'
    );
    expect(html({ awaiting: [] })).not.toContain(
      'Waiting for the first payment'
    );
  });

  it('offers no change while one is under way, or when the price is unknown', () => {
    for (const body of [
      html({
        currentPrice: { ...currentPrice, blockedBy: 'adjustment-pending' }
      }),
      html({ currentPrice: null })
    ])
      expect(body).not.toContain('?/previewPrice');
    expect(html({ currentPrice: null })).toContain(
      'The present price and payments are temporarily unavailable.'
    );
  });
});

describe('Booking reservations administration screen', () => {
  it('renders the reservation list with the communication delivery status the screen load returns', () => {
    page.data.interfaceLanguage = 'pl';
    const { body } = render(BookingReservationsAdminScreen, {
      props: {
        data: {
          canCheckIn: false,
          mutationRequestId: '0a37f58e-433e-4f94-933c-712088449a94',
          reference: '',
          items: [],
          communicationDelivery: { items: [], unavailable: true }
        }
      }
    });
    expect(body).toContain('Rezerwacje');
    expect(body).toContain('Status wiadomości jest chwilowo niedostępny.');
  });

  it('is the component the reservations screen mounts', async () => {
    const load = bookingAdminScreenComponents[
      'booking.admin.reservations.screen'
    ] as unknown as () => Promise<{ default: unknown }>;
    expect((await load()).default).toBe(BookingReservationsAdminScreen);
  });
});
