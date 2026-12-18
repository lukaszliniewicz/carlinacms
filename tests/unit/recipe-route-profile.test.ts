import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadRecipeCatalogue,
  recipesForName,
  renderRecipeSet,
  SEAM_FILES
} from '../../packages/cms-cli/src/recipes.mjs';
import { overlayFile } from '../support/recipe-routes/overlay-resolver';
import {
  PROFILE_ROUTE_SOURCES,
  STRIPE_CHECKOUT_PROFILE,
  profileSource,
  type ProfileRoute
} from '../support/recipe-routes/profile';

// The recipe route tests import recipe files in place. This proves they run
// the very bytes `renderRecipeSet` gives a new Stripe Checkout site, and that
// the in-place `$lib` overlay picks the same file the profile ships.

const packageDirectory = path.resolve('packages/cms-cli');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const catalogue = await loadRecipeCatalogue(packageDirectory, platformVersion);
const rendered = await renderRecipeSet(
  catalogue,
  recipesForName(catalogue, STRIPE_CHECKOUT_PROFILE)
);
const generated = new Set<string>(Object.values(SEAM_FILES));

describe('recipe route tests run the rendered Stripe Checkout profile', () => {
  it.each(Object.keys(PROFILE_ROUTE_SOURCES) as ProfileRoute[])(
    '%s is byte-identical to the profile',
    async (target) => {
      const served = rendered.files.get(target);
      expect(served, `${target} is not in the profile`).toBeDefined();
      expect(
        Buffer.compare(await readFile(profileSource(target)), served!)
      ).toBe(0);
    }
  );

  it('resolves every shipped src/lib file in place to the profile bytes', async () => {
    const libraries = [...rendered.files.keys()].filter(
      (target) => target.startsWith('src/lib/') && !generated.has(target)
    );
    expect(libraries.length).toBeGreaterThan(0);
    for (const target of libraries) {
      const source = overlayFile(target);
      expect(source, target).toBeDefined();
      expect(
        Buffer.compare(await readFile(source!), rendered.files.get(target)!),
        target
      ).toBe(0);
    }
  });

  it('covers every server route module the profile ships', () => {
    const servers = [...rendered.files.keys()].filter((target) =>
      /\/\+(?:page\.server|server)\.ts$/u.test(target)
    );
    // The two Consent pages render a form or a document and are outside this
    // packet; P5.5b covers them when Consent's routes move into the package.
    const notExecuted = new Set([
      'src/routes/[locale]/privacy-settings/+page.server.ts',
      'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts'
    ]);
    expect(servers.filter((target) => !notExecuted.has(target)).sort()).toEqual(
      Object.keys(PROFILE_ROUTE_SOURCES)
        .filter((target) => target.startsWith('src/routes/'))
        .sort()
    );
  });
});
