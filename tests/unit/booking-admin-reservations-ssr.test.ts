// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { page } from '$app/state';
import { render } from 'svelte/server';
import BookingReservationsScreen from '@carlinacms/module-booking/components/BookingReservationsScreen.svelte';
import BookingReservationsAdminScreen from '@carlinacms/module-booking/components/BookingReservationsAdminScreen.svelte';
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
