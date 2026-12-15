import path from 'node:path';

const KNIP_CATEGORIES = new Set([
  'files',
  'dependencies',
  'devDependencies',
  'optionalPeerDependencies',
  'unlisted',
  'unresolved',
  'exports',
  'types',
  'enumMembers',
  'namespaceMembers',
  'catalog',
  'catalogReferences',
  'binaries',
  'duplicates'
]);

/** @typedef {{ path: string, rule: string, message: string, line?: number, column?: number }} Finding */

/** @param {unknown} value */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {string} value */
function posixPath(value) {
  return value.replaceAll('\\', '/');
}

/** @param {unknown} value @param {string} context */
function requireRecord(value, context) {
  if (!isRecord(value)) throw new TypeError(`${context} must be an object.`);
  return value;
}

/** @param {unknown} value @param {string} context */
function requireString(value, context) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${context} must be a non-empty string.`);
  }
  return value;
}

/** @param {unknown} value @param {string} context */
function requirePosition(value, context) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new TypeError(`${context} must be a non-negative integer.`);
  }
  return value;
}

/** @param {unknown} value @param {string} context */
function requireText(value, context) {
  if (typeof value !== 'string')
    throw new TypeError(`${context} must be a string.`);
  return value;
}

/** @param {Finding[]} findings */
function sortFindings(findings) {
  return findings.sort(
    (left, right) =>
      left.path.localeCompare(right.path) ||
      left.rule.localeCompare(right.rule) ||
      (left.line ?? Number.MAX_SAFE_INTEGER) -
        (right.line ?? Number.MAX_SAFE_INTEGER) ||
      (left.column ?? Number.MAX_SAFE_INTEGER) -
        (right.column ?? Number.MAX_SAFE_INTEGER) ||
      left.message.localeCompare(right.message)
  );
}

/**
 * Parse diagnostics emitted by `tsc --pretty false`.
 *
 * @param {string} stdout
 * @returns {Finding[]}
 */
export function parseTypes(stdout) {
  if (typeof stdout !== 'string')
    throw new TypeError('TypeScript output must be a string.');

  /** @type {Finding[]} */
  const findings = [];
  const diagnosticPattern = /^(.*)\((\d+),(\d+)\): error TS(\d+): (.*)$/;
  for (const [index, line] of stdout.split(/\r?\n/).entries()) {
    if (line.trim() === '') continue;

    const match = diagnosticPattern.exec(line);
    if (match) {
      const [, filePath, lineNumber, columnNumber, code, message] = match;
      if (!filePath)
        throw new Error(
          `TypeScript diagnostic on output line ${index + 1} has no path.`
        );
      findings.push({
        path: posixPath(filePath),
        rule: `TS${code}`,
        message: message ?? '',
        line: Number(lineNumber),
        column: Number(columnNumber)
      });
      continue;
    }

    if (/^\s/.test(line) && findings.length > 0) {
      const previous = findings[findings.length - 1];
      previous.message += `\n${line.replace(/\s+$/, '')}`;
      continue;
    }

    throw new Error(
      `Unrecognized TypeScript output on line ${index + 1}: ${line}`
    );
  }
  return findings;
}

/**
 * Normalize checkout-specific paths and pnpm peer folders in one finding.
 * The input remains untouched; diagnostic metadata is copied as-is.
 *
 * @param {Finding & Record<string, unknown>} finding
 * @param {string} root
 * @returns {Finding & Record<string, unknown>}
 */
export function normalizeDiagnostic(finding, root) {
  const diagnostic = requireRecord(finding, 'Diagnostic');
  const filePath = requireText(diagnostic.path, 'Diagnostic path');
  const message = requireText(diagnostic.message, 'Diagnostic message');
  const normalizedRoot = posixPath(path.resolve(root));
  const rootPrefix = `${normalizedRoot}/`;
  let normalizedMessage = posixPath(message).replaceAll(rootPrefix, '');
  normalizedMessage = normalizedMessage.replace(
    /(^|[^A-Za-z0-9_.-])node_modules\/\.pnpm\/[^/]+\/node_modules\//g,
    '$1node_modules/'
  );
  let normalizedPath = posixPath(filePath);
  if (normalizedPath.startsWith(rootPrefix))
    normalizedPath = normalizedPath.slice(rootPrefix.length);
  normalizedPath = normalizedPath.replace(
    /(^|[^A-Za-z0-9_.-])node_modules\/\.pnpm\/[^/]+\/node_modules\//g,
    '$1node_modules/'
  );

  return {
    ...diagnostic,
    path: normalizedPath,
    message: normalizedMessage
  };
}

/**
 * Parse ESLint's JSON result array into stable workspace-relative findings.
 *
 * @param {unknown} results
 * @param {string} root
 * @returns {Finding[]}
 */
export function parseEslint(results, root) {
  if (!Array.isArray(results))
    throw new TypeError('ESLint output must be an array.');
  const workspaceRoot = path.resolve(root);
  /** @type {Finding[]} */
  const findings = [];

  for (const [resultIndex, item] of results.entries()) {
    const result = requireRecord(item, `ESLint result ${resultIndex + 1}`);
    const filePath = requireString(
      result.filePath,
      `ESLint result ${resultIndex + 1} filePath`
    );
    if (!path.isAbsolute(filePath)) {
      throw new Error(`ESLint result filePath must be absolute: ${filePath}`);
    }
    const relativePath = path.relative(workspaceRoot, path.resolve(filePath));
    if (
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw new Error(
        `ESLint result is outside the workspace root: ${filePath}`
      );
    }
    if (
      result.fatalErrorCount === 1 ||
      (typeof result.fatalErrorCount === 'number' && result.fatalErrorCount > 0)
    ) {
      throw new Error(`ESLint reported a fatal error for ${filePath}.`);
    }
    if (!Array.isArray(result.messages)) {
      throw new TypeError(`ESLint messages for ${filePath} must be an array.`);
    }

    for (const [messageIndex, rawMessage] of result.messages.entries()) {
      const message = requireRecord(
        rawMessage,
        `ESLint message ${messageIndex + 1} for ${filePath}`
      );
      if (message.fatal === true) {
        throw new Error(`ESLint reported a fatal diagnostic for ${filePath}.`);
      }
      const rule = requireString(
        message.ruleId,
        `ESLint message ruleId for ${filePath}`
      );
      const text = requireText(
        message.message,
        `ESLint message text for ${filePath}`
      );
      /** @type {Finding} */
      const finding = {
        path: posixPath(relativePath),
        rule,
        message: text
      };
      if (message.line !== undefined) {
        finding.line = requirePosition(
          message.line,
          `ESLint message line for ${filePath}`
        );
      }
      if (message.column !== undefined) {
        finding.column = requirePosition(
          message.column,
          `ESLint message column for ${filePath}`
        );
      }
      findings.push(finding);
    }
  }

  return sortFindings(findings);
}

/** @param {unknown} value */
function isEmptyCategory(value) {
  if (value === null || value === undefined || value === false || value === '')
    return true;
  return Array.isArray(value) && value.length === 0;
}

/** @param {unknown} rawIssue @param {string} category @param {string} file */
function parseKnipEntry(rawIssue, category, file) {
  const issue = requireRecord(rawIssue, `Knip ${category} entry for ${file}`);
  /** @type {Finding} */
  const finding = {
    path: posixPath(file),
    rule: category,
    message: requireString(issue.name, `Knip ${category} name for ${file}`)
  };
  if (issue.line !== undefined && issue.line !== null) {
    finding.line = requirePosition(
      issue.line,
      `Knip ${category} line for ${file}`
    );
  }
  if (issue.col !== undefined && issue.col !== null) {
    finding.column = requirePosition(
      issue.col,
      `Knip ${category} column for ${file}`
    );
  }
  return finding;
}

/**
 * Parse Knip 6 JSON issue categories into stable findings.
 *
 * @param {unknown} output
 * @returns {Finding[]}
 */
export function parseKnip(output) {
  const knip = requireRecord(output, 'Knip output');
  if (!Array.isArray(knip.issues))
    throw new TypeError('Knip issues must be an array.');
  /** @type {Finding[]} */
  const findings = [];

  for (const [issueIndex, rawFileIssue] of knip.issues.entries()) {
    const fileIssue = requireRecord(
      rawFileIssue,
      `Knip file issue ${issueIndex + 1}`
    );
    const file = requireString(
      fileIssue.file,
      `Knip file issue ${issueIndex + 1} file`
    );
    for (const [category, rawEntries] of Object.entries(fileIssue)) {
      if (category === 'file') continue;
      if (!KNIP_CATEGORIES.has(category)) {
        if (!isEmptyCategory(rawEntries)) {
          throw new Error(`Unknown non-empty Knip issue category: ${category}`);
        }
        continue;
      }
      if (isEmptyCategory(rawEntries)) continue;

      if (category === 'duplicates') {
        if (!Array.isArray(rawEntries)) {
          throw new TypeError(
            'Knip duplicates category must be an array of duplicate groups.'
          );
        }
        for (const [groupIndex, rawGroup] of rawEntries.entries()) {
          if (!Array.isArray(rawGroup)) {
            throw new TypeError(
              `Knip duplicate group ${groupIndex + 1} must be an array.`
            );
          }
          if (rawGroup.length === 0) continue;
          const group = rawGroup.map((entry) => {
            const issue = requireRecord(
              entry,
              `Knip duplicate group ${groupIndex + 1} entry`
            );
            /** @type {{ name: string, line?: number, column?: number }} */
            const duplicate = {
              name: requireString(
                issue.name,
                `Knip duplicate group ${groupIndex + 1} name`
              )
            };
            if (issue.line !== undefined && issue.line !== null) {
              duplicate.line = requirePosition(
                issue.line,
                `Knip duplicate group ${groupIndex + 1} line`
              );
            }
            if (issue.col !== undefined && issue.col !== null) {
              duplicate.column = requirePosition(
                issue.col,
                `Knip duplicate group ${groupIndex + 1} column`
              );
            }
            return duplicate;
          });
          const names = group.map(({ name }) => name).sort();
          const location = [...group].sort(
            (left, right) =>
              (left.line ?? Number.MAX_SAFE_INTEGER) -
                (right.line ?? Number.MAX_SAFE_INTEGER) ||
              (left.column ?? Number.MAX_SAFE_INTEGER) -
                (right.column ?? Number.MAX_SAFE_INTEGER) ||
              left.name.localeCompare(right.name)
          )[0];
          /** @type {Finding} */
          const finding = {
            path: posixPath(file),
            rule: category,
            message: names.join(' = ')
          };
          if (location.line !== undefined) finding.line = location.line;
          if (location.column !== undefined) finding.column = location.column;
          findings.push(finding);
        }
        continue;
      }

      if (!Array.isArray(rawEntries)) {
        throw new TypeError(
          `Knip ${category} entries for ${file} must be an array.`
        );
      }
      for (const entry of rawEntries)
        findings.push(parseKnipEntry(entry, category, file));
    }
  }

  return sortFindings(findings);
}

/** @param {unknown} value @param {string} context */
function requirePathString(value, context) {
  return posixPath(requireString(value, context));
}

/** @param {string} filePath @param {string} ownerRoot */
function isWithin(filePath, ownerRoot) {
  const candidate = path.resolve(filePath);
  const root = path.resolve(ownerRoot);
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

/** @param {string} filePath @param {{ root: string }} owner */
function ownsSource(filePath, owner) {
  const sourceRoot = path.join(owner.root, 'src');
  const candidate = path.resolve(filePath);
  const root = path.resolve(sourceRoot);
  const relative = path.relative(root, candidate);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/** @param {string} importName @param {{ name: string }} owner */
function ownsSpecifier(importName, owner) {
  return importName === owner.name || importName.startsWith(`${owner.name}/`);
}

/** @param {unknown} target */
function isExportTarget(target) {
  if (target === null || target === undefined || target === false) return false;
  if (typeof target === 'string') return target.length > 0;
  if (Array.isArray(target)) return target.some(isExportTarget);
  if (isRecord(target)) return Object.values(target).some(isExportTarget);
  return false;
}

/** @param {string} specifier @param {{ name: string, manifest: Record<string, unknown> }} owner */
function hasPublicExport(specifier, owner) {
  const exportsField = owner.manifest.exports;
  if (specifier === owner.name) {
    if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
      return isExportTarget(exportsField);
    }
    if (!isRecord(exportsField)) return false;
    const subpathKeys = Object.keys(exportsField).filter(
      (key) => key === '.' || key.startsWith('./')
    );
    if (subpathKeys.length === 0) return isExportTarget(exportsField);
    return (
      Object.hasOwn(exportsField, '.') && isExportTarget(exportsField['.'])
    );
  }
  if (!specifier.startsWith(`${owner.name}/`)) return false;

  const subpath = `./${specifier.slice(owner.name.length + 1)}`;
  if (!isRecord(exportsField)) return false;

  if (Object.hasOwn(exportsField, subpath)) {
    return isExportTarget(exportsField[subpath]);
  }

  const patterns = Object.keys(exportsField)
    .filter((key) => {
      const firstWildcard = key.indexOf('*');
      return (
        key.startsWith('./') &&
        firstWildcard >= 0 &&
        firstWildcard === key.lastIndexOf('*')
      );
    })
    .map((key) => {
      const wildcardAt = key.indexOf('*');
      const prefix = key.slice(0, wildcardAt);
      const suffix = key.slice(wildcardAt + 1);
      return { key, prefix, suffix };
    })
    .filter(
      ({ prefix, suffix }) =>
        subpath.length >= prefix.length + suffix.length &&
        subpath.startsWith(prefix) &&
        subpath.endsWith(suffix)
    )
    .sort(
      (left, right) =>
        right.prefix.length +
          right.suffix.length -
          (left.prefix.length + left.suffix.length) ||
        right.prefix.length - left.prefix.length ||
        left.key.localeCompare(right.key)
    );
  const mostSpecific = patterns[0];
  if (mostSpecific) {
    const pattern = mostSpecific.key;
    return isExportTarget(exportsField[pattern]);
  }
  return false;
}

/** @param {Record<string, unknown>} manifest @param {string} dependencyName */
function hasRuntimeDeclaration(manifest, dependencyName) {
  for (const section of [
    'dependencies',
    'peerDependencies',
    'optionalDependencies'
  ]) {
    const declarations = manifest[section];
    if (isRecord(declarations) && Object.hasOwn(declarations, dependencyName))
      return true;
  }
  return false;
}

/** @param {string} filePath @param {{ root: string, name: string, role: string, manifest: Record<string, unknown> }[]} owners */
function ownerForPath(filePath, owners) {
  return [...owners]
    .sort((left, right) => right.root.length - left.root.length)
    .find((owner) => isWithin(filePath, owner.root));
}

/** @param {string} specifier @param {{ root: string, name: string, role: string, manifest: Record<string, unknown> }[]} owners */
function ownerForSpecifier(specifier, owners) {
  return [...owners]
    .sort((left, right) => right.name.length - left.name.length)
    .find((owner) => ownsSpecifier(specifier, owner));
}

/**
 * Parse dependency-cruiser JSON and package-boundary edges without reading
 * source files. Dependency edges are checked regardless of whether they are
 * runtime or type-only edges.
 *
 * @param {unknown} graph
 * @param {{ root: string, name: string, role: string, manifest: Record<string, unknown> }[]} [owners]
 * @returns {Finding[]}
 */
export function parseDependencies(graph, owners = []) {
  const dependencyGraph = requireRecord(graph, 'Dependency graph');
  const summary = requireRecord(
    dependencyGraph.summary,
    'Dependency graph summary'
  );
  const violations = summary.violations;
  const modules = dependencyGraph.modules;
  if (!Array.isArray(violations))
    throw new TypeError('Dependency graph violations must be an array.');
  if (!Array.isArray(modules))
    throw new TypeError('Dependency graph modules must be an array.');
  if (!Array.isArray(owners))
    throw new TypeError('Dependency graph owners must be an array.');

  /** @type {Finding[]} */
  const findings = [];
  for (const [index, rawViolation] of violations.entries()) {
    const violation = requireRecord(
      rawViolation,
      `Dependency graph violation ${index + 1}`
    );
    const from = requirePathString(
      violation.from,
      `Dependency graph violation ${index + 1} from`
    );
    const rule = requireRecord(
      violation.rule,
      `Dependency graph violation ${index + 1} rule`
    );
    const ruleName = requireString(
      rule.name,
      `Dependency graph violation ${index + 1} rule name`
    );
    let cycle = [];
    if (violation.cycle !== undefined) {
      if (!Array.isArray(violation.cycle)) {
        throw new TypeError(
          `Dependency graph violation ${index + 1} cycle must be an array.`
        );
      }
      cycle = violation.cycle.map((entry, cycleIndex) => {
        const cycleModule = requireRecord(
          entry,
          `Dependency graph violation ${index + 1} cycle entry ${cycleIndex + 1}`
        );
        return requirePathString(
          cycleModule.name,
          `Dependency graph violation ${index + 1} cycle entry ${cycleIndex + 1} name`
        );
      });
    }
    findings.push({
      path: from,
      rule: ruleName,
      message: JSON.stringify({
        to:
          violation.to === undefined || violation.to === null
            ? null
            : requirePathString(
                violation.to,
                `Dependency graph violation ${index + 1} to`
              ),
        cycle
      })
    });
  }

  const validatedOwners = owners.map((rawOwner, index) => {
    const owner = requireRecord(
      rawOwner,
      `Dependency graph owner ${index + 1}`
    );
    return {
      root: requireString(
        owner.root,
        `Dependency graph owner ${index + 1} root`
      ),
      name: requireString(
        owner.name,
        `Dependency graph owner ${index + 1} name`
      ),
      role: requireString(
        owner.role,
        `Dependency graph owner ${index + 1} role`
      ),
      manifest: requireRecord(
        owner.manifest,
        `Dependency graph owner ${index + 1} manifest`
      )
    };
  });
  const findingsByIdentity = new Map();

  for (const [moduleIndex, rawModule] of modules.entries()) {
    const module = requireRecord(
      rawModule,
      `Dependency graph module ${moduleIndex + 1}`
    );
    const source = requirePathString(
      module.source,
      `Dependency graph module ${moduleIndex + 1} source`
    );
    const sourceOwner = validatedOwners.find((owner) =>
      ownsSource(source, owner)
    );
    if (!sourceOwner) continue;
    if (!Array.isArray(module.dependencies)) {
      throw new TypeError(
        `Dependency graph edges for ${source} must be an array.`
      );
    }

    const sourceAbsolute = path.resolve(source);
    for (const [edgeIndex, rawEdge] of module.dependencies.entries()) {
      const edge = requireRecord(
        rawEdge,
        `Dependency graph edge ${edgeIndex + 1} for ${source}`
      );
      const specifier = requirePathString(
        edge.module,
        `Dependency graph edge ${edgeIndex + 1} module for ${source}`
      );
      const dependencyTypes = Array.isArray(edge.dependencyTypes)
        ? edge.dependencyTypes.filter((type) => typeof type === 'string').sort()
        : [];
      if (edge.coreModule === true) continue;

      let targetOwner;
      if (
        edge.couldNotResolve !== true &&
        typeof edge.resolved === 'string' &&
        edge.resolved.length > 0
      ) {
        const resolved = posixPath(edge.resolved);
        targetOwner =
          ownerForPath(resolved, validatedOwners) ??
          ownerForPath(
            path.resolve(path.dirname(sourceAbsolute), resolved),
            validatedOwners
          );
      }
      targetOwner ??= ownerForSpecifier(specifier, validatedOwners);
      if (!targetOwner || targetOwner.name === sourceOwner.name) continue;

      const findingPath = source;
      const relativeImport =
        specifier.startsWith('./') || specifier.startsWith('../');
      const edges = [];
      if (relativeImport) {
        edges.push({
          path: findingPath,
          rule: 'package-boundaries/no-relative-cross-package-import',
          message: `Relative import ${specifier} resolves into ${targetOwner.name}.`
        });
      } else {
        if (!hasRuntimeDeclaration(sourceOwner.manifest, targetOwner.name)) {
          edges.push({
            path: findingPath,
            rule: 'package-boundaries/undeclared-package-dependency',
            message: `Missing runtime dependency declaration for ${targetOwner.name} (${dependencyTypes.join(',')}).`
          });
        }
        if (!hasPublicExport(specifier, targetOwner)) {
          edges.push({
            path: findingPath,
            rule: 'package-boundaries/private-package-subpath',
            message: `Import ${specifier} has no public export from ${targetOwner.name}.`
          });
        }
      }

      for (const finding of edges) {
        const identity = JSON.stringify(finding);
        findingsByIdentity.set(identity, finding);
      }
    }
  }

  findings.push(...findingsByIdentity.values());
  return sortFindings(findings);
}
