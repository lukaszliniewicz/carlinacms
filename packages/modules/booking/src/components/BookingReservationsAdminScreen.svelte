<script lang="ts">
  import BookingCommunicationStatus from './BookingCommunicationStatus.svelte';
  import BookingReservationsScreen from './BookingReservationsScreen.svelte';
  import type {
    BookingAdminReservationPage,
    BookingAdminReservationActionData
  } from '../admin-reservation-types';
  import type { BookingCommunicationStatusItems } from '../server/admin-communication';
  const {
    data,
    form
  }: {
    data: BookingAdminReservationPage & {
      readonly communicationDelivery: {
        readonly items: BookingCommunicationStatusItems;
        readonly unavailable: boolean;
      };
    };
    form?: BookingAdminReservationActionData | null;
  } = $props();
</script>

<BookingReservationsScreen {data} {form} />

<BookingCommunicationStatus {...data.communicationDelivery} />
