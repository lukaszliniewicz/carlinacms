import { readStarterManifest } from '../../scripts/verification/crm-starter/manifest.mjs';
import { compactCode } from '../helpers/source-contracts';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  bookingPaymentRepository,
  bookingPublicReservationRuntime
} from '@carlinacms/module-booking/server/contribution';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import {
  materializeProfile,
  recordedRecipes
} from '../helpers/profile-recipes';
import { selectedCmsModules } from '../fixtures/profiles/crm-consent-booking-payments/src/lib/site/selected-modules';
import {
  booking,
  selectedContributions
} from '../fixtures/profiles/crm-consent-booking-payments/src/lib/site/server/selected-contributions';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const profile = 'crm-consent-booking-payments';
const key = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

// The engine reads none of the site fields beyond localization, ids and the
// sender Booking's mail delivery uses.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

function configuredEnvironment(): NodeJS.ProcessEnv {
  return {
    ALTCHA_MASTER_SECRET: 'correct horse battery staple has enough bytes',
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
      'booking-operations@example.invalid',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.invalid',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-current',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'booking-current', key: key(16) }
    ]),
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: key(22) }
    ]),
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: key(21),
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '600',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'booking-public-v1',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
      '11111111-1111-4111-8111-111111111111',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: key(24) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
    CONSENT_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'consent-csrf-current', key: key(5) }
    ]),
    CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
    CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: key(7),
    CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
    CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
      { id: 'consent-current', key: key(4) }
    ]),
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([{ id: 'crm-current', key: key(1) }]),
    CRM_RECTIFICATION_HMAC_KEY: key(3),
    ORIGIN: 'https://example.test'
  };
}

/**
 * The overlay's own contribution list over a stub database; Payments checks
 * the database's shape when it binds, and nothing here queries it.
 */
function composeOverlay(environment: NodeJS.ProcessEnv): SiteComposition {
  return composeSite({
    site,
    registry: {
      hasModule: (id: string) =>
        selectedCmsModules.some((module) => module.id === id)
    },
    database: () => ({
      execute: vi.fn(),
      select: vi.fn(),
      transaction: vi.fn()
    }),
    contributions: selectedContributions,
    environment: () => environment
  });
}

async function materializedSite() {
  const root = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-generated-crm-consent-booking-payments-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, profile);
  return { root, target };
}

