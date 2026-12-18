import type { CmsModule } from '@carlinacms/core/cms-registry';

export const siteModule = {
  id: '__SITE_ID__',
  label: '__SITE_NAME__ site',
  version: '1.0.0',
  engineVersion: '^0.10.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contributions: [
    {
      id: '__SITE_ID__.route.home',
      moduleId: '__SITE_ID__',
      kind: 'public-route',
      description: 'Site-owned localized homepage.',
      path: '/:locale',
      methods: ['GET']
    }
  ]
} as const satisfies CmsModule;
