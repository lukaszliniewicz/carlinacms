import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  findOperationTransportGaps,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import { ADMINISTRATOR_API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  AGENT_SCOPE_PROFILES,
  DEFAULT_AGENT_SCOPES
} from '@carlinacms/sveltekit/server/api/scopes';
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

describe('operation transport parity', () => {
  const operations = firstPartyModules.flatMap(
    (module) => module.operations ?? []
  );

  it('offers REST and MCP for every first-party operation, or says why not', () => {
    // Add the adapter or an `adapters.omitted` reason; a gap fails here.
    expect(findOperationTransportGaps(operations)).toEqual([]);
  });

  it('writes a non-empty reason for every omitted transport', () => {
    const missing: string[] = [];
    for (const operation of operations) {
      for (const transport of ['rest', 'mcp'] as const) {
        const reason = operation.adapters?.omitted?.[transport];
        if (reason !== undefined && reason.trim() === '') {
          missing.push(`${operation.id} ${transport}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('names the attestation when REST is omitted for an attested operation', () => {
    const unattributed = operations
      .filter(
        (operation) =>
          operation.policy.attestation === 'operator' &&
          !operation.adapters?.rest &&
          !/attestation/u.test(operation.adapters?.omitted?.rest ?? '')
      )
      .map((operation) => operation.id);
    expect(unattributed).toEqual([]);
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
});

/**
 * Maintainer decision M11: everything a role can do in the admin interface
 * is available through MCP to a credential of that role, and high-impact
 * commands need the operator's explicit attestation.
 *
 * The one exception, decided on 2026-12-29: only a person signed in to the
 * admin interface changes what a connected app may do, because an agent with
 * a tool for it could widen its own access.
 */
describe('operation automation parity', () => {
  const personOnly = ['credential.oauth-grant.update'];
  const operations = firstPartyModules.flatMap(
    (module) => module.operations ?? []
  );

  it('leaves no other first-party operation human-only', () => {
    expect(
      operations
        .filter((operation) => operation.policy.automation === 'human-only')
        .map((operation) => operation.id)
    ).toEqual(personOnly);
  });

  it('offers through MCP every other operation the admin interface runs', () => {
    expect(
      operations
        .filter(
          (operation) =>
            operation.adapters?.ui &&
            !(
              operation.policy.audiences.includes('api') &&
              operation.adapters.mcp
            )
        )
        .map((operation) => operation.id)
    ).toEqual(personOnly);
  });

  it('requires the operator attestation for every permanent deletion or merge', () => {
    expect(
      operations
        .filter(
          (operation) =>
            operation.kind === 'command' &&
            operation.policy.sideEffect === 'destructive' &&
            operation.policy.attestation !== 'operator'
        )
        .map((operation) => operation.id)
    ).toEqual([]);
  });

  it('gives every attested operation an MCP tool and an administrator scope', () => {
    const attested = operations.filter(
      (operation) => operation.policy.attestation === 'operator'
    );
    expect(attested.length).toBeGreaterThan(0);
    for (const operation of attested) {
      expect(
        operation.adapters?.mcp,
        `${operation.id} MCP adapter`
      ).toBeDefined();
      expect(
        operation.policy.scopes.some((scope) =>
          (ADMINISTRATOR_API_SCOPES as readonly string[]).includes(scope)
        ),
        `${operation.id} administrator scope`
      ).toBe(true);
    }
  });

  it('keeps content:delete out of every default credential preset', () => {
    const presets = [
      { name: 'DEFAULT_AGENT_SCOPES', scopes: DEFAULT_AGENT_SCOPES },
      ...Object.entries(AGENT_SCOPE_PROFILES).map(([name, scopes]) => ({
        name,
        scopes
      }))
    ];
    expect(
      presets.filter(({ scopes }) =>
        (scopes as readonly string[]).includes('content:delete')
      )
    ).toEqual([]);
  });
});
