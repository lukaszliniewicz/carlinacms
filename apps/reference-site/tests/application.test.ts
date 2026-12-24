import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getCmsApplicationContext } from '@carlinacms/core/application-context';
import { defineCapability } from '@carlinacms/core/capabilities';
import { pageEditorFieldEnabled } from '@carlinacms/core/page-editor-profile';
import { resolveTheme } from '@carlinacms/core/theme';
import { createCapabilityContainer } from '@carlinacms/sveltekit/server/capabilities';
import {
  getPage,
  getPageVariants,
  getSettings
} from '@carlinacms/sveltekit/server/content/repository';
import { resolveSeo } from '@carlinacms/sveltekit/seo';
import * as referenceSchema from '../src/lib/site/server/schema';
import { northstarSiteDefinition } from '../src/lib/site/definition';
import { northstarCmsRegistry } from '../src/lib/site/registry';
import {
  siteCapabilityRequirements,
  siteClockCapability,
  siteIdGeneratorCapability,
  type SiteClock
} from '../src/lib/site/capabilities';
import { northstarApplicationRuntime } from '../src/lib/site/server/application-runtime';
import {
  createSiteCapabilityContainer,
  createSiteCapabilityHealthRuntime,
  siteCapabilityContainer
} from '../src/lib/site/server/capability-runtime';
import { getOperationRegistry } from '../src/lib/site/server/operations';
import { northstarMcpApplication } from '../src/lib/site/server/mcp';
import { auth } from '../src/lib/site/server/auth';

async function sourceFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(root, entry.name);
      if (entry.isDirectory()) return sourceFiles(target);
      return /\.(?:ts|svelte)$/.test(entry.name) ? [target] : [];
    })
  );
  return nested.flat();
}

