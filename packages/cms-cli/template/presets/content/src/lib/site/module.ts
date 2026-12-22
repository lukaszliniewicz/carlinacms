import type { CmsModule } from '@carlinacms/core/cms-registry';
import { siteCollections } from './collections';

export const siteModule = {
  id: '__SITE_ID__',
  label: '__SITE_NAME__ site',
  version: '1.0.0',
  engineVersion: '^0.14.1',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  collections: siteCollections,
  contributions: [
    {
      id: '__SITE_ID__.route.home',
      moduleId: '__SITE_ID__',
      kind: 'public-route',
      description: 'Site-owned localized homepage.',
      path: '/:locale',
      methods: ['GET']
    },
    {
      id: '__SITE_ID__.route.posts',
      moduleId: '__SITE_ID__',
      kind: 'public-route',
      description: 'Site-owned localized posts list and detail pages.',
      path: '/:locale/posts',
      methods: ['GET']
    }
  ]
} as const satisfies CmsModule;
