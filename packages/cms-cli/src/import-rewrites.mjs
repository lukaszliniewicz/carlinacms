import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  agentRootContractNames,
  agentRootOAuthConfigNames,
  agentRootOperationNames,
  agentRootToolResultNames,
  dataSubjectRetentionNames,
  domainContractNames
} from './moved-import-names.mjs';

const coreDomainCapabilities = '@carlinacms/core/private-domain-capabilities';
/** The first release in which the domain contracts left core. */
const domainContractsRelease = '0.11.0';
/** The first release in which the agent transport left the engine. */
const agentTransportRelease = '0.11.0';
/** The first release whose packages need SvelteKit 3. */
const kitThreeRelease = '0.15.0';

const engineApi = '@carlinacms/sveltekit/server/api';
const agent = '@carlinacms/agent';
const engineOAuthConfig = '@carlinacms/sveltekit/server/oauth-resource-config';

/** Address and audience helpers, now read from the engine's config module. */
const oauthConfigNames = Object.freeze([
  'configuredOrigin',
  'oauthIssuer',
  'protectedResourceMetadataUrl'
]);

/** MCP tool-result names, now read from the agent package. */
const toolResultNames = Object.freeze([
  'toolErrorSchema',
  'toolEnvelopeSchema',
  'ToolEnvelope'
]);

/**
 * Handlers that `@carlinacms/agent/api-operations` re-exported from the
 * engine's editable-surface REST module, now at the agent's own module.
 */
const editableSurfaceRestNames = Object.freeze([
  'handleListEditableSurfacesRest',
  'handleReadEditableSurfaceRest',
  'handleEditableSurfaceTranslationStatusRest',
  'handleValidateEditableSurfaceRest',
  'handleUpdateEditableSurfaceRest'
]);

/** Engine modules that moved to the agent package under the same name. */
const transportModules = Object.freeze([
  ['mcp-server', 'mcp-server'],
  ['mcp-endpoint', 'mcp-endpoint'],
  ['mcp-config', 'mcp-config'],
  ['rest-handler', 'rest-handler'],
  ['router', 'router'],
  ['routes', 'routes'],
  ['page-rest', 'page-rest'],
  ['editable-surface-rest', 'editable-surface-rest'],
  ['media-rest', 'media-rest'],
  ['site-operation-rest', 'site-operation-rest'],
  ['openapi', 'openapi'],
  ['capabilities', 'capabilities'],
  ['mcp/core-operation-registration', 'mcp/core-operation-registration'],
  ['mcp/module-operation-registration', 'mcp/module-operation-registration'],
  ['mcp/operation-registration', 'mcp/operation-registration'],
  ['mcp/module-operations', 'mcp/module-operations'],
  ['mcp/runtime', 'mcp/runtime'],
  ['mcp/tool-result', 'mcp/tool-result'],
  ['mcp/framework-tools', 'mcp/framework-tools']
]);

/**
 * Names that `@carlinacms/agent/operations` keeps. Everything else it used to
 * forward from the engine is now imported from the engine.
 */
const agentOperationNames = Object.freeze([
  'authorizeRestOperation',
  'operationApiScopes',
  'createOpenApiDocument',
  'findOpenApiOperationMetadata',
  'openApiOperationMetadata'
]);

/**
 * Module moves that `carlinacms upgrade` applies to a site's source.
 *
 * `since` is the first release without the old import; a move applies to an
 * upgrade whose target is that release or later. A move with `names` takes
 * only those imported names; the first matching move wins. A move without
 * `names` takes every remaining name, so its `from` specifier disappears from
 * the source. A specifier with no catch-all move stays for the names no move
 * lists. The list is history: a later release that brings a name back to its
 * old home must bound the move instead of deleting it.
 */
