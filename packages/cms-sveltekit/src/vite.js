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
          noExternal: [...carlinaCmsSsrNoExternal, ...cmsPackages(root)]
        }
      };
    },
    // Each environment scans its own optimiser input; the top-level setting
    // above does not reach the server environment's scan.
    configEnvironment() {
      return { optimizeDeps: optimizeDeps() };
    }
  };
}
