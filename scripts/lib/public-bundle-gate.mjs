import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

export const EDITOR_CHUNK_NAMES = Object.freeze([
  'EditorDialog',
  'MediaPicker',
  'MediaPickerDialog',
  'RichTextEditor',
  'StructuredSurfaceEditor',
  'StructuredInlineField',
  'StructuredFieldControl',
  'StructuredCollectionControls',
  'TargetLocaleSelector',
  'TranslationWorkspace',
  'InlineEditorToolbar',
  'DraftConflictNotice',
  'EditorIssueSummary',
  'RegularPage',
  'SiteEditorPage',
  'FrontendEditorAssets',
  'EditShell',
  'HeroPanel',
  'SearchPanel',
  'SharingPanel',
  'MediaChoice',
  'PanelTextField',
  'carlinacms-rich-text-editor',
  // Module editors and their interface text load only in edit mode.
  'EditorChrome',
  'NewsEditArticleLink',
  'NewsFrontendEditor',
  'PeopleDirectoryEditor',
  'use-interface-text'
]);

export const EDITOR_CONTENT_MARKERS = Object.freeze([
  'inline-editor-toolbar',
  'cms-edit-',
  '/api/admin/pages',
  'data-carlinacms-editor'
]);

const DEFAULT_PUBLIC_VIEWS = ['src/lib/site/components/SitePublicPage.svelte'];
const DEFAULT_ROUTES = ['/[locale]', '/[locale]/[slug]'];
const SCRIPT_FILE = /\.(?:cjs|js|mjs)$/u;
const STYLE_FILE = /\.css$/u;

/**
 * @typedef {Object} ManifestChunk
 * @property {string[]} [css]
 * @property {string[]} [dynamicImports]
 * @property {string} [file]
 * @property {string[]} [imports]
 * @property {string} [name]
 * @property {string} [src]
 */

/**
 * @typedef {Object} VerifyAnonymousPublicBundleOptions
 * @property {string[]} [publicViews] Public views the routes load through a
 *   dynamic import. Empty for a site whose routes import their page
 *   statically, so that the route's own graph is the page.
 * @property {string[]} [routes] Public page routes, by route ID.
 */

/**
 * @typedef {Object} AnonymousPublicBundle
 * @property {number} chunks
 * @property {string[]} publicViews
 * @property {string[]} routes
 * @property {number} scriptBytes
 * @property {number} scriptGzipBytes
 * @property {number} styleBytes
 * @property {number} styleGzipBytes
 */

/**
 * @param {string} value
 * @returns {string}
 */
function normalizeSourcePath(value) {
  let normalized = value.replaceAll('\\', '/');
  while (normalized.startsWith('./')) normalized = normalized.slice(2);
  return normalized;
}

/**
 * Collects the static import graph reachable from a manifest entry.
 *
 * @param {Record<string, ManifestChunk>} manifest
 * @param {string} entryKey
 * @returns {Set<string>}
 */
function collectStaticGraph(manifest, entryKey) {
  const graph = new Set();
  const pending = [entryKey];
  while (pending.length > 0) {
    const key = pending.pop();
    if (!key || graph.has(key)) continue;
    graph.add(key);
    const chunk = manifest[key];
    if (!chunk) {
      throw new Error(
        `The production manifest references a missing chunk ${key}.`
      );
    }
    pending.push(...(chunk.imports ?? []));
  }
  return graph;
}

/**
 * @param {AnonymousPublicBundle} bundle
 * @returns {string}
 */
export function formatAnonymousPublicBundleLine(bundle) {
  return `Anonymous public bundle: ${bundle.chunks} chunks, ${bundle.scriptBytes} bytes (${bundle.scriptGzipBytes} gzip) scripts, ${bundle.styleBytes} bytes (${bundle.styleGzipBytes} gzip) styles.`;
}

/**
 * Finds a route's node and its layouts in the generated client route table.
 *
 * @param {string} generatedClient
 * @param {string} routeId
 * @returns {{ node: number, layouts: number[] }}
 */