export const importMoves = Object.freeze([
  Object.freeze({
    since: domainContractsRelease,
    from: coreDomainCapabilities,
    names: dataSubjectRetentionNames,
    to: '@carlinacms/core/data-subject-retention'
  }),
  Object.freeze({
    since: domainContractsRelease,
    from: coreDomainCapabilities,
    to: '@carlinacms/domain-contracts'
  }),
  Object.freeze({
    since: domainContractsRelease,
    from: '@carlinacms/core/calendar-channel-capabilities',
    to: '@carlinacms/domain-contracts/calendar-channel-capabilities'
  }),
  Object.freeze({
    since: domainContractsRelease,
    from: '@carlinacms/core',
    names: domainContractNames,
    to: '@carlinacms/domain-contracts'
  }),
  ...transportModules.map(([from, to]) =>
    Object.freeze({
      since: agentTransportRelease,
      from: `${engineApi}/${from}`,
      to: `${agent}/${to}`
    })
  ),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/operations/rest',
    to: `${agent}/operations/rest`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/operations/openapi',
    to: `${agent}/operations/openapi`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/operations',
    names: agentOperationNames,
    to: `${agent}/operations`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/collections',
    names: ['createCollectionApiRoutes'],
    to: `${agent}/collections/rest`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/collections',
    names: ['registerCollectionMcpOperations'],
    to: `${agent}/collections/mcp`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: '@carlinacms/sveltekit/server/discovery',
    names: ['protectedResourceDiscoveryResponse', 'openCodeDiscoveryResponse'],
    to: `${agent}/discovery`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/contracts`,
    names: toolResultNames,
    to: `${agent}/mcp/tool-result`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/auth`,
    names: ['API_SCOPES', 'ApiScope'],
    to: `${engineApi}/scopes`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/auth`,
    names: ['idempotentJson'],
    to: `${agent}/rest-handler`
  }),
  // The agent package used to forward engine code under its own paths, and
  // `auth` and `contracts` also carried names that moved on from there.
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/auth`,
    names: ['idempotentJson'],
    to: `${agent}/rest-handler`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/auth`,
    names: ['API_SCOPES', 'ApiScope'],
    to: `${engineApi}/scopes`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/contracts`,
    names: toolResultNames,
    to: `${agent}/mcp/tool-result`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/mcp-config`,
    names: oauthConfigNames,
    to: engineOAuthConfig
  }),
  // The engine's MCP config kept only the helpers that build its own
  // metadata; its address and audience helpers moved to the OAuth module.
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/mcp-config`,
    names: oauthConfigNames,
    to: engineOAuthConfig
  }),
  // Renamed helpers keep the site's binding as an alias, so its own
  // references do not have to change.
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/mcp-config`,
    names: ['mcpValidAudiences'],
    to: engineOAuthConfig,
    rename: { mcpValidAudiences: 'agentResourceAudiences' }
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/mcp-config`,
    names: ['mcpValidAudiences'],
    to: engineOAuthConfig,
    rename: { mcpValidAudiences: 'agentResourceAudiences' }
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${engineApi}/oauth-resource`,
    names: ['verifyMcpAccessToken'],
    to: `${engineApi}/oauth-resource`,
    rename: { verifyMcpAccessToken: 'verifyAgentAccessToken' }
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/oauth-resource`,
    names: ['verifyMcpAccessToken'],
    to: `${engineApi}/oauth-resource`,
    rename: { verifyMcpAccessToken: 'verifyAgentAccessToken' }
  }),
  ...[
    ['auth', `${engineApi}/auth`],
    ['scopes', `${engineApi}/scopes`],
    ['contracts', `${engineApi}/contracts`],
    ['agent-operations', `${engineApi}/agent-operations`],
    ['api-operations', `${engineApi}/operations`],
    ['block-input', `${engineApi}/block-input`],
    ['oauth-resource', `${engineApi}/oauth-resource`],
    ['operations/context', '@carlinacms/sveltekit/server/operation-context'],
    ['operations/registry', '@carlinacms/sveltekit/server/operations/registry'],
    [
      'operations/page-operations',
      '@carlinacms/sveltekit/server/operations/page-operations'
    ]
  ].map(([from, to]) =>
    Object.freeze({
      since: agentTransportRelease,
      from: `${agent}/${from}`,
      to
    })
  ),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/operations`,
    names: agentOperationNames,
    to: `${agent}/operations`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/operations`,
    to: '@carlinacms/sveltekit/server/operations'
  }),
  // The facade also re-exported the editable-surface REST handlers, which
  // live in the agent package's own module now.
  Object.freeze({
    since: agentTransportRelease,
    from: `${agent}/api-operations`,
    names: editableSurfaceRestNames,
    to: `${agent}/editable-surface-rest`
  }),
  // The bare `@carlinacms/agent` root no longer forwards the engine's
  // contracts, operations or configuration; it keeps only its own transport
  // helpers. Each name below has moved to the module that declares it.
  Object.freeze({
    since: agentTransportRelease,
    from: agent,
    names: agentRootContractNames,
    to: `${engineApi}/contracts`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: agent,
    names: agentRootOperationNames,
    to: '@carlinacms/sveltekit/server/operations'
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: agent,
    names: agentRootToolResultNames,
    to: `${agent}/mcp/tool-result`
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: agent,
    names: agentRootOAuthConfigNames,
    to: engineOAuthConfig
  }),
  Object.freeze({
    since: agentTransportRelease,
    from: agent,
    names: ['mcpValidAudiences'],
    to: engineOAuthConfig,
    rename: { mcpValidAudiences: 'agentResourceAudiences' }
  }),
  Object.freeze({
    since: kitThreeRelease,
    from: '@carlinacms/sveltekit/kit-compat',
    names: ['cmsPath'],
    to: '@carlinacms/sveltekit/paths'
  })
]);

