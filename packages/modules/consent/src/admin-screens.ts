import {
  adminScreenComponent,
  type AdminScreenComponents
} from '@carlinacms/sveltekit/admin/screens';

/**
 * The components of the administration screen that
 * `consentContribution()` mounts, keyed by contribution id, for the site's
 * administration screen load. Each component loads only when its screen
 * opens.
 */
export const consentAdminScreenComponents: AdminScreenComponents =
  Object.freeze({
    'consent.admin.screen': adminScreenComponent(
      () => import('./components/ConsentAdminScreen.svelte')
    )
  });
