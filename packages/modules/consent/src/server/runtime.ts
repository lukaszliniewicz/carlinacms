import { adminNavigationRuntime } from '@carlinacms/sveltekit/server/admin/module-runtime';

/** Private navigation only; installations still mount the actual route explicitly. */
export const consentCatalogueAdminRuntime = adminNavigationRuntime(
  'consent-catalogue-admin',
  [
    {
      id: 'consent.admin.navigation',
      moduleId: 'consent',
      label: 'Consent',
      labels: { pl: 'Zgody', de: 'Einwilligungen' },
      href: '/admin/consent',
      icon: 'shield-check',
      role: 'admin'
    }
  ]
);
