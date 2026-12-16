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

const firstPartyModules: readonly CmsModule[] = [
  coreCmsModule,
  bookingCmsModule,
  calendarCmsModule,
  consentCmsModule,
  contactCmsModule,
  crmCmsModule,
  documentationCmsModule,
  newsCmsModule,
  paymentsCmsModule,
  peopleCmsModule,
  altchaCmsModule,
  googleCalendarCmsModule,
  iCalendarAvailabilityCmsModule,
  stripeCheckoutCmsModule,
  turnstileCmsModule
];

/**
 * Operations that neither offer a transport nor say in `adapters.omitted`
 * why they leave it out. The list may only shrink: add the adapter or the
 * reason, then delete the entry. A new gap fails this test.
 */
const knownGaps: Readonly<Record<string, readonly OperationTransport[]>> = {
  'page.validate': ['rest'],
  'page.update-pair': ['rest', 'mcp'],
  'page.publish-pair': ['rest', 'mcp'],
  'page.revert-to-published': ['rest'],
  'calendar.connection.list': ['rest', 'mcp'],
  'calendar.connection.read': ['rest', 'mcp'],
  'calendar.event.list': ['rest', 'mcp'],
  'calendar.publication.list': ['rest', 'mcp'],
  'consent.document-version.publish': ['rest', 'mcp'],
  'consent.document-version.retire': ['rest', 'mcp'],
  'news.article.unpublish': ['rest']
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
    expect(firstPartyModules).toHaveLength(packages.length + 1);
  });

  it('lists only operations that exist', () => {
    const ids = new Set(operations.map((operation) => operation.id));
    expect(Object.keys(knownGaps).filter((id) => !ids.has(id))).toEqual([]);
  });
});
