import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';
import { adminNavigationRuntime } from '@carlinacms/sveltekit/server/admin/module-runtime';

/** Mount the reservation route when selecting this runtime in an installation. */
export function createBookingApplicationRuntime(): ApplicationModuleRuntime {
  return adminNavigationRuntime('booking', [
    {
      id: 'booking.admin.reservations.navigation',
      moduleId: 'booking',
      label: 'Reservations',
      labels: { pl: 'Rezerwacje', de: 'Reservierungen' },
      href: '/admin/booking/reservations',
      icon: 'calendar',
      role: 'admin'
    }
  ]);
}
export const bookingApplicationRuntime = createBookingApplicationRuntime();
