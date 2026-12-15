import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';
/** Mount the reservation route when selecting this runtime in an installation. */
export function createBookingApplicationRuntime(): ApplicationModuleRuntime {
  return {
    moduleId: 'booking',
    async adminNavigation() {
      return [
        {
          id: 'booking.admin.reservations.navigation',
          moduleId: 'booking',
          label: 'Reservations',
          labels: { pl: 'Rezerwacje', de: 'Reservierungen' },
          href: '/admin/booking/reservations',
          icon: 'calendar',
          role: 'admin'
        }
      ];
    }
  };
}
export const bookingApplicationRuntime = createBookingApplicationRuntime();
