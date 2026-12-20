import type { CmsModule } from '@carlinacms/core/cms-registry';

/**
 * Schema- and route-free integration contribution. Installation composition
 * owns OAuth callback, notification ingress, durable sync, and credential
 * encryption surfaces explicitly.
 */
export const googleCalendarCmsModule = {
  id: 'google-calendar',
  label: 'Google Calendar',
  version: '1.0.0',
  engineVersion: '^0.12.1',
  dependencies: [
    { id: 'core', version: '^1.0.0' },
    { id: 'calendar', version: '^1.0.0' }
  ],
  operations: []
} as const satisfies CmsModule;
