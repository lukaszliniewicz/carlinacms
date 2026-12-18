import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  dataSubjectRetentionNames,
  domainContractNames
} from './moved-import-names.mjs';

const coreDomainCapabilities = '@carlinacms/core/private-domain-capabilities';
/** The first release in which the domain contracts left core. */
const domainContractsRelease = '0.11.0';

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
  })
]);

function releaseParts(value) {
  return value
    .split(/[-+]/, 1)[0]
    .split('.')
    .map((part) => Number(part));
}

/**
 * Moves whose old core entry point is gone from `coreExports` (core's
 * package.json `exports`) but whose first release is later than `version`.
 * Releasing such a train would remove an import before `carlinacms upgrade`
 * rewrites it, so versioning refuses.
 */
export function unreleasedImportMoves(
  version,
  coreExports,
  moves = importMoves
) {
  const released = new Set(importMovesForTarget(version, moves));
  return moves.filter((move) => {
    const subpath = move.from.match(/^@carlinacms\/core\/(.+)$/)?.[1];
    return (
      subpath !== undefined &&
      !Object.hasOwn(coreExports, `./${subpath}`) &&
      !released.has(move)
    );
  });
}

/** The moves an upgrade to `target` applies. */
export function importMovesForTarget(target, moves = importMoves) {
  const [major, minor, patch] = releaseParts(target);
  return moves.filter((move) => {
    const [sinceMajor, sinceMinor, sincePatch] = releaseParts(move.since);
    return (
      (major - sinceMajor || minor - sinceMinor || patch - sincePatch) >= 0
    );
  });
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
      entry.named.push({ names: new Set(move.names), to: move.to });
    } else if (!entry.catchAll) {
      entry.catchAll = move.to;
    }
    bySpecifier.set(move.from, entry);
  }
  return bySpecifier;
}

function destinationFor(compiled, specifier, name) {
  for (const move of compiled.named) {
    if (move.names.has(name)) return move.to;
  }
  return compiled.catchAll ?? specifier;
}

/** The source with comments and string literals blanked, offsets kept. */
function codeOnly(source) {
  return source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
    (text) => text.replace(/[^\n]/g, ' ')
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

/** Names reachable from a namespace binding that moved elsewhere. */
function movedNamespaceMembers(source, binding, compiled, specifier) {
  return namespaceMembers(source, binding).filter(
    (name) =>
      destinationFor(compiled, specifier, name) !==
      (compiled.catchAll ?? specifier)
  );
}

const dynamicBinding =
  /\b(?:const|let|var)\s+(\{[^{}]*\}|[A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?$/;

/**
 * The names a dynamic `import()` at `index` yields, when its result is
 * destructured or bound to a name used only as `name.member`; otherwise
 * undefined.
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
  const entries = pattern
    .slice(1, -1)
    .split(',')
    .map((text) => text.trim())
    .filter(Boolean);
  if (entries.some((entry) => entry.startsWith('...'))) return undefined;
  return entries.map((entry) => entry.split(/[:=]/)[0].trim());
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
        const targets = new Set(
          parseSpecifiers(body.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')).map(
            (entry) => destinationFor(compiled, specifier, entry.name)
          )
        );
        if (targets.size === 1) {
          const [target] = targets;
          if (target !== specifier) {
            edits.push({ start, end, payload: replaceSpecifier(target) });
            rewrites.push({ line, from: specifier, to: [target] });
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
      const entries = parseSpecifiers(body);
      const groups = new Map();
      for (const entry of entries) {
        const target = destinationFor(compiled, specifier, entry.name);
        const group = groups.get(target) ?? [];
        group.push(entry.text);
        groups.set(target, group);
      }
      if (groups.size === 0) continue;
      if (groups.size === 1) {
        const [target] = groups.keys();
        if (target === specifier) continue;
        edits.push({ start, end, payload: replaceSpecifier(target) });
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
      if (!compiled.catchAll) {
        report({
          line,
          reason: `export * from ${specifier} no longer includes ${[
            ...new Set(compiled.named.map((move) => move.to))
          ].join(
            ', '
          )}; re-export those names explicitly if the site needs them`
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
        report({
          line,
          reason: `${binding}.${moved.join(`, ${binding}.`)} moved; import ${
            moved.length === 1 ? 'it' : 'them'
          } from ${[
            ...new Set(
              moved.map((name) => destinationFor(compiled, specifier, name))
            )
          ].join(' or ')}`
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
    const targets = names
      ? [
          ...new Set(
            names.map((name) => destinationFor(compiled, specifier, name))
          )
        ]
      : [];
    const target =
      targets.length === 1
        ? targets[0]
        : names?.length === 0 || compiled.named.length === 0
          ? (compiled.catchAll ?? specifier)
          : specifier;
    if (target === specifier) {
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

  // Any other reference to a specifier that no longer exists, such as
  // vi.mock(), is reported where it stands in the original source.
  for (const [specifier, compiled] of compiledMoves) {
    if (!compiled.catchAll) continue;
    const residue = new RegExp(`(['"\`])${escapeRegExp(specifier)}\\1`, 'g');
    for (const match of source.matchAll(residue)) {
      if (
        edited(match.index) ||
        reportedRanges.some(
          ([start, end]) => match.index >= start && match.index < end
        )
      ) {
        continue;
      }
      const line = lineAt(source, match.index);
      manual.push({
        line,
        reason: `${specifier} has moved; change this reference to ${newHomes(compiled)}`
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

async function collectSourceFiles(root, directory = root, files = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || skippedDirectories.has(entry.name)) {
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
 * Plan import rewrites for every source file of a site. Directories whose
 * name starts with a dot, dependencies and build output are skipped.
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
