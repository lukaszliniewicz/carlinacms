import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Keep the ProseMirror runtime behind the rich-text editor's dynamic import.
 * Rolldown's automatic chunking can otherwise co-locate it with shared icon
 * modules, making anonymous pages download the editor runtime even though
 * they never execute it.
 */
export function carlinaCmsCodeSplitting() {
  return {
    groups: [
      {
        name: 'carlinacms-rich-text-editor',
        test: (moduleId) => {
          const normalized = moduleId.replaceAll('\\', '/');
          const proseMirrorDependency =
            /\/node_modules\/(?:\.pnpm\/prosemirror-[^/]+\/node_modules\/)?prosemirror-[^/]+\//;
          return proseMirrorDependency.test(normalized);
        },
        priority: 100
      }
    ]
  };
}

/**
 * Bundle the whole ProseMirror runtime into the server build. Vite leaves a
 * dependency external when the site can resolve it and inlines it when it
 * cannot, so a site that declares only some ProseMirror packages ends up
 * with both: a later bundler (adapter-node, for one) then adds a second copy
 * of `prosemirror-model`, and the editor's schema fails on the server with
 * "Schema is missing its top node type". Pass this to `ssr.noExternal`.
 */
export const carlinaCmsSsrNoExternal = Object.freeze([
  /^prosemirror-/,
  'orderedmap',
  'rope-sequence',
  'w3c-keyname'
]);

/**
 * SvelteKit's `csrf` option for a site whose `src/hooks.server.ts` uses
 * `createSiteHandle`. It turns SvelteKit's cross-site request check off,
 * because the site handle applies the same rule and lets OAuth token requests
 * and Bearer credentials through. Without `createSiteHandle` a site must not
 * use it: its forms would accept submissions from any other site.
 */
export const carlinaCmsCsrf = Object.freeze({ trustedOrigins: ['*'] });

const carlinaCmsPackage = /^@carlinacms\//;

function siteDependencies(root) {
  try {
    const manifest = JSON.parse(
      readFileSync(path.join(root, 'package.json'), 'utf8')
    );
    return [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {})
    ];
  } catch {
    return [];
  }
}

function cmsPackages(root) {
  const packages = siteDependencies(root).filter((name) =>
    name.startsWith('@carlinacms/')
  );
  if (!packages.includes('@carlinacms/sveltekit')) {
    packages.push('@carlinacms/sveltekit');
  }
  return [...new Set(packages)];
}

/**
 * Vite gives an exactly listed `ssr.external` package precedence over
 * `ssr.noExternal` and skips its file-extension guard for that entry, so a
 * bare package name that resolves to TypeScript source is handed to Node. The
 * CMS packages ship TypeScript, so that entry always fails whatever the site
 * asks for. vite-plugin-svelte builds the list from the site's manifest
 * through vitefu in its own pre `config` hook, which runs before the site's
 * normal config hooks whatever order it lists the plugins in. Vite runs
 * `configEnvironment` after every `config` hook, so the server environment is
 * the first place where the whole list is visible.
 */
function keepCmsPackagesInServerBundle(config = {}) {
  config.resolve ??= {};
  if (Array.isArray(config.resolve.external)) {
    config.resolve.external = config.resolve.external.filter(
      (entry) => typeof entry !== 'string' || !carlinaCmsPackage.test(entry)
    );
  }
  const noExternal = config.resolve.noExternal;
  if (noExternal === true) return;
  if (!Array.isArray(noExternal)) {
    // A single string or pattern stays beside the CMS filter.
    config.resolve.noExternal =
      typeof noExternal === 'string' || noExternal instanceof RegExp
        ? [noExternal, carlinaCmsPackage]
        : [carlinaCmsPackage];
    return;
  }
  if (
    !noExternal.some(
      (entry) =>
        entry instanceof RegExp && entry.source === carlinaCmsPackage.source
    )
  ) {
    noExternal.push(carlinaCmsPackage);
  }
}

/**
 * Vite's dependency scan compiles a CMS component into a virtual module and
 * asks Rolldown's default resolver for its relative `.svelte` imports, which
 * it cannot resolve. The component is served as source instead, so the scan
 * stops at that edge.
 */
function scanSvelteExternals() {
  return {
    name: 'carlinacms-scan-svelte-externals',
    resolveId(id, importer) {
      if (!id.startsWith('.') || !/\.svelte(?:\.ts)?$/.test(id.split('?')[0])) {
        return undefined;
      }
      if (!importer) return undefined;
      const cleanImporter = importer
        .replace(/^virtual-module:/, '')
        .split('?')[0];
      if (
        !/[/\\](?:node_modules|\.pnpm)[/\\].*@carlinacms/.test(cleanImporter)
      ) {
        return undefined;
      }
      return {
        id: path.resolve(path.dirname(cleanImporter), id),
        external: true
      };
    }
  };
}

/**
 * The Vite plugin a site adds to `vite.config.ts`. Vite's dependency scan
 * cannot prebundle a component whose imports are relative or whose state
 * lives in a rune module, so the CMS packages are served as source. The
 * plugin also keeps the ProseMirror runtime in the server build, so a site
 * needs neither setting by hand.
 */
export function carlinaCms() {
  let root = process.cwd();
  const optimizeDeps = () => ({
    exclude: cmsPackages(root),
    rolldownOptions: { plugins: [scanSvelteExternals()] }
  });
  return {
    name: 'carlinacms',
    // Vite merges these lists into the site's own settings, so a site's
    // excludes and `ssr.noExternal` entries (including `true`) are kept.
    config(config) {
      if (config.root) root = path.resolve(config.root);
      return {
        optimizeDeps: optimizeDeps(),
        ssr: {
          noExternal: [
            carlinaCmsPackage,
            ...carlinaCmsSsrNoExternal,
            ...cmsPackages(root)
          ]
        }
      };
    },
    // Each environment scans its own optimiser input; the top-level setting
    // above does not reach the server environment's scan. The same hook is
    // the first one that sees every `config` hook's `ssr.external` result.
    configEnvironment(name, config = {}) {
      if (name !== 'client') keepCmsPackagesInServerBundle(config);
      return { optimizeDeps: optimizeDeps() };
    }
  };
}
