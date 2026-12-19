import { describe, expect, it } from 'vitest';
import { adminNavigationRuntime } from '@carlinacms/sveltekit/server/admin/module-runtime';
import type { AdminNavigationContribution } from '@carlinacms/core/application-runtime';

const entry: AdminNavigationContribution = {
  id: 'example.admin.navigation',
  moduleId: 'example',
  label: 'Example',
  labels: { pl: 'Przykład' },
  href: '/admin/example',
  icon: 'calendar',
  role: 'admin'
};

describe('admin navigation runtime', () => {
  it('returns the runtime id and its navigation entries', async () => {
    const runtime = adminNavigationRuntime('example-runtime', [entry]);
    expect(runtime.moduleId).toBe('example-runtime');
    expect(runtime.adminNavigation).toBeTypeOf('function');
    await expect(runtime.adminNavigation?.()).resolves.toEqual([entry]);
  });

  it('hands out a fresh array so a caller cannot change the runtime', async () => {
    const runtime = adminNavigationRuntime('example-runtime', [entry]);
    const first = await runtime.adminNavigation?.();
    expect(await runtime.adminNavigation?.()).not.toBe(first);
    await expect(runtime.adminNavigation?.()).resolves.toEqual([entry]);
  });
});