describe('Northstar reference consumer', () => {
  it('configures a distinct application with only core and site modules', () => {
    const context = getCmsApplicationContext();
    expect(context.site).toBe(northstarSiteDefinition);
    expect(context.registry).toBe(northstarCmsRegistry);
    expect(context.site.id).toBe('northstar');
    expect(context.registry.modules.map((module) => module.id)).toEqual([
      'core',
      'northstar'
    ]);
    expect(context.registry.hasModule('news')).toBe(false);
    expect(context.registry.hasModule('people')).toBe(false);
    expect(context.registry.hasModule('contact')).toBe(false);
  });

  it('edits the line below the introduction through the page-introduction surface', () => {
    for (const kind of ['standard', 'feature-overview']) {
      const profile = northstarCmsRegistry.getPageEditorProfile('page', kind);
      expect(
        pageEditorFieldEnabled(profile, 'eyebrow', 'admin'),
        `${kind} hides the core eyebrow`
      ).toBe(false);
      expect(
        pageEditorFieldEnabled(profile, 'eyebrow', 'frontend'),
        `${kind} hides the core eyebrow`
      ).toBe(false);
      expect(pageEditorFieldEnabled(profile, 'heading', 'frontend')).toBe(true);
    }
    expect(
      northstarCmsRegistry
        .getEditableSurface('northstar.page-intro')
        ?.fields.map((field) => field.path)
    ).toContain('eyebrow');
  });

  it('declares contrast-safe theme pairs for both colour schemes', () => {
    const resolved = resolveTheme(northstarSiteDefinition.theme);
    expect(resolved.contrast).toEqual([]);
    expect(
      resolved.variables.light['--cms-color-accent-contrast']
    ).toBeTruthy();
    expect(resolved.variables.dark['--cms-color-accent-contrast']).toBeTruthy();
  });

  it('loads published pages and linked translations from app-owned fallback content', async () => {
    const page = await getPage('en', { slug: 'features' });
    expect(page?.h1).toBe('A small system with a long memory.');
    expect(page?.kind).toBe('feature-overview');
    expect(
      page?.structuredContent?.surfaces['northstar.feature-cards']
    ).toBeDefined();
    const variants = await getPageVariants(page!.pageGroupId);
    expect(variants.map((variant) => variant.locale)).toEqual(['en', 'de']);
    expect(variants.find((variant) => variant.locale === 'de')?.slug).toBe(
      'funktionen'
    );
    const settings = await getSettings('de');
    expect(settings.siteName).toBe('Northstar');
  });

  it('renders persisted surface values through a fixed site-owned layout', async () => {
    const page = await getPage('en', { slug: 'features' });
    const modules = await northstarApplicationRuntime.resolvePageModules({
      page: page!,
      editMode: false,
      primaryLocale: 'en'
    });
    expect(
      northstarCmsRegistry.getEditableSurface('northstar.feature-cards')
    ).toMatchObject({
      moduleId: 'northstar',
      appliesTo: {
        contentTypeId: 'page',
        pageKinds: ['feature-overview']
      }
    });
    const cards = northstarCmsRegistry
      .getEditableSurface('northstar.feature-cards')
      ?.fields.find((field) => field.path === 'cards');
    expect(cards?.capabilities).toMatchObject({
      order: true,
      count: false
    });
    expect((modules.northstar as any).featureGrid.items).toHaveLength(3);

    const changedPage = structuredClone(page!);
    const surface =
      changedPage.structuredContent!.surfaces['northstar.feature-cards'];
    (surface.values.cards as Array<Record<string, unknown>>)[0].title =
      'Persisted custom title';
    const changedModules = await northstarApplicationRuntime.resolvePageModules(
      {
        page: changedPage,
        editMode: false,
        primaryLocale: 'en'
      }
    );
    expect((changedModules.northstar as any).featureGrid.items[0].title).toBe(
      'Persisted custom title'
    );

    const legacyModules = await northstarApplicationRuntime.resolvePageModules({
      page: {
        ...page!,
        kind: 'standard',
        structuredContent: undefined,
        bodyHtml: '<section data-content-block="feature-grid"></section>'
      },
      editMode: false,
      primaryLocale: 'en'
    });
    expect((legacyModules.northstar as any).featureGrid.items).toHaveLength(3);
  });

  it('activates generic translation, publication, media, SEO, auth, and agent foundations', async () => {
    const operations = getOperationRegistry();
    expect(operations.has('page.translate')).toBe(true);
    expect(operations.has('page.publish')).toBe(true);
    expect(operations.has('editable-surface.list')).toBe(true);
    expect(operations.has('editable-surface.validate')).toBe(true);
    expect(operations.has('editable-surface.update')).toBe(true);
    expect(northstarCmsRegistry.mediaDerivatives.length).toBeGreaterThan(0);
    expect(northstarMcpApplication.operationRegistry).toBe(operations);
    expect(northstarMcpApplication.blocks?.[0]?.kind).toBe('feature-grid');
    expect(auth.api).toBeDefined();

    const page = await getPage('en', { slug: 'features' });
    const variants = await getPageVariants(page!.pageGroupId);
    const seo = resolveSeo(page!, variants, {
      site: northstarSiteDefinition,
      primaryLocale: 'en',
      defaultSocialImage: '/social-card.svg',
      siteUrl: 'https://example.test'
    });
    expect(seo.title).toContain('Northstar');
    expect(seo.alternates.map((item) => item.locale)).toEqual(['en', 'de']);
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

    expect(
      northstarApplicationRuntime.modules.map((module) => module.moduleId)
    ).toEqual([
      'northstar',
      'site-capabilities',
      'core.collections',
      'core.site-baseline'
    ]);
    await expect(northstarApplicationRuntime.health()).resolves.toContainEqual(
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
        details: {
          ready: false,
          diagnostics: [
            { id: 'site.clock', status: 'missing' },
            { id: 'site.id-generator', status: 'missing' }
          ]
        }
      }
    ]);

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
          diagnostics: [
            {
              id: 'site.clock',
              status: 'incompatible',
              requestedVersion: 1,
              availableVersion: 2
            }
          ]
        }
      }
    ]);
    expect(JSON.stringify(incompatibleHealth)).not.toContain('test-site-id');
  });

  it('composes only engine and authentication database tables', () => {
    expect(referenceSchema).toHaveProperty('pages');
    expect(referenceSchema).toHaveProperty('user');
    expect(referenceSchema).not.toHaveProperty('contentEntries');
    expect(referenceSchema).not.toHaveProperty('teamMembers');
    expect(referenceSchema).not.toHaveProperty('galleryTiles');
  });

  it('declares no optional module dependencies or imports', async () => {
    const manifest = JSON.parse(await readFile('package.json', 'utf8'));
    const dependencies = Object.keys(manifest.dependencies ?? {});
    expect(
      dependencies.filter((name) => name.startsWith('@carlinacms/module-'))
    ).toEqual([]);

    const violations: string[] = [];
    for (const file of await sourceFiles('src')) {
      if (
        /@carlinacms\/module-(?:news|people|contact)/.test(
          await readFile(file, 'utf8')
        )
      ) {
        violations.push(path.relative(process.cwd(), file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('uses the authenticated session to complete temporary-password setup', async () => {
    const [mount, handler, form, accountText, hook] = await Promise.all([
      readFile('src/routes/admin/[...path]/+page.server.ts', 'utf8'),
      readFile(
        '../../packages/cms-sveltekit/src/server/admin/screens.ts',
        'utf8'
      ),
      readFile(
        '../../packages/cms-sveltekit/src/components/admin/AdminChangePassword.svelte',
        'utf8'
      ),
      readFile(
        '../../packages/cms-sveltekit/src/components/admin/account.text.ts',
        'utf8'
      ),
      readFile('src/hooks.server.ts', 'utf8')
    ]);

    expect(mount).toContain('...createEngineAdminScreens({');

    expect(handler).toContain('sessionId: access.session.id');
    expect(handler).toContain('completeTemporaryPasswordChange');
    expect(handler).not.toContain('currentPassword');
    expect(accountText).toContain('Your temporary password was accepted.');
    expect(form).not.toContain('currentPassword');
    expect(hook).toContain('createSiteHandle');
  });
});
