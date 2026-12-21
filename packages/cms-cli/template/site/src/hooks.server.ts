import '#lib/site/application.ts';
import { building } from '$app/env';
import { createSiteHandle } from '@carlinacms/sveltekit/server/site-handle';
import { auth } from '#lib/site/server/auth.ts';
import { formActionSources } from '#lib/site/server/form-action-policy.ts';

export const handle = createSiteHandle({ auth, building, formActionSources });