describe('generated CRM, Consent, Booking, and Payments creation profile', () => {
  it('materializes the explicit provider-neutral Payments composition', async () => {
    const { root, target } = await materializedSite();
    try {
      const read = (relative: string) =>
        readFile(path.join(target, relative), 'utf8');
      const manifest = JSON.parse(await read('package.json'));
      const adoption = JSON.parse(await read('carlinacms.schema.json'));
      const feature = await readStarterManifest(packageDirectory, profile);
      const modules = await read('src/lib/site/selected-modules.ts');
      const schema = await read('src/lib/site/server/selected-schema.ts');
      const contributions = await read(
        'src/lib/site/server/selected-contributions.ts'
      );
      const screens = await read('src/lib/site/selected-admin-screens.ts');

      expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/integration-altcha': platformVersion,
        '@carlinacms/module-booking': platformVersion,
        '@carlinacms/module-consent': platformVersion,
        '@carlinacms/module-crm': platformVersion,
        '@carlinacms/module-payments': platformVersion
      });
      expect(manifest.carlinacms.schema.owners).toMatchObject({
        '@carlinacms/integration-altcha': 1,
        '@carlinacms/module-booking': 23,
        '@carlinacms/module-consent': 8,
        '@carlinacms/module-crm': 6,
        '@carlinacms/module-payments': 3
      });
      expect(
        adoption.owners['@carlinacms/module-payments'].adoptedMigrations
      ).toEqual([
        '@carlinacms/module-payments:0001',
        '@carlinacms/module-payments:0002',
        '@carlinacms/module-payments:0003'
      ]);
      expect(
        Object.values(adoption.owners).flatMap(
          (owner) =>
            (owner as { readonly adoptedMigrations?: readonly string[] })
              .adoptedMigrations ?? []
        )
      ).toHaveLength(50);
      expect(
        feature.files.map((entry: { target: string }) => entry.target)
      ).toEqual(
        [...feature.files]
          .map((entry: { target: string }) => entry.target)
          .sort()
      );
      // The base durable-work worker runs the Booking and Payments handlers.
      expect(manifest.scripts['booking:worker']).toBeUndefined();
      expect(manifest.scripts['durable-work:worker']).toBe(
        'tsx scripts/durable-work-worker.ts'
      );

      expect(modules).toContain('paymentsCmsModule');
      expect(modules).toContain('altchaCmsModule');
      expect(schema).toContain('@carlinacms/module-payments/server/db-schema');
      expect(schema).toContain('@carlinacms/integration-altcha/db-schema');
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const selectedContributions = [ dataSubjectRetentionContribution(), consent, altchaContribution(), booking, paymentsContribution(), crmContribution() ]'
        )
      );
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const booking = bookingContribution({ publicReservation: true, payments: true })'
        )
      );
      expect(screens).toContain('...bookingAdminScreenComponents');
      expect(screens).toContain('...consentAdminScreenComponents');
      expect(screens).toContain('...crmAdminScreenComponents');
      expect(screens).not.toMatch(/\/server\//u);
      expect(
        [
          contributions,
          modules,
          schema,
          screens,
          JSON.stringify(manifest.dependencies)
        ].join('\n')
      ).not.toMatch(/stripe|paypal|adyen|checkout|provider ingress/iu);
      for (const retired of [
        'scripts/booking-communication-worker.ts',
        'src/lib/site/server/booking-communication-worker.ts',
        'src/lib/site/server/booking-config.ts',
        'src/lib/site/server/booking-public-reservation-config.ts',
        'src/lib/site/server/booking-public-reservation-coordinator.ts',
        'src/lib/site/server/consent-config.ts',
        'src/lib/site/server/crm-config.ts',
        'src/lib/site/server/crm-consent-booking-payments-composition.ts',
        'src/lib/site/server/crm-consent-booking-payments-database.ts',
        'src/routes/admin/booking/reservations/+page.server.ts',
        'src/routes/admin/consent/+page.server.ts',
        'src/routes/admin/crm/+page.server.ts',
        'src/lib/site/selected-capability-requirements.ts',
        'src/lib/site/server/selected-application-runtimes.ts',
        'src/lib/site/server/selected-capability-providers.ts',
        'src/lib/site/server/selected-operation-registrations.ts'
      ]) {
        await expect(access(path.join(target, retired))).rejects.toThrow();
      }
      for (const seam of ['quality/baselines/lint.json']) {
        expect(await read(seam)).toBe(
          await readFile(path.join(templateDirectory, seam), 'utf8')
        );
      }

      for (const route of [
        'src/routes/[locale]/booking/+page.server.ts',
        'src/routes/[locale]/privacy-settings/+page.server.ts',
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts'
      ])
        await expect(access(path.join(target, route))).resolves.toBeUndefined();
      const bookingRoute = await read(
        'src/routes/[locale]/booking/+page.server.ts'
      );
      // The page is Booking's factory call; the factory always resolves the
      // guest runtime of the route's own locale, which the recipe route tests
      // pin through this same file.
      expect(compactCode(bookingRoute)).toContain(
        compactCode("flow: 'request'")
      );
      expect(compactCode(bookingRoute)).not.toContain(
        compactCode('bookingPublicReservationRuntime(')
      );
      const pageFactory = await readFile(
        'packages/modules/booking/src/server/public-booking-page.ts',
        'utf8'
      );
      expect(compactCode(pageFactory)).toContain(
        compactCode(
          "bookingPublicReservationRuntime( bookingPublicServices( options, 'Booking is temporarily unavailable.' ), locale )"
        )
      );
      await expect(
        access(
          path.join(target, 'src/routes/[locale]/payments/+page.server.ts')
        )
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes retention with Payments before CRM and keeps the guest flow without hosted collection', () => {
    const composition = composeOverlay(configuredEnvironment());

    expect(composition.readiness().ready).toBe(true);
    const participants = composition.collect(
      dataSubjectRetentionParticipantCollection
    );
    expect(
      participants.map(
        (registration) => registration.participant.descriptor.participantId
      )
    ).toEqual(['consent', 'booking', 'payments', 'crm']);
    expect(
      participants.find(
        (registration) =>
          registration.anonymizationRole === 'identity-finalizer'
      )?.participant.descriptor.participantId
    ).toBe('crm');

    const services = composition.services(booking);
    expect(bookingPaymentRepository(services)).toBeDefined();
    // No provider offers hosted collection, so the guest flow has no payment step.
    expect(bookingPublicReservationRuntime(services).payment).toBeUndefined();
  });

  it('is deterministic and selectable through both CLI forms', async () => {
    const { root, target } = await materializedSite();
    try {
      const before = await readFile(path.join(target, 'package.json'), 'utf8');
      await materializeProfile(target, profile);
      await expect(
        readFile(path.join(target, 'package.json'), 'utf8')
      ).resolves.toBe(before);
    } finally {
      await rm(root, { recursive: true, force: true });
    }

    const cliRoot = await mkdtemp(
      path.join(tmpdir(), 'carlinacms-cli-crm-consent-booking-payments-')
    );
    try {
      for (const [name, flag] of [
        ['space', ['--with', profile]],
        ['equals', [`--with=${profile}`]]
      ] as const) {
        const target = path.join(cliRoot, name);
        await execute(
          process.execPath,
          ['packages/cms-cli/src/cli.mjs', 'create', target, ...flag],
          {
            cwd: process.cwd()
          }
        );
        const manifest = JSON.parse(
          await readFile(path.join(target, 'package.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
        expect(manifest.dependencies['@carlinacms/module-payments']).toBe(
          platformVersion
        );
      }
    } finally {
      await rm(cliRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
