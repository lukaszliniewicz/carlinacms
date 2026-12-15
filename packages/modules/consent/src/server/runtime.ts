import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';

/** Private navigation only; installations still mount the actual route explicitly. */
export const consentCatalogueAdminRuntime = Object.freeze({
  moduleId: 'consent-catalogue-admin',
  async adminNavigation() {
    return [
      {
        id: 'consent.admin.navigation',
        moduleId: 'consent',
        label: 'Consent',
        labels: { pl: 'Zgody', de: 'Einwilligungen' },
        href: '/admin/consent',
        icon: 'shield-check',
        role: 'admin' as const
      }
    ];
  }
}) satisfies ApplicationModuleRuntime;
