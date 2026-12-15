import '$lib/site/application';
import { building } from '$app/environment';
import { createSiteHandle } from '@carlinacms/sveltekit/server/site-handle';
import { auth } from '$lib/site/server/auth';
import { formActionSources } from '$lib/site/server/form-action-policy';

export const handle = createSiteHandle({ auth, building, formActionSources });
