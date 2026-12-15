import type { AdminScreenComponents } from '@carlinacms/sveltekit/admin/screens';

/**
 * Creation overlays add the components of the administration screens their
 * contributions mount here, keyed by contribution id. This file reaches the
 * browser: import components lazily and nothing from a server module.
 */
export const selectedAdminScreenComponents: AdminScreenComponents = {};
