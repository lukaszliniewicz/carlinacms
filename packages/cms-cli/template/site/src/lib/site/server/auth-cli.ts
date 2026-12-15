import { createCmsSchemaAuth } from '@carlinacms/sveltekit/server/auth-cli';
import { siteDefinition } from '../definition';

export const auth = createCmsSchemaAuth(siteDefinition);