function releaseParts(value) {
  return value
    .split(/[-+]/, 1)[0]
    .split('.')
    .map((part) => Number(part));
}

/**
 * The first file a conditional or array export target resolves to, or null
 * when it blocks the subpath (a `null` target) or names no condition this
 * check can read. Conditional objects are followed through `import` and then
 * `default`, recursively.
 */
function resolveExportValue(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const target = resolveExportValue(entry);
      if (target !== null) return target;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const condition of ['import', 'default']) {
      if (Object.hasOwn(value, condition)) {
        return resolveExportValue(value[condition]);
      }
    }
  }
  return null;
}

/**
 * The file a package `exports` map gives a subpath, or null when it has none:
 * the most specific matching pattern wins, as in Node, and a `null` target
 * blocks the subpath rather than falling through to a broader pattern.
 */
export function resolveExportTarget(exportsField, subpath) {
  const field = exportsField ?? {};
  const key = subpath === '' ? '.' : `./${subpath}`;
  if (Object.hasOwn(field, key)) return resolveExportValue(field[key]);
  let best;
  for (const [pattern, target] of Object.entries(field)) {
    const star = pattern.indexOf('*');
    if (star < 0) continue;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (
      !key.startsWith(prefix) ||
      !key.endsWith(suffix) ||
      key.length < prefix.length + suffix.length
    ) {
      continue;
    }
    if (
      !best ||
      prefix.length > best.prefix.length ||
      (prefix.length === best.prefix.length &&
        pattern.length > best.pattern.length)
    ) {
      best = { pattern, prefix, suffix, target };
    }
  }
  if (!best) return null;
  const target = resolveExportValue(best.target);
  if (target === null) return null;
  return target.replace(
    '*',
    key.slice(best.prefix.length, key.length - best.suffix.length)
  );
}

/**
 * Moves whose old entry point no longer resolves (`stillResolves` answers for
 * one package specifier) but whose first release is later than `version`.
 * Releasing such a train would remove an import before `carlinacms upgrade`
 * rewrites it, so versioning refuses.
 */
export function unreleasedImportMoves(
  version,
  stillResolves,
  moves = importMoves
) {
  const released = new Set(importMovesForTarget(version, moves));
  return moves.filter(
    (move) => !released.has(move) && !stillResolves(move.from)
  );
}

function reachesRelease(target, since) {
  const [major, minor, patch] = releaseParts(target);
  const [sinceMajor, sinceMinor, sincePatch] = releaseParts(since);
  return (major - sinceMajor || minor - sinceMinor || patch - sincePatch) >= 0;
}

/** The moves an upgrade to `target` applies. */
export function importMovesForTarget(target, moves = importMoves) {
  return moves.filter((move) => reachesRelease(target, move.since));
}

/** Whether the packages of release `target` need SvelteKit 3. */
export function requiresKitThree(target) {
  return reachesRelease(target, kitThreeRelease);
}

const sourceExtensions = new Set([
  '.ts',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.tsx',
  '.jsx',
  '.svelte'
]);
const skippedDirectories = new Set([
  'node_modules',
  'build',
  'dist',
  'artifacts',
  'coverage',
  'test-results'
]);
/** Dot directories a site serves as routes, so their imports count too. */
const servedDotDirectories = new Set(['.well-known']);
const printWidth = 80;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineAt(source, index) {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (source.charCodeAt(cursor) === 10) line += 1;
  }
  return line;
}

