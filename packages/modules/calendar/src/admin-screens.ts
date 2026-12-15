import {
  adminScreenComponent,
  type AdminScreenComponents
} from '@carlinacms/sveltekit/admin/screens';

/**
 * The components of the administration screens that
 * `calendarContribution()` mounts, keyed by contribution id, for the site's
 * administration screen load. Each component loads only when its screen
 * opens.
 */
export const calendarAdminScreenComponents: AdminScreenComponents =
  Object.freeze({
    'calendar.admin.screen': adminScreenComponent(
      () => import('./components/CalendarAdminScreen.svelte')
    ),
    'calendar.admin.setup.screen': adminScreenComponent(
      () => import('./components/CalendarChannelSetupScreen.svelte')
    )
  });
