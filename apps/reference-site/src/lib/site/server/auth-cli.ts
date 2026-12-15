import { createCmsSchemaAuth } from '@carlinacms/sveltekit/server/auth-cli';
import { northstarSiteDefinition } from '../definition';

export const auth = createCmsSchemaAuth(northstarSiteDefinition);