function packageNameOf(specifier) {
  const [scope, name] = specifier.split('/');
  return scope.startsWith('@') ? `${scope}/${name}` : scope;
}

function compileMoves(moves) {
  const bySpecifier = new Map();
  for (const move of moves) {
    const entry = bySpecifier.get(move.from) ?? { named: [], catchAll: null };
    if (move.names) {
      entry.named.push({
        names: new Set(move.names),
        to: move.to,
        rename: move.rename
      });
    } else if (!entry.catchAll) {
      entry.catchAll = move.to;
    }
    bySpecifier.set(move.from, entry);
  }
  return bySpecifier;
}

function moveFor(compiled, name) {
  for (const move of compiled.named) {
    if (move.names.has(name)) return move;
  }
  return undefined;
}

function destinationFor(compiled, specifier, name) {
  return moveFor(compiled, name)?.to ?? compiled.catchAll ?? specifier;
}

/** The name a moved export has now, when the move renamed it. */
function renamedTo(compiled, name) {
  return moveFor(compiled, name)?.rename?.[name];
}

/** `name` becomes `renamed as name`, keeping the site's own binding. */
function aliasedEntry(entry, renamed) {
  const typePrefix = entry.text.startsWith('type ') ? 'type ' : '';
  const alias = entry.text.split(/\s+as\s+/)[1]?.trim() ?? entry.name;
  return alias === renamed
    ? `${typePrefix}${renamed}`
    : `${typePrefix}${renamed} as ${alias}`;
}

/** ` (old is now new, …)` for the names a move renamed. */
function renameNote(compiled, names) {
  const renamed = names
    .map((name) => [name, renamedTo(compiled, name)])
    .filter(([, next]) => next);
  if (!renamed.length) return '';
  return ` (${renamed
    .map(([name, next]) => `${name} is now ${next}`)
    .join(', ')})`;
}

/** The source with comments and string literals blanked, offsets kept. */
function codeOnly(source) {
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
    (text) => text.replace(/[^\n]/g, ' ')
  );
}

/** The source with comments blanked, offsets and string literals kept. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (text) =>
    text.replace(/[^\n]/g, ' ')
  );
}

/** Every `binding.member` name used in the source. */
function namespaceMembers(source, binding) {
  const pattern = new RegExp(
    `(?<![\\w$.])${escapeRegExp(binding)}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`,
    'g'
  );
  return [
    ...new Set([...codeOnly(source).matchAll(pattern)].map((match) => match[1]))
  ];
}

/** Names reachable from a namespace binding that moved or were renamed. */
function movedNamespaceMembers(source, binding, compiled, specifier) {
  return namespaceMembers(source, binding).filter(
    (name) =>
      renamedTo(compiled, name) !== undefined ||
      destinationFor(compiled, specifier, name) !==
        (compiled.catchAll ?? specifier)
  );
}

