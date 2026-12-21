import { createAdminScreenLoad } from '@carlinacms/sveltekit/admin/screens';
import { selectedAdminScreenComponents } from '#lib/site/selected-admin-screens.ts';

export const load = createAdminScreenLoad(selectedAdminScreenComponents);
