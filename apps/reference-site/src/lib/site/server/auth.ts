import { createCmsAuth } from '@carlinacms/sveltekit/server/auth';
import { configureCmsAuth } from '@carlinacms/sveltekit/server/auth-context';
import { northstarSiteDefinition } from '../definition';

export const auth = configureCmsAuth(createCmsAuth(northstarSiteDefinition));
