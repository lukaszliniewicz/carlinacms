import type { AdminScreenComponents } from '@carlinacms/sveltekit/admin/screens';

/**
 * The components of module administration screens this site mounts, keyed by
 * contribution id. Northstar mounts none. This file reaches the browser:
 * import components lazily and nothing from a server module.
 */
export const selectedAdminScreenComponents: AdminScreenComponents = {};
