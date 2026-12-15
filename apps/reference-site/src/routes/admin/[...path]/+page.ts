import { createAdminScreenLoad } from '@carlinacms/sveltekit/admin/screens';
import { selectedAdminScreenComponents } from '$lib/site/selected-admin-screens';

export const load = createAdminScreenLoad(selectedAdminScreenComponents);
