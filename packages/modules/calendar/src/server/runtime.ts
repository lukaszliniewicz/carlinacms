import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';
import { adminNavigationRuntime } from '@carlinacms/sveltekit/server/admin/module-runtime';

/** Mount the private Calendar administration navigation when selected. */
export function createCalendarApplicationRuntime(): ApplicationModuleRuntime {
  return adminNavigationRuntime('calendar', [
    {
      id: 'calendar.admin.navigation',
      moduleId: 'calendar',
      label: 'Calendar',
      labels: { pl: 'Kalendarz', de: 'Kalender' },
      href: '/admin/calendar',
      icon: 'calendar',
      role: 'admin'
    }
  ]);
}

export const calendarApplicationRuntime = createCalendarApplicationRuntime();
