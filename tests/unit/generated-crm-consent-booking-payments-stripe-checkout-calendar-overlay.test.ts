import { compactCode } from '../helpers/source-contracts';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  materializeProfile,
  recordedRecipes,
  profileManifest
} from '../helpers/profile-recipes';

const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const profile = 'crm-consent-booking-payments-stripe-checkout-calendar';
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;

async function materializedSite() {
  const root = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-calendar-profile-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, profile);
  return { root, target };
}

describe('generated Calendar booking profile', () => {
  it('inherits the complete Stripe profile and adds only explicit Calendar seams', async () => {
    const { root, target } = await materializedSite();
    try {
      const read = (relative: string) =>
        readFile(path.join(target, relative), 'utf8');
      const feature = await profileManifest(profile);
      const manifest = JSON.parse(await read('package.json'));
      const adoption = JSON.parse(await read('carlinacms.schema.json'));
      const modules = await read('src/lib/site/selected-modules.ts');
      const contributions = await read(
        'src/lib/site/server/selected-contributions.ts'
      );
      const screens = await read('src/lib/site/selected-admin-screens.ts');
      const scheduler = await read('scripts/calendar-channel-scheduler.ts');
      const feedRoute = await read(
        'src/routes/availability/calendar/[token].ics/+server.ts'
      );

      // The Calendar recipe needs the complete Stripe composition and adds
      // only its scheduler and availability feed as files of its own.
      expect(recordedRecipes(profile)).toEqual([
        'booking',
        'calendar',
        'consent',
        'crm',
        'payments',
        'stripe-checkout'
      ]);
      const recipe = JSON.parse(
        await readFile(
          path.join(packageDirectory, 'template/recipes/calendar/recipe.json'),
          'utf8'
        )
      );
      expect(recipe.requires).toEqual(['stripe-checkout']);
      expect(
        recipe.files.map((file: { target: string }) => file.target)
      ).toEqual([
        'scripts/calendar-channel-scheduler.ts',
        'src/routes/availability/calendar/[token].ics/+server.ts'
      ]);
      expect(
        feature.files.map((file: { target: string }) => file.target)
      ).toEqual(
        expect.arrayContaining([
          'scripts/calendar-channel-scheduler.ts',
          'src/routes/availability/calendar/[token].ics/+server.ts'
        ])
      );
      expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/integration-altcha': platformVersion,
        '@carlinacms/integration-google-calendar': platformVersion,
        '@carlinacms/integration-icalendar': platformVersion,
        '@carlinacms/integration-stripe-checkout': platformVersion,
        '@carlinacms/module-booking': platformVersion,
        '@carlinacms/module-calendar': platformVersion,
        '@carlinacms/module-payments': platformVersion
      });
      // The base durable-work worker runs the channel deliveries; the
      // scheduler only queues them.
      expect(manifest.scripts).toMatchObject({
        'calendar:scheduler': 'tsx scripts/calendar-channel-scheduler.ts',
        'durable-work:worker': 'tsx scripts/durable-work-worker.ts'
      });
      expect(manifest.scripts['booking:worker']).toBeUndefined();
      expect(adoption.owners['@carlinacms/module-booking'].schemaVersion).toBe(
        23
      );
      expect(
        adoption.owners['@carlinacms/integration-altcha'].adoptedMigrations
      ).toEqual(['@carlinacms/integration-altcha:0001']);
      expect(adoption.owners['@carlinacms/module-calendar']).toEqual({
        schemaVersion: 2,
        mode: 'site-history',
        sourceJournal: 'drizzle/meta/_journal.json',
        adoptedMigrations: [
          '@carlinacms/module-calendar:0001',
          '@carlinacms/module-calendar:0002'
        ]
      });
      expect(modules).toContain('calendarCmsModule');
      expect(modules).toContain('altchaCmsModule');
      expect(modules).toContain('googleCalendarCmsModule');
      expect(modules).toContain('iCalendarAvailabilityCmsModule');

      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const selectedContributions = [ dataSubjectRetentionContribution(), consent, altchaContribution(), booking, paymentsContribution(), stripeCheckout, calendar, googleCalendarContribution(), icalendarContribution(), crmContribution() ]'
        )
      );
      expect(screens).toContain('...bookingAdminScreenComponents');
      expect(screens).toContain('...calendarAdminScreenComponents');
      expect(screens).toContain('...consentAdminScreenComponents');
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      await expect(
        access(path.join(target, 'src/routes/admin/calendar'))
      ).rejects.toThrow();

      expect(compactCode(scheduler)).toContain(
        compactCode('siteComposition.services(calendar).scheduler.run(')
      );
      expect(compactCode(feedRoute)).toContain(
        compactCode('siteComposition.services(calendar).feeds')
      );
      expect(feedRoute).toContain('publishICalendarAvailability');
      expect(feedRoute).toContain("'referrer-policy': 'no-referrer'");
      expect(feedRoute).toContain(
        "'x-robots-tag': 'noindex, nofollow, noarchive'"
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
