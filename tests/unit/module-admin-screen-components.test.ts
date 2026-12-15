import { describe, expect, it } from 'vitest';
import { bookingAdminScreenComponents } from '@carlinacms/module-booking/admin-screens';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { calendarAdminScreenComponents } from '@carlinacms/module-calendar/admin-screens';
import { calendarCmsModule } from '@carlinacms/module-calendar/definition';
import { consentAdminScreenComponents } from '@carlinacms/module-consent/admin-screens';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { crmAdminScreenComponents } from '@carlinacms/module-crm/admin-screens';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import type { AdminScreenComponents } from '@carlinacms/sveltekit/admin/screens';

const modules: readonly {
  readonly id: string;
  readonly contributions: readonly {
    readonly id: string;
    readonly kind: string;
  }[];
  readonly components: AdminScreenComponents;
}[] = [
  { ...crmCmsModule, components: crmAdminScreenComponents },
  { ...consentCmsModule, components: consentAdminScreenComponents },
  { ...bookingCmsModule, components: bookingAdminScreenComponents },
  { ...calendarCmsModule, components: calendarAdminScreenComponents }
];

describe('module administration screen components', () => {
  it.each(modules)(
    'maps every $id administration screen to a component that loads',
    async ({ contributions, components }) => {
      const screenIds = contributions
        .filter((contribution) => contribution.kind === 'admin-screen')
        .map((contribution) => contribution.id);
      expect(Object.keys(components).sort()).toEqual([...screenIds].sort());
      expect(Object.isFrozen(components)).toBe(true);
      for (const load of Object.values(components)) {
        const loaded = await load();
        expect(loaded.default).toBeTypeOf('function');
      }
    }
  );
});
