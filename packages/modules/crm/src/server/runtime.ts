import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';

/** CRM contributes only a private administrator entry; it has no public runtime. */
export function createCrmApplicationRuntime(): ApplicationModuleRuntime {
  return {
    moduleId: 'crm',
    async adminNavigation() {
      return [
        {
          id: 'crm.admin.navigation',
          moduleId: 'crm',
          label: 'CRM',
          labels: { pl: 'CRM', de: 'CRM' },
          href: '/admin/crm',
          icon: 'contact-round',
          role: 'admin'
        }
      ];
    }
  };
}

export const crmApplicationRuntime = createCrmApplicationRuntime();
