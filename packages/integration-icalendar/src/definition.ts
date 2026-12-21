import type { CmsModule } from '@carlinacms/core/cms-registry';

/**
 * Schema- and route-free integration contribution. Installation composition
 * explicitly chooses the inbound feed job and/or outbound bearer-feed route.
 */
export const iCalendarAvailabilityCmsModule = {
  id: 'icalendar-availability',
  label: 'iCalendar availability',
  version: '1.0.0',
  engineVersion: '^0.14.0',
  dependencies: [
    { id: 'core', version: '^1.0.0' },
    { id: 'calendar', version: '^1.0.0' }
  ],
  operations: []
} as const satisfies CmsModule;
