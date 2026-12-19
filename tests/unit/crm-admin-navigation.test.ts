import { describe, expect, it } from 'vitest';
import { crmApplicationRuntime } from '@carlinacms/module-crm/server/runtime';

describe('CRM admin navigation', () => {
  it('contributes the private CRM administration entry', async () => {
    await expect(crmApplicationRuntime.adminNavigation?.()).resolves.toEqual([
      {
        id: 'crm.admin.navigation',
        moduleId: 'crm',
        label: 'CRM',
        labels: { pl: 'CRM', de: 'CRM' },
        href: '/admin/crm',
        icon: 'contact-round',
        role: 'admin'
      }
    ]);
  });
});
