import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * Lets the unit tests import a recipe route in place. Inside a created site,
 * `$lib/...`, `#lib/...` and a relative import from `src/lib` resolve against
 * the merged
 * site: the recipe files laid over the starter template. Recipe files live
 * apart in the repository, so this resolver rebuilds that overlay for
 * importers under `packages/cms-cli/template/recipes/` only; every other
 * import keeps the ordinary resolution (and `$lib` keeps meaning the
 * reference site).
 *
 * Layers, first match wins, in the Stripe Checkout profile's order. No two
 * layers supply the same `src/lib` file today; `recipe-route-profile.test.ts`
 * proves the route files themselves match what the profile renders.
 */

const template = fileURLToPath(
  new URL('../../../packages/cms-cli/template/', import.meta.url)
);
const recipes = path.join(template, 'recipes');
const layers = [
  'recipes/stripe-checkout/files',
  'recipes/payments/files',
  'recipes/booking/with/consent/files',
  'recipes/consent/files',
  'site'
].map((layer) => path.join(template, layer));
// Vite's alias plugin runs first and has already turned `$lib` into the
// reference site's directory (see `resolve.alias` in vitest.config.ts).
const aliasedLib = fileURLToPath(
  new URL('../../../apps/reference-site/src/lib', import.meta.url)
);
const extensions = ['', '.ts', '.js', '/index.ts', '/index.js'];

function siteRoot(importer: string): string | undefined {
  return layers.find((layer) => importer.startsWith(`${layer}${path.sep}`));
}

/** The file a created site would hold at `siteRelative`, or undefined. */
export function overlayFile(siteRelative: string): string | undefined {
  for (const layer of layers) {
    for (const extension of extensions) {
      const candidate = path.join(layer, `${siteRelative}${extension}`);
      if (existsSync(candidate) && statSync(candidate).isFile())
        return candidate;
    }
  }
  return undefined;
}

export function recipeOverlayResolver(): Plugin {
  return {
    name: 'carlinacms-recipe-overlay',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !importer.startsWith(`${recipes}${path.sep}`))
        return null;
      const root = siteRoot(importer);
      if (!root) return null;
      let siteRelative: string | undefined;
      if (source === '$lib' || source.startsWith('$lib/')) {
        siteRelative = path.join('src/lib', source.slice('$lib'.length));
      } else if (source === '#lib' || source.startsWith('#lib/')) {
        siteRelative = path.join('src/lib', source.slice('#lib'.length));
      } else if (source === aliasedLib || source.startsWith(`${aliasedLib}/`)) {
        siteRelative = path.join('src/lib', source.slice(aliasedLib.length));
      } else if (source.startsWith('./') || source.startsWith('../')) {
        const target = path.resolve(path.dirname(importer), source);
        if (existsSync(target) || existsSync(`${target}.ts`)) return null;
        siteRelative = path.relative(root, target);
        if (siteRelative.startsWith('..')) return null;
      }
      return siteRelative === undefined
        ? null
        : (overlayFile(siteRelative) ?? null);
    }
  };
}
