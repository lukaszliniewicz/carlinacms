import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  findOperationTransportGaps,
  type CmsModule,
  type OperationTransport
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { calendarCmsModule } from '@carlinacms/module-calendar/definition';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { contactCmsModule } from '@carlinacms/module-contact/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import { documentationCmsModule } from '@carlinacms/module-documentation/definition';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import { paymentsCmsModule } from '@carlinacms/module-payments/definition';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import { altchaCmsModule } from '@carlinacms/integration-altcha/definition';
import { googleCalendarCmsModule } from '@carlinacms/integration-google-calendar/definition';
import { iCalendarAvailabilityCmsModule } from '@carlinacms/integration-icalendar/definition';
import { stripeCheckoutCmsModule } from '@carlinacms/integration-stripe-checkout/definition';
import { turnstileCmsModule } from '@carlinacms/integration-turnstile/definition';

/**
 * Every first-party module and integration, keyed by its directory under
 * `packages/`. The keys must match the directory listing and the module ids
 * must be unique, so a package can be neither left out nor imported twice.
 */
const packagedModules: Readonly<Record<string, CmsModule>> = {
  'modules/booking': bookingCmsModule,
  'modules/calendar': calendarCmsModule,
  'modules/consent': consentCmsModule,
  'modules/contact': contactCmsModule,
  'modules/crm': crmCmsModule,
  'modules/documentation': documentationCmsModule,
  'modules/news': newsCmsModule,
  'modules/payments': paymentsCmsModule,
  'modules/people': peopleCmsModule,
  'integration-altcha': altchaCmsModule,
  'integration-google-calendar': googleCalendarCmsModule,
  'integration-icalendar': iCalendarAvailabilityCmsModule,
  'integration-stripe-checkout': stripeCheckoutCmsModule,
  'integration-turnstile': turnstileCmsModule
};

const firstPartyModules: readonly CmsModule[] = [
  coreCmsModule,
  ...Object.values(packagedModules)
];

/**
 * Operations that neither offer a transport nor say in `adapters.omitted`
 * why they leave it out. The list may only shrink: add the adapter or the
 * reason, then delete the entry. A new gap fails this test.
 */
const knownGaps: Readonly<Record<string, readonly OperationTransport[]>> = {
  'calendar.connection.list': ['rest', 'mcp'],
  'calendar.connection.read': ['rest', 'mcp'],
  'calendar.event.list': ['rest', 'mcp'],
  'calendar.publication.list': ['rest', 'mcp'],
  'consent.document-version.publish': ['rest', 'mcp'],
  'consent.document-version.retire': ['rest', 'mcp']
};

describe('operation transport parity', () => {
  const operations = firstPartyModules.flatMap(
    (module) => module.operations ?? []
  );

  it('declares every REST and MCP gap in first-party operations', () => {
    const gaps: Record<string, OperationTransport[]> = {};
    for (const gap of findOperationTransportGaps(operations))
      (gaps[gap.operationId] ??= []).push(gap.transport);

    expect(gaps).toEqual(knownGaps);
  });

  it('covers every first-party module and integration package', () => {
    const packages = [
      ...readdirSync('packages/modules').map((name) => `modules/${name}`),
      ...readdirSync('packages').filter((name) =>
        name.startsWith('integration-')
      )
    ];
    expect(Object.keys(packagedModules).sort()).toEqual(packages.sort());
    const ids = firstPartyModules.map((module) => module.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(coreCmsModule.id).toBe('core');
  });

  it('lists only operations that exist', () => {
    const ids = new Set(operations.map((operation) => operation.id));
    expect(Object.keys(knownGaps).filter((id) => !ids.has(id))).toEqual([]);
  });
});
