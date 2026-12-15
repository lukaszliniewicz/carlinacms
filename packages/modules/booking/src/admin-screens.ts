import {
  adminScreenComponent,
  type AdminScreenComponents
} from '@carlinacms/sveltekit/admin/screens';

/**
 * The components of the administration screen that
 * `bookingContribution()` mounts, keyed by contribution id, for the site's
 * administration screen load. Each component loads only when its screen
 * opens.
 */
export const bookingAdminScreenComponents: AdminScreenComponents =
  Object.freeze({
    'booking.admin.reservations.screen': adminScreenComponent(
      () => import('./components/BookingReservationsAdminScreen.svelte')
    )
  });