const dynamicBinding =
  /\b(?:const|let|var)\s+(\{[^{}]*\}|[A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?$/;

/**
 * The names a dynamic `import()` at `index` yields, when its result is
 * destructured or bound to a name used only as `name.member`. Returns `null`
 * for a destructuring whose names cannot be read, so the caller leaves it
 * alone instead of guessing a destination; returns undefined when nothing is
 * bound to the result.
 */
function dynamicImportNames(source, index, end) {
  const declared = source
    .slice(Math.max(0, index - 1000), index)
    .match(dynamicBinding);
  if (!declared) return undefined;
  const pattern = declared[1];
  if (!pattern.startsWith('{')) {
    return usesNamespaceAsWhole(source, pattern, end)
      ? undefined
      : namespaceMembers(source, pattern);
  }
  const entries = withoutComments(pattern)
    .slice(1, -1)
    .split(',')
    .map((text) => text.trim())
    .filter(Boolean);
  if (entries.some((entry) => entry.startsWith('...'))) return null;
  const names = [];
  for (const entry of entries) {
    const name = entry.split(/[:=]/)[0].trim();
    // A computed key or any other syntax this scan cannot read: the import
    // must stay as it is rather than fall through to the module's catch-all.
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
    names.push(name);
  }
  return names;
}

/** Whether a namespace binding is used other than as `binding.member`. */
function usesNamespaceAsWhole(source, binding, declarationEnd) {
  const pattern = new RegExp(
    `(?<![\\w$.])${escapeRegExp(binding)}(?![\\w$])(?!\\s*\\.)`,
    'g'
  );
  for (const match of codeOnly(source).matchAll(pattern)) {
    if (match.index >= declarationEnd) return true;
  }
  return false;
}

const promiseMembers = new Set(['then', 'catch', 'finally']);

function parseSpecifiers(body) {
  return body
    .split(',')
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => {
      const unqualified = text.replace(/^type\s+/, '');
      return { text, name: unqualified.split(/\s+as\s+/)[0].trim() };
    });
}

function formatDeclaration({
  eol,
  indent,
  keyword,
  typeOnly,
  entries,
  quote,
  specifier,
  semicolon,
  trailingComma
}) {
  const head = `${keyword}${typeOnly ? ' type' : ''}`;
  const tail = `from ${quote}${specifier}${quote}${semicolon ? ';' : ''}`;
  const inline = `${head} { ${entries.join(', ')} } ${tail}`;
  // Like Prettier, a single name stays on one line whatever its width.
  if (entries.length === 1 || indent.length + inline.length <= printWidth) {
    return inline;
  }
  const lines = entries.map(
    (entry, index) =>
      `${indent}  ${entry}${index < entries.length - 1 || trailingComma ? ',' : ''}`
  );
  return `${head} {${eol}${lines.join(eol)}${eol}${indent}} ${tail}`;
}

/**
 * Plan the rewrite of one source file. Pure: returns the new payload, the
 * rewrites made and the occurrences a person must change by hand.
 *
 * @param {string} source
 * @param {readonly { from: string, to: string, names?: readonly string[] }[]} [moves]
 */
export function planImportRewrites(source, moves = importMoves) {
  const compiledMoves = compileMoves(moves);
  const specifiers = [...compiledMoves.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);
  const declaration = new RegExp(
    String.raw`(^[ \t]*)?\b(import|export)(\s+type)?\s+(\{[^}]*\}|\*\s+as\s+[A-Za-z_$][\w$]*|\*|[A-Za-z_$][\w$]*\s*,\s*\{[^}]*\}|[A-Za-z_$][\w$]*)\s+from\s+(['"])(` +
      specifiers.join('|') +
      String.raw`)\5(\s*;)?`,
    'gm'
  );
  const sideEffect = new RegExp(
    String.raw`\bimport\s+(['"])(` + specifiers.join('|') + String.raw`)\1`,
    'g'
  );
  const importCall = new RegExp(
    String.raw`\bimport\(\s*(['"])(` +
      specifiers.join('|') +
      String.raw`)\1\s*\)(?:\s*\.\s*([A-Za-z_$][\w$]*))?`,
    'g'
  );
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const newHomes = (compiled) =>
    [
      ...new Set([
        ...(compiled.catchAll ? [compiled.catchAll] : []),
        ...compiled.named.map((move) => move.to)
      ])
    ].join(' or ');

  const rewrites = [];
  const manual = [];
  const edits = [];
  const reportedRanges = [];

  for (const match of source.matchAll(declaration)) {
    const [
      whole,
      leading = '',
      keyword,
      typeKeyword,
      clause,
      quote,
      specifier,
      semicolonText
    ] = match;
    const compiled = compiledMoves.get(specifier);
    const start = match.index + leading.length;
    const end = match.index + whole.length;
    const text = whole.slice(leading.length);
    const line = lineAt(source, start);
    const indent = leading;
    const report = (item) => {
      manual.push(item);
      reportedRanges.push([start, end]);
    };
    const replaceSpecifier = (target) =>
      text.replace(`${quote}${specifier}${quote}`, `${quote}${target}${quote}`);

    if (clause.startsWith('{')) {
      const body = clause.slice(1, -1);
      if (/\/\/|\/\*/.test(body)) {
        const plain = parseSpecifiers(withoutComments(body));
        const renamed = plain
          .map((entry) => [entry.name, renamedTo(compiled, entry.name)])
          .filter(([, next]) => next);
        if (renamed.length) {
          report({
            line,
            reason: `split this ${keyword} from ${specifier} by hand (comments inside the braces, and ${renamed
              .map(([name, next]) => `${name} is now ${next}`)
              .join(', ')})`
          });
          continue;
        }
        const targets = new Set(
          plain.map((entry) => destinationFor(compiled, specifier, entry.name))
        );
        if (targets.size === 1) {
          const [target] = targets;
          if (target !== specifier) {
            edits.push({ start, end, payload: replaceSpecifier(target) });
            rewrites.push({ line, from: specifier, to: [target] });
          } else {
            reportedRanges.push([start, end]);
          }
        } else if (targets.size > 1) {
          report({
            line,
            reason: `split this ${keyword} from ${specifier} by hand (comments inside the braces): ${[
              ...targets
            ].join(', ')}`
          });
        }
        continue;
      }
      const entries = parseSpecifiers(body).map((entry) => ({
        ...entry,
        target: destinationFor(compiled, specifier, entry.name),
        renamed: renamedTo(compiled, entry.name)
      }));
      const groups = new Map();
      for (const entry of entries) {
        const group = groups.get(entry.target) ?? [];
        group.push(
          entry.renamed ? aliasedEntry(entry, entry.renamed) : entry.text
        );
        groups.set(entry.target, group);
      }
      if (groups.size === 0) continue;
      if (groups.size === 1) {
        const [target] = groups.keys();
        const renamed = entries.some((entry) => entry.renamed);
        if (target === specifier && !renamed) {
          // Every name stays: a specifier that is also a destination.
          reportedRanges.push([start, end]);
          continue;
        }
        edits.push({
          start,
          end,
          payload: renamed
            ? formatDeclaration({
                eol,
                indent,
                keyword,
                typeOnly: Boolean(typeKeyword),
                entries: groups.get(target),
                quote,
                specifier: target,
                semicolon: Boolean(semicolonText),
                trailingComma: /,\s*$/.test(body)
              })
            : replaceSpecifier(target)
        });
        rewrites.push({ line, from: specifier, to: [target] });
        continue;
      }
      const trailingComma = /,\s*$/.test(body);
      const payload = [...groups.entries()]
        .map(([target, group]) =>
          formatDeclaration({
            eol,
            indent,
            keyword,
            typeOnly: Boolean(typeKeyword),
            entries: group,
            quote,
            specifier: target,
            semicolon: Boolean(semicolonText),
            trailingComma
          })
        )
        .join(`${eol}${indent}`);
      edits.push({ start, end, payload });
      rewrites.push({ line, from: specifier, to: [...groups.keys()] });
      continue;
    }

    if (clause === '*') {
      const renamed = compiled.named.flatMap((move) =>
        Object.keys(move.rename ?? {})
      );
      const renameAdvice = renamed.length
        ? `${renameNote(compiled, renamed)}; add an explicit re-export if consumers need the old name`
        : '';
      if (!compiled.catchAll) {
        report({
          line,
          reason: `${keyword} * from ${specifier} no longer includes ${[
            ...new Set(compiled.named.map((move) => move.to))
          ].join(
            ', '
          )}; re-export those names explicitly if the site needs them${renameNote(compiled, renamed)}`
        });
        continue;
      }
      const targets = [
        ...new Set([
          ...compiled.named.map((move) => move.to),
          compiled.catchAll
        ])
      ];
      const payload = targets
        .map(
          (target) =>
            `${keyword}${typeKeyword ? ' type' : ''} * from ${quote}${target}${quote}${semicolonText ? ';' : ''}`
        )
        .join(`${eol}${indent}`);
      edits.push({ start, end, payload });
      rewrites.push({ line, from: specifier, to: targets });
      if (renamed.length) {
        report({
          line,
          reason: `${keyword} * from ${specifier} does not export ${renamed.join(
            ', '
          )} under the old ${renamed.length === 1 ? 'name' : 'names'}${renameAdvice}`
        });
      }
      continue;
    }

    const namespace = clause.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
    if (namespace) {
      const binding = namespace[1];
      if (compiled.catchAll) {
        edits.push({
          start,
          end,
          payload: replaceSpecifier(compiled.catchAll)
        });
        rewrites.push({ line, from: specifier, to: [compiled.catchAll] });
      }
      const moved =
        keyword === 'import'
          ? movedNamespaceMembers(source, binding, compiled, specifier)
          : [];
      const wholeUse =
        keyword === 'import' &&
        compiled.named.length > 0 &&
        usesNamespaceAsWhole(source, binding, end);
      if (keyword === 'export' && compiled.named.length) {
        report({
          line,
          reason: `the namespace ${binding} re-exported from ${specifier} no longer holds the names now in ${[
            ...new Set(compiled.named.map((move) => move.to))
          ].join(', ')}`
        });
      } else if (wholeUse) {
        report({
          line,
          reason: `the namespace ${binding} is used as a whole, but its names now come from ${newHomes(compiled)}; import them by name`
        });
      } else if (moved.length) {
        const destinations = [
          ...new Set(
            moved.map((name) => destinationFor(compiled, specifier, name))
          )
        ];
        const stayed =
          destinations.length === 1 && destinations[0] === specifier;
        report({
          line,
          reason: stayed
            ? `${binding}.${moved.join(`, ${binding}.`)} ${
                moved.length === 1 ? 'is' : 'are'
              } renamed${renameNote(compiled, moved)}`
            : `${binding}.${moved.join(`, ${binding}.`)} moved; import ${
                moved.length === 1 ? 'it' : 'them'
              } from ${destinations.join(' or ')}${renameNote(compiled, moved)}`
        });
      }
      continue;
    }

    if (compiled.catchAll || compiled.named.length) {
      report({
        line,
        reason: `${specifier} has no default export; rewrite this import by hand`
      });
    }
  }

  const edited = (index) =>
    edits.some((edit) => index >= edit.start && index < edit.end);

  for (const match of source.matchAll(sideEffect)) {
    const compiled = compiledMoves.get(match[2]);
    if (!compiled.catchAll || edited(match.index)) continue;
    edits.push({
      start: match.index,
      end: match.index + match[0].length,
      payload: `import ${match[1]}${compiled.catchAll}${match[1]}`
    });
    rewrites.push({
      line: lineAt(source, match.index),
      from: match[2],
      to: [compiled.catchAll]
    });
  }

  // `import('…').Name` names its member, so a type query can move; a bare
  // `import('…')` can, too, when every name has the same new home.
  for (const match of source.matchAll(importCall)) {
    const [whole, quote, specifier, accessed] = match;
    // `import('…').then(…)` is a runtime import, not a type query.
    const member = promiseMembers.has(accessed) ? undefined : accessed;
    const compiled = compiledMoves.get(specifier);
    if (edited(match.index)) continue;
    const line = lineAt(source, match.index);
    const names = member
      ? [member]
      : dynamicImportNames(source, match.index, match.index + whole.length);
    if (names === null) {
      reportedRanges.push([match.index, match.index + whole.length]);
      manual.push({
        line,
        reason: `the names destructured from import(${quote}${specifier}${quote}) could not be read; check this import by hand`
      });
      continue;
    }
    const targets = names
      ? [
          ...new Set(
            names.map((name) => destinationFor(compiled, specifier, name))
          )
        ]
      : [];
    const renamed = (names ?? []).filter((name) => renamedTo(compiled, name));
    if (renamed.length) {
      reportedRanges.push([match.index, match.index + whole.length]);
      manual.push({
        line,
        reason: `${renamed.join(', ')} from import(${quote}${specifier}${quote}) ${
          renamed.length === 1 ? 'has' : 'have'
        } been renamed${renameNote(compiled, renamed)}; update this by hand`
      });
      continue;
    }
    const target =
      targets.length === 1
        ? targets[0]
        : names?.length === 0 || compiled.named.length === 0
          ? (compiled.catchAll ?? specifier)
          : specifier;
    if (target === specifier) {
      // The reference points at names that stay, so a later residue scan
      // must not report the same string again.
      reportedRanges.push([match.index, match.index + whole.length]);
      const moved = (names ?? []).filter(
        (name) => destinationFor(compiled, specifier, name) !== specifier
      );
      if (
        moved.length ||
        (!names && (compiled.catchAll || compiled.named.length))
      ) {
        reportedRanges.push([match.index, match.index + whole.length]);
        manual.push({
          line,
          reason: moved.length
            ? `${moved.join(', ')} from import(${quote}${specifier}${quote}) moved to ${newHomes(compiled)}; import ${moved.length === 1 ? 'it' : 'them'} from there`
            : `import(${quote}${specifier}${quote}) may use names that moved to ${newHomes(compiled)}; check it by hand`
        });
      }
      continue;
    }
    edits.push({
      start: match.index,
      end: match.index + whole.length,
      payload: whole.replace(
        `${quote}${specifier}${quote}`,
        `${quote}${target}${quote}`
      )
    });
    rewrites.push({ line, from: specifier, to: [target] });
  }

  // Any other reference to a specifier that no longer exists, in a position
  // that names a module: require() or a vi.mock() family call. A string in a
  // package.json key or a fixture value is not an import and is left alone.
  for (const [specifier, compiled] of compiledMoves) {
    const renamed = compiled.named.flatMap((move) =>
      Object.keys(move.rename ?? {})
    );
    const anyMoved =
      Boolean(compiled.catchAll) ||
      compiled.named.some(
        (move) => move.to !== specifier || Object.keys(move.rename ?? {}).length
      );
    if (!anyMoved) continue;
    const reference = new RegExp(
      String.raw`(?:\b(?:require(?:\.resolve)?|import)\s*\(|\bvi\.(?:mock|doMock|unmock|importActual|importMock)\s*\()(?:\s|\/\*[\s\S]*?\*\/)*(['"\`])${escapeRegExp(specifier)}\1`,
      'g'
    );
    for (const match of source.matchAll(reference)) {
      if (
        edited(match.index) ||
        reportedRanges.some(
          ([start, end]) => match.index >= start && match.index < end
        )
      ) {
        continue;
      }
      const line = lineAt(source, match.index);
      const homes = newHomes(compiled);
      manual.push({
        line,
        reason: compiled.catchAll
          ? `${specifier} has moved; change this reference to ${homes}${renameNote(compiled, renamed)}`
          : homes === specifier
            ? `${specifier} no longer exports ${renamed
                .map((name) => `${name} (now ${renamedTo(compiled, name)})`)
                .join(', ')}; update this reference by hand`
            : `${specifier} no longer provides the names this reference expects; change it to ${homes}${renameNote(compiled, renamed)}`
      });
    }
  }

  edits.sort((left, right) => left.start - right.start);
  let payload = '';
  let cursor = 0;
  for (const edit of edits) {
    payload += source.slice(cursor, edit.start) + edit.payload;
    cursor = edit.end;
  }
  payload += source.slice(cursor);

  const reported = new Set();
  const uniqueManual = manual
    .sort((left, right) => left.line - right.line)
    .filter((item) => {
      const key = `${item.line}:${item.reason}`;
      if (reported.has(key)) return false;
      reported.add(key);
      return true;
    });
  return {
    payload,
    changed: payload !== source,
    rewrites,
    manual: uniqueManual
  };
}

export async function collectSourceFiles(root, directory = root, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (
        skippedDirectories.has(entry.name) ||
        (entry.name.startsWith('.') && !servedDotDirectories.has(entry.name))
      ) {
        continue;
      }
      await collectSourceFiles(root, path.join(directory, entry.name), files);
    } else if (
      entry.isFile() &&
      sourceExtensions.has(path.extname(entry.name))
    ) {
      files.push(path.join(directory, entry.name));
    }
  }
  return files;
}

