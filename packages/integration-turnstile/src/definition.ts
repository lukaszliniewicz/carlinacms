import type { CmsModule } from '@carlinacms/core/cms-registry';

/**
 * Schema- and route-free abuse-proof integration. An installation explicitly
 * mounts the widget and composes the server verifier into its public guard.
 */
export const turnstileCmsModule = {
  id: 'turnstile',
  label: 'Cloudflare Turnstile',
  version: '1.0.0',
  engineVersion: '^0.16.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: []
} as const satisfies CmsModule;