function routeNodes(generatedClient, routeId) {
  const escaped = routeId.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const match = generatedClient.match(
    new RegExp(
      `["']${escaped}["']:\\s*\\[\\s*~?(\\d+)\\s*(?:,\\s*\\[([\\d,\\s]*)\\])?`,
      'u'
    )
  );
  if (!match) {
    throw new Error(
      `The generated client manifest does not expose the public route ${routeId}.`
    );
  }
  return {
    node: Number(match[1]),
    layouts: (match[2] ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
      .map(Number)
  };
}

/**
 * The directory of the generated client route table, relative to the site.
 * SvelteKit 2 writes it under `generated/client-optimized`; SvelteKit 3 nests
 * it under `generated/build`. A checkout built under both majors can hold
 * both, so the one the production manifest was built from wins.
 *
 * @param {string} directory
 * @param {Record<string, ManifestChunk>} [manifest]
 * @returns {string}
 */
export function generatedClientPrefix(directory, manifest) {
  const candidates = [
    'client-optimized',
    path.join('build', 'client-optimized')
  ]
    .map((candidate) =>
      normalizeSourcePath(path.join('.svelte-kit', 'generated', candidate))
    )
    .filter((prefix) => existsSync(path.join(directory, `${prefix}/app.js`)));
  if (candidates.length === 0) {
    throw new Error(
      'The generated client route table is missing. Build the site first.'
    );
  }
  const sources = Object.values(manifest ?? {}).map((chunk) => chunk.src ?? '');
  return (
    candidates.find((prefix) =>
      sources.some((source) => source.startsWith(`${prefix}/`))
    ) ?? candidates[0]
  );
}

/**
 * @param {Record<string, ManifestChunk>} manifest
 * @param {number} node
 * @param {string} prefix
 * @returns {string | undefined}
 */
function nodeKey(manifest, node, prefix) {
  const source = `${prefix}/nodes/${node}.js`;
  return Object.entries(manifest).find(
    ([, value]) => value.src === source
  )?.[0];
}

/**
 * Measures what an anonymous visitor to one route loads and lists any editor
 * code in it.
 *
 * @param {string} clientRoot
 * @param {Record<string, ManifestChunk>} manifest
 * @param {string} generatedClient
 * @param {string} generatedPrefix
 * @param {string} routeId
 * @param {string[]} publicViews
 */
async function measureRoute(
  clientRoot,
  manifest,
  generatedClient,
  generatedPrefix,
  routeId,
  publicViews
) {
  const { node, layouts } = routeNodes(generatedClient, routeId);
  const entry = nodeKey(manifest, node, generatedPrefix);
  if (!entry) {
    throw new Error(
      `The public route ${routeId} (${generatedPrefix}/nodes/${node}.js) is missing from the production manifest.`
    );
  }

  // A visitor also loads the root layout, which SvelteKit leaves implicit,
  // and every layout the route lists.
  const routeGraph = collectStaticGraph(manifest, entry);
  for (const layoutNode of new Set([0, ...layouts])) {
    const layout = nodeKey(manifest, layoutNode, generatedPrefix);
    if (!layout) {
      // The root layout always exists in a real build; fixtures may omit it.
      if (layoutNode === 0) continue;
      throw new Error(
        `The public route ${routeId}'s layout ${generatedPrefix}/nodes/${layoutNode}.js is missing from the production manifest.`
      );
    }
    for (const key of collectStaticGraph(manifest, layout)) {
      routeGraph.add(key);
    }
  }
  const anonymousGraph = new Set(routeGraph);
  const wantedPublicViews = new Set(publicViews.map(normalizeSourcePath));
  const dynamicImports = new Set();
  for (const key of routeGraph) {
    for (const dynamicImport of manifest[key]?.dynamicImports ?? []) {
      dynamicImports.add(dynamicImport);
    }
  }
  /** @type {string[]} */
  const foundPublicViews = [];
  for (const dynamicImport of dynamicImports) {
    const chunk = manifest[dynamicImport];
    if (!chunk?.src || !wantedPublicViews.has(normalizeSourcePath(chunk.src))) {
      continue;
    }
    foundPublicViews.push(chunk.src);
    for (const key of collectStaticGraph(manifest, dynamicImport)) {
      anonymousGraph.add(key);
    }
  }
  // A view imported statically is already in the graph.
  for (const key of routeGraph) {
    const source = manifest[key]?.src;
    if (source && wantedPublicViews.has(normalizeSourcePath(source))) {
      foundPublicViews.push(source);
    }
  }

  /** @type {string[]} */
  const violations = [];
  // A site that renders its page statically has no view to follow.
  if (publicViews.length > 0 && foundPublicViews.length === 0) {
    violations.push(
      `route ${routeId} loads none of the public views ${publicViews.join(', ')}, so its page was not measured`
    );
  }
  const sortedKeys = [...anonymousGraph].sort();
  for (const key of sortedKeys) {
    const chunk = manifest[key];
    const name = chunk?.name ?? '';
    const matchedName = EDITOR_CHUNK_NAMES.find((editorName) =>
      name.includes(editorName)
    );
    if (matchedName) {
      violations.push(
        `chunk "${name || key}" (${chunk?.file ?? key}) matches editor chunk name "${matchedName}"`
      );
    }
  }

  const scriptFiles = new Map();
  const styleFiles = new Set();
  for (const key of sortedKeys) {
    const chunk = manifest[key];
    if (!chunk?.file) continue;
    if (STYLE_FILE.test(chunk.file)) {
      styleFiles.add(chunk.file);
    } else if (SCRIPT_FILE.test(chunk.file)) {
      if (!scriptFiles.has(chunk.file)) {
        scriptFiles.set(chunk.file, chunk.name ?? key);
      }
    }
    for (const styleFile of chunk.css ?? []) {
      styleFiles.add(styleFile);
    }
  }

  let scriptBytes = 0;
  let scriptGzipBytes = 0;
  for (const [file, name] of scriptFiles) {
    const buffer = await readFile(path.join(clientRoot, file));
    scriptBytes += buffer.byteLength;
    scriptGzipBytes += gzipSync(buffer, { level: 9 }).byteLength;
    const content = buffer.toString('utf8');
    for (const marker of EDITOR_CONTENT_MARKERS) {
      if (content.includes(marker)) {
        violations.push(
          `chunk "${name}" (${file}) contains editor content marker "${marker}"`
        );
      }
    }
  }

  let styleBytes = 0;
  let styleGzipBytes = 0;
  for (const file of [...styleFiles].sort()) {
    const buffer = await readFile(path.join(clientRoot, file));
    styleBytes += buffer.byteLength;
    styleGzipBytes += gzipSync(buffer, { level: 9 }).byteLength;
    const content = buffer.toString('utf8');
    for (const marker of EDITOR_CONTENT_MARKERS) {
      if (content.includes(marker)) {
        violations.push(
          `style "${file}" contains editor content marker "${marker}"`
        );
      }
    }
  }

  // SvelteKit also links, eagerly, the stylesheets of every module a page
  // imports dynamically (to avoid a flash of unstyled content when the module
  // renders on the server), and their static imports' stylesheets with them.
  // The editor view is such a module, so a stylesheet only it reaches would
  // load for every anonymous visitor. A lazily loaded public widget's
  // stylesheet is the site's own business and is left alone.
  for (const dynamicImport of [...dynamicImports].sort()) {
    const source = manifest[dynamicImport]?.src;
    if (source && wantedPublicViews.has(normalizeSourcePath(source))) continue;
    const graph = collectStaticGraph(manifest, dynamicImport);
    const editorView = [...graph].some((key) => {
      const name = manifest[key]?.name ?? '';
      return EDITOR_CHUNK_NAMES.some((editorName) => name.includes(editorName));
    });
    if (!editorView) continue;
    for (const key of graph) {
      for (const styleFile of manifest[key]?.css ?? []) {
        if (styleFiles.has(styleFile)) continue;
        const violation = `style "${styleFile}" is linked on the page because "${source ?? dynamicImport}" is imported dynamically, and SvelteKit links a dynamic import's stylesheets eagerly`;
        if (!violations.includes(violation)) violations.push(violation);
      }
    }
  }

  return {
    bundle: {
      chunks: anonymousGraph.size,
      scriptBytes,
      scriptGzipBytes,
      styleBytes,
      styleGzipBytes,
      publicViews: [...new Set(foundPublicViews)]
    },
    violations
  };
}

/**
 * Verifies that what an anonymous visitor loads on each public page route
 * contains no editor code. A route's anonymous graph is the static graph of
 * its node, the root layout and the layouts it lists, plus the static graph
 * of each public view reached through a dynamic import from that graph.
 * Other dynamic imports are never followed, so the editor view remains
 * reachable for authenticated editing. A route that reaches no public view
 * fails, since its page would go unmeasured. The figures reported are the
 * first route's.
 *
 * @param {string} directory
 * @param {VerifyAnonymousPublicBundleOptions} [options]
 * @returns {Promise<AnonymousPublicBundle>}
 */
export async function verifyAnonymousPublicBundle(directory, options = {}) {
  const publicViews = options.publicViews ?? DEFAULT_PUBLIC_VIEWS;
  const routes = options.routes ?? DEFAULT_ROUTES;
  const manifest = JSON.parse(
    await readFile(
      path.join(
        directory,
        '.svelte-kit',
        'output',
        'client',
        '.vite',
        'manifest.json'
      ),
      'utf8'
    )
  );
  const generatedPrefix = generatedClientPrefix(directory, manifest);
  const generatedClient = await readFile(
    path.join(directory, `${generatedPrefix}/app.js`),
    'utf8'
  );
  const clientRoot = path.join(directory, '.svelte-kit', 'output', 'client');

  /** @type {AnonymousPublicBundle | undefined} */
  let first;
  /** @type {string[]} */
  const violations = [];
  for (const routeId of routes) {
    const measured = await measureRoute(
      clientRoot,
      manifest,
      generatedClient,
      generatedPrefix,
      routeId,
      publicViews
    );
    first ??= { ...measured.bundle, routes: [...routes] };
    for (const violation of measured.violations) {
      const line = `${routeId}: ${violation}`;
      if (!violations.includes(line)) violations.push(line);
    }
  }

  if (violations.length > 0) {
    throw new Error(
      `The anonymous public bundle includes editor code or was not measured:\n${violations
        .map((violation) => `- ${violation}`)
        .join('\n')}`
    );
  }
  if (!first) throw new Error('No public route was given to verify.');
  return first;
}
