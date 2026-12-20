import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { getCmsApplicationContext } from '@carlinacms/core/application-context';
import { defineCapability } from '@carlinacms/core/capabilities';
import { createCapabilityContainer } from '@carlinacms/sveltekit/server/capabilities';
import {
  composeSite,
  defineContribution,
  entry
} from '@carlinacms/sveltekit/server/composition';
import {
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import * as siteSchema from '../src/lib/site/server/schema';
import { siteDefinition } from '../src/lib/site/definition';
import { siteCmsRegistry } from '../src/lib/site/registry';
import { selectedAdminScreenComponents } from '../src/lib/site/selected-admin-screens';
import { selectedCmsModules } from '../src/lib/site/selected-modules';
import {
  siteCapabilityRequirements,
  siteClockCapability,
  siteIdGeneratorCapability,
  type SiteClock
} from '../src/lib/site/capabilities';
import { getOperationRegistry } from '../src/lib/site/server/operations';
import { mcpApplication } from '../src/lib/site/server/mcp';
import { auth } from '../src/lib/site/server/auth';
import {
  createSiteCapabilityContainer,
  createSiteCapabilityHealthRuntime,
  createSiteCompositionHealthRuntime,
  siteCapabilityContainer
} from '../src/lib/site/server/capability-runtime';
import { applicationRuntime } from '../src/lib/site/server/application-runtime';
import { siteComposition } from '../src/lib/site/server/composition';
import { selectedDurableWorkHandlers } from '../src/lib/site/server/durable-work';

const expectedSiteId = '__SITE_ID__';
const selectedCmsModuleIds: readonly string[] = selectedCmsModules.map(
  (module: { readonly id: string }) => module.id
);
const selectedCmsModuleSource = selectedCmsModules;

describe('__SITE_NAME__ CarlinaCMS consumer', () => {
  it('owns its identity and composes the selected module seam', () => {
    const context = getCmsApplicationContext();
    expect(context.site).toBe(siteDefinition);
    expect(context.registry).toBe(siteCmsRegistry);
    expect(context.site.id).toBe(expectedSiteId);
    expect(context.site.organization.countryCode).toBe('__SITE_COUNTRY_CODE__');
    expect(context.site.mail.defaultFrom).toBe('__SITE_MAIL_FROM__');
    expect(context.registry.modules.map((module) => module.id)).toEqual([
      'core',
      expectedSiteId,
      ...selectedCmsModuleIds
    ]);
  });

  it('loads linked multilingual fallback pages', async () => {
    const page = await getPage('en', { slug: 'about' });
    expect(page?.h1).toBe('About this implementation');
    const variants = await getPageVariants(page!.pageGroupId);
    expect(variants.map((variant) => variant.locale)).toEqual(['en', 'pl']);
  });

  it('activates schema, publication, translation, media, SEO, and agent foundations', () => {
    expect(siteSchema).toHaveProperty('pages');
    expect(siteSchema).toHaveProperty('user');
    expect(siteCmsRegistry.mediaDerivatives.length).toBeGreaterThan(0);
    expect(getOperationRegistry().has('page.publish')).toBe(true);
    expect(getOperationRegistry().has('page.translate')).toBe(true);
    expect(mcpApplication.operationRegistry).toBe(getOperationRegistry());
    expect(auth.api).toHaveProperty('getSession');
    expect(auth.api).toHaveProperty('getOAuthClientPublic');
  });

  it('composes server-only site capabilities and reports safe readiness diagnostics', async () => {
    const fixedNow = new Date('2026-08-21T12:34:56.000Z');
    const testContainer = createSiteCapabilityContainer({
      clock: { now: () => fixedNow },
      idGenerator: { generate: () => 'test-site-id' }
    });

    expect(testContainer.evaluate(siteCapabilityRequirements).ready).toBe(true);
    expect(testContainer.resolve(siteClockCapability).now()).toBe(fixedNow);
    expect(testContainer.resolve(siteIdGeneratorCapability).generate()).toBe(
      'test-site-id'
    );

    const productionIds = [
      siteCapabilityContainer.resolve(siteIdGeneratorCapability).generate(),
      siteCapabilityContainer.resolve(siteIdGeneratorCapability).generate()
    ];
    expect(productionIds[0]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(productionIds[1]).not.toBe(productionIds[0]);
    expect(
      siteCapabilityContainer.resolve(siteClockCapability).now()
    ).toBeInstanceOf(Date);

    expect(applicationRuntime.modules.map((module) => module.moduleId)).toEqual(
      [
        expectedSiteId,
        'site-capabilities',
        'site-composition',
        'core.site-baseline',
        'core.durable-work',
        ...siteComposition.runtimes.map((module) => module.moduleId)
      ]
    );
    expect(applicationRuntime.modules.slice(5)).toEqual([
      ...siteComposition.runtimes
    ]);
    await expect(applicationRuntime.health()).resolves.toContainEqual(
      expect.objectContaining({
        id: 'site.health.capabilities',
        status: 'ok',
        details: { ready: true, diagnostics: [] }
      })
    );

    const missingHealth = await createSiteCapabilityHealthRuntime(
      createCapabilityContainer()
    ).health?.();
    expect(missingHealth).toMatchObject([
      {
        id: 'site.health.capabilities',
        status: 'error',
        details: { ready: false }
      }
    ]);
    expect(missingHealth?.[0]?.details?.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'site.clock', status: 'missing' }),
        expect.objectContaining({ id: 'site.id-generator', status: 'missing' })
      ])
    );

    const incompatibleClock = defineCapability<SiteClock>({
      id: 'site.clock',
      version: 2,
      description: 'An incompatible clock contract.'
    });
    const incompatibleContainer = createCapabilityContainer();
    incompatibleContainer.register(incompatibleClock, {
      capability: incompatibleClock,
      value: { now: () => fixedNow }
    });
    incompatibleContainer.register(siteIdGeneratorCapability, {
      capability: siteIdGeneratorCapability,
      value: { generate: () => 'test-site-id' }
    });
    const incompatibleHealth = await createSiteCapabilityHealthRuntime(
      incompatibleContainer
    ).health?.();
    expect(incompatibleHealth).toMatchObject([
      {
        status: 'error',
        details: {
          diagnostics: expect.arrayContaining([
            expect.objectContaining({
              id: 'site.clock',
              status: 'incompatible',
              requestedVersion: 1,
              availableVersion: 2
            })
          ])
        }
      }
    ]);
    expect(JSON.stringify(incompatibleHealth)).not.toContain('test-site-id');
  });

  it('composes the selected contributions into screens, health and durable work', async () => {
    // A contributed screen without a component would fail when it opens.
    expect(Object.keys(selectedAdminScreenComponents)).toEqual(
      expect.arrayContaining(
        siteComposition.adminScreens.map((screen) => screen.contribution)
      )
    );

    await expect(applicationRuntime.health()).resolves.toContainEqual(
      expect.objectContaining({
        id: 'site.health.composition',
        status: siteComposition.readiness().ready ? 'ok' : 'error'
      })
    );
    const failingHealth = await createSiteCompositionHealthRuntime({
      readiness: () => ({
        ready: false,
        capabilities: createCapabilityContainer().evaluate(
          siteCapabilityRequirements
        ),
        configuration: [
          { contribution: 'site-test', message: 'SITE_TEST_KEY is required.' }
        ]
      })
    }).health?.();
    expect(failingHealth).toMatchObject([
      {
        id: 'site.health.composition',
        status: 'error',
        details: {
          ready: false,
          // Diagnostics keep their identifying fields and drop the message.
          diagnostics: expect.arrayContaining([
            {
              id: 'site.clock',
              requestedVersion: 1,
              required: true,
              status: 'missing'
            }
          ]),
          configuration: [
            { contribution: 'site-test', message: 'SITE_TEST_KEY is required.' }
          ]
        }
      }
    ]);

    // The worker runs every contribution's handlers through one registry.
    const deliver = async () => undefined;
    const handlerContribution = (id: string, key: string) =>
      defineContribution({
        id,
        adds: [durableWorkHandlerCollection],
        bind: () => ({
          entries: [entry(durableWorkHandlerCollection, { [key]: deliver })]
        })
      });
    const workComposition = composeSite({
      site: siteDefinition,
      registry: siteCmsRegistry,
      database: () => {
        throw new Error('This composition has no database.');
      },
      contributions: [
        handlerContribution('site-test-first', 'site-test:first'),
        handlerContribution('site-test-second', 'site-test:second')
      ],
      environment: () => ({})
    });
    expect(Object.keys(selectedDurableWorkHandlers(workComposition))).toEqual([
      'site-test:first',
      'site-test:second'
    ]);
  });

  it('installs exactly the selected module and integration contributor packages', async () => {
    const manifest = JSON.parse(await readFile('package.json', 'utf8'));
    const selectedPackageNames: readonly string[] = (() => {
      const selectedCmsModules: readonly { readonly id: string }[] =
        selectedCmsModuleSource;
      const integrationPackages = new Map<string, string>([
        ['altcha', '@carlinacms/integration-altcha'],
        ['google-calendar', '@carlinacms/integration-google-calendar'],
        ['icalendar-availability', '@carlinacms/integration-icalendar'],
        ['stripe-checkout', '@carlinacms/integration-stripe-checkout'],
        ['turnstile', '@carlinacms/integration-turnstile']
      ]);
      return selectedCmsModules.map(
        (module) =>
          integrationPackages.get(module.id) ??
          `@carlinacms/module-${module.id}`
      );
    })();
    expect(
      Object.keys(manifest.dependencies)
        .filter(
          (name) =>
            name.startsWith('@carlinacms/module-') ||
            name.startsWith('@carlinacms/integration-')
        )
        .sort()
    ).toEqual([...selectedPackageNames].sort());
  });

  it('ships agent ownership, CI, recovery, and OAuth consent contracts', async () => {
    const [
      agentGuidance,
      workflow,
      adminMount,
      apiMount,
      mediaWorker,
      durableWorkWorker,
      healthEndpoint,
      requestHook,
      authenticationOperations,
      seedScript
    ] = await Promise.all([
      readFile('AGENTS.md', 'utf8'),
      readFile('.github/workflows/ci.yml', 'utf8'),
      readFile('src/routes/admin/[...path]/+page.server.ts', 'utf8'),
      readFile('src/routes/api/[...path]/+server.ts', 'utf8'),
      readFile('scripts/media-worker.ts', 'utf8'),
      readFile('scripts/durable-work-worker.ts', 'utf8'),
      readFile('src/routes/healthz/+server.ts', 'utf8'),
      readFile('src/hooks.server.ts', 'utf8'),
      readFile('docs/authentication-operations.md', 'utf8'),
      readFile('scripts/seed.ts', 'utf8')
    ]);
    expect(agentGuidance).toContain('site -> modules -> engine');
    expect(workflow).toContain('pnpm carlinacms:doctor');
    expect(workflow).toContain('git diff --exit-code');
    // Sign-in, recovery, password change, consent and account screens are
    // engine screens served by the administration mount.
    expect(adminMount).toContain('...createEngineAdminScreens({');
    expect(adminMount).toContain(
      '...createMediaAdminScreens(getOperationRegistry())'
    );
    expect(adminMount).toContain(
      '...createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())'
    );
    // Contributed screens resolve their paths through the site registry.
    expect(adminMount).toContain('...siteComposition.adminScreens');
    expect(adminMount).toContain('{ registry: siteCmsRegistry }');
    expect(apiMount).toContain('...createEngineApiRoutes({');
    expect(apiMount).toContain('mcp: createSiteMcpHandler(siteDefinition)');
    expect(mediaWorker).toContain('runMediaWorker');
    expect(durableWorkWorker).toContain('selectedDurableWorkHandlers()');
    expect(durableWorkWorker).toContain('createDurableWorkWorker');
    expect(healthEndpoint).toContain('select 1');
    expect(healthEndpoint).toContain('assertCmsAuthSigningReady');
    expect(requestHook).toContain('createSiteHandle');
    expect(requestHook).toContain('formActionSources');
    expect(authenticationOperations).toContain(
      'BETTER_AUTH_SECRETS=2:<new-secret>,1:<previous-secret>'
    );
    expect(seedScript).toContain('editedSinceSeed');
    expect(seedScript).toContain('seedRuns');
    // The engine baseline also reconciles registered interface messages.
    expect(seedScript).toContain('ensureSiteBaseline');
  });
});