/**
 * Plan import rewrites for every source file of a site. Dependencies, build
 * output and dot directories are skipped, except for the dot directories a
 * site serves as routes (`.well-known`).
 *
 * @param {string} projectDirectory
 * @param {Parameters<typeof planImportRewrites>[1]} [moves]
 */
export async function planSourceImportRewrites(
  projectDirectory,
  moves = importMoves
) {
  const specifiers = [...new Set(moves.map((move) => move.from))];
  const files = [];
  const importedPackages = new Set();
  const destinationPackages = new Set(
    moves.map((move) => packageNameOf(move.to))
  );
  for (const absolutePath of (
    await collectSourceFiles(projectDirectory)
  ).sort()) {
    const source = await readFile(absolutePath, 'utf8');
    const relevant = specifiers.some((specifier) => source.includes(specifier));
    const plan = relevant
      ? planImportRewrites(source, moves)
      : { payload: source, changed: false, rewrites: [], manual: [] };
    for (const name of destinationPackages) {
      if (
        new RegExp(`(['"])${escapeRegExp(name)}(?:/[^'"]*)?\\1`).test(
          plan.payload
        )
      ) {
        importedPackages.add(name);
      }
    }
    if (plan.changed || plan.manual.length) {
      files.push({
        path: path
          .relative(projectDirectory, absolutePath)
          .split(path.sep)
          .join('/'),
        absolutePath,
        original: source,
        ...plan
      });
    }
  }
  return { files, importedPackages: [...importedPackages].sort() };
}
