import '#lib/site/application.ts';
import { building } from '$app/env';
import { createSiteHandle } from '@carlinacms/sveltekit/server/site-handle';
import { auth } from '#lib/site/server/auth.ts';

export const handle = createSiteHandle({ auth, building });
