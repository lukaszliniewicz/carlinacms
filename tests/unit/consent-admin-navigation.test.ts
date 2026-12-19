import { describe, expect, it } from 'vitest';
import { consentCatalogueAdminRuntime } from '@carlinacms/module-consent/server/runtime';

describe('Consent admin navigation', () => {
  it('contributes the private Consent catalogue entry', async () => {
    await expect(
      consentCatalogueAdminRuntime.adminNavigation?.()
    ).resolves.toEqual([
      {
        id: 'consent.admin.navigation',
        moduleId: 'consent',
        label: 'Consent',
        labels: { pl: 'Zgody', de: 'Einwilligungen' },
        href: '/admin/consent',
        icon: 'shield-check',
        role: 'admin'
      }
    ]);
  });
});
