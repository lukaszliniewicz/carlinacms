import '$lib/site/application';
import { building } from '$app/environment';
import { createSiteHandle } from '@carlinacms/sveltekit/server/site-handle';
import { auth } from '$lib/site/server/auth';

export const handle = createSiteHandle({ auth, building });
