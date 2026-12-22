import type { CmsModule } from '@carlinacms/core/cms-registry';

/**
 * Self-hosted proof-of-work contribution. Installation composition explicitly
 * mounts a challenge route, widget, durable store, and public guard verifier.
 */
export const altchaCmsModule = {
  id: 'altcha',
  label: 'ALTCHA proof of work',
  version: '1.0.0',
  engineVersion: '^0.15.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: []
} as const satisfies CmsModule;
