import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fingerprintFinding, compareBaseline } from './baseline.mjs';
import { assertAnalyzerCoverage } from './analyzer-coverage.mjs';
import { checkLocalLinks } from './local-links.mjs';
import {
  parseTypes,
  parseEslint,
  parseKnip,
  parseDependencies,
  normalizeDiagnostic
} from './collectors.mjs';
import { discoverPackages } from './inventory.mjs';

const root = process.cwd();
const config = JSON.parse(await readFile('quality/project.json', 'utf8'));
const platform = config.kind === 'platform';
if (!['platform', 'site'].includes(config.kind))
  throw new Error('Unknown quality project kind');
const requested = process.argv.slice(2);
const report = requested.includes('--report');
const prune = requested.includes('--prune');
const known = [
  'types',
  'lint',
  'unused',
  'dependencies',
  'format',
  'workflows',
  'shell',
  'docs'
];
if (
  requested.some((value) => ![...known, '--report', '--prune'].includes(value))
)
  throw new Error('Unknown quality argument');
if (report && prune) throw new Error('Report and prune are mutually exclusive');
const selected = requested.filter((value) => known.includes(value));
const checks = selected.length ? selected : known;
const today = new Date().toISOString().slice(0, 10);
const sources = platform
  ? ['packages', 'apps/reference-site/src', 'tests', 'scripts', 'quality']
  : ['src', 'tests', 'scripts', 'quality'];
const exists = async (file) => {
  try {
    await readFile(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
};
const packageInfo = async (name) =>
  JSON.parse(await readFile(`node_modules/${name}/package.json`, 'utf8'));
const versions = async (names) =>
  (
    await Promise.all(
      names.map(async (name) => `${name}@${(await packageInfo(name)).version}`)
    )
  ).join(',');
function execute(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1' }
  });
  if (
    result.error ||
    result.signal ||
    result.status === null ||
    result.status > 2
  )
    throw new Error(
      `${command} failed: ${result.error || result.signal || result.stderr}`
    );
  return result;
}
async function nodeTool(name, args) {
  const info = await packageInfo(name);
  const bin =
    typeof info.bin === 'string' ? info.bin : Object.values(info.bin)[0];
  return execute(process.execPath, [`node_modules/${name}/${bin}`, ...args]);
}
const ignored = new Set([
  'node_modules',
  '.git',
  '.svelte-kit',
  'build',
  'dist',
  'artifacts',
  'graphify-out',
  '.temp',
  'coverage',
  'generated',
  'drizzle',
  'migrations',
  'baselines',
  '.quality-reports',
  '.platform-source',
  'var',
  'tmp',
  '.cache',
  'playwright-report',
  'test-results',
  'blob-report',
  '.opencode',
  '.codebase-memory',
  '.firecrawl'
]);
async function editableFiles(directory = '.') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.posix.join(directory, entry.name);
    if (
      entry.isDirectory() &&
      !ignored.has(entry.name) &&
      file !== 'packages/cms-cli/template' &&
      // Agent sessions' git worktrees: other checkouts, checked in their own.
      file !== '.claude/worktrees'
    )
      files.push(...(await editableFiles(file)));
    else if (entry.isFile()) files.push(file);
  }
  return files.sort();
}
let failed = false;
for (const check of checks) {
  try {
    if (report) {
      await mkdir('.quality-reports', { recursive: true });
      await rm(`.quality-reports/${check}.json`, { force: true });
    }
    let findings = [];
    let version;
    if (check === 'types') {
      version = await versions(['typescript']);
      const result = await nodeTool('typescript', [
        '--noEmit',
        '--pretty',
        'false',
        '--project',
        'tsconfig.quality.json'
      ]);
      if (result.stderr.trim()) throw new Error(result.stderr);
      findings = parseTypes(result.stdout);
      if (result.status !== 0 && !findings.length)
        throw new Error('Type checker failed without diagnostics');
    } else if (check === 'lint') {
      version = await versions([
        'eslint',
        '@eslint/js',
        'typescript-eslint',
        'eslint-plugin-svelte'
      ]);
      // Typed diagnostics can change when an imported file changes. A cache
      // keyed only by the linted file would miss that; key the whole input set.
      const inputs = createHash('sha256');
      for (const file of await editableFiles()) {
        if (
          !/\.(?:[cm]?js|ts|tsx|svelte|json)$/u.test(file) &&
          file !== 'pnpm-lock.yaml'
        )
          continue;
        inputs
          .update(file)
          .update('\0')
          .update(await readFile(file))
          .update('\0');
      }
      for (const file of [
        platform
          ? 'apps/reference-site/.svelte-kit/env.d.ts'
          : '.svelte-kit/env.d.ts'
      ]) {
        if (await exists(file)) inputs.update(await readFile(file));
      }
      const lintCache = `.temp/eslint-${inputs.digest('hex')}.cache`;
      const result = await nodeTool('eslint', [
        '--cache',
        '--cache-strategy',
        'content',
        '--cache-location',
        lintCache,
        ...sources,
        ...(platform ? ['apps/reference-site/*.{js,mjs,ts}'] : []),
        '*.{js,mjs,ts}',
        '--format',
        'json'
      ]);
      if (result.status === 2 || result.stderr.trim())
        throw new Error(result.stderr || 'ESLint configuration failure');
      if (report)
        await writeFile('.quality-reports/raw-lint.json', result.stdout);
      const output = JSON.parse(result.stdout);
      assertAnalyzerCoverage('ESLint', output, 'quality/run.mjs');
      findings = parseEslint(output, root);
      if (result.status !== 0 && !findings.length)
        throw new Error('ESLint failed without diagnostics');
    } else if (check === 'unused') {
      version = await versions(['knip']);
      const result = await nodeTool('knip', [
        '--reporter',
        'json',
        '--no-progress'
      ]);
      if (result.status === 2 || result.stderr.trim())
        throw new Error(result.stderr || 'Knip configuration failure');
      findings = parseKnip(JSON.parse(result.stdout));
      if (result.status !== 0 && !findings.length)
        throw new Error('Knip failed without diagnostics');
    } else if (check === 'dependencies') {
      version = await versions(['dependency-cruiser']);
      const result = await nodeTool('dependency-cruiser', [
        '--config',
        '.dependency-cruiser.mjs',
        '--output-type',
        'json',
        ...sources
      ]);
      if (result.status === 2 || result.stderr.trim())
        throw new Error(
          result.stderr || 'Dependency analysis configuration failure'
        );
      const output = JSON.parse(result.stdout);
      assertAnalyzerCoverage(
        'dependency-cruiser',
        output.modules,
        'quality/run.mjs'
      );
      findings = parseDependencies(
        output,
        platform ? await discoverPackages(root) : []
      );
      if (result.status !== 0 && !findings.length)
        throw new Error('Dependency analysis failed without diagnostics');
    } else if (check === 'workflows' || check === 'shell') {
      const binary = check === 'workflows' ? 'actionlint' : 'shellcheck';
      const expected = check === 'workflows' ? '1.7.12' : '0.11.0';
      const local = `.temp/quality-tools/${binary}`;
      const command = (await exists(local)) ? path.resolve(local) : binary;
      const identity = execute(command, [
        check === 'workflows' ? '-version' : '--version'
      ]);
      if (
        identity.status !== 0 ||
        !new RegExp(
          `(?:^|version: )${expected.replaceAll('.', '\\.')}\\b`,
          'mu'
        ).test(identity.stdout)
      )
        throw new Error(
          `Install ${binary} ${expected}: bash quality/install-tools.sh`
        );
      version = `${binary}@${expected}`;
      const files = await editableFiles();
      const selectedFiles = [];
      for (const file of files) {
        if (
          check === 'workflows'
            ? /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file)
            : file.endsWith('.sh') ||
              (/^(?:scripts|ops|deploy|quality)\//u.test(file) &&
                /^#!.*\b(?:ba|da|k|z)?sh\b/u.test(
                  (await readFile(file, 'utf8')).split('\n')[0]
                ))
        )
          selectedFiles.push(file);
      }
      if (selectedFiles.length) {
        const result = execute(
          command,
          check === 'workflows'
            ? ['-format', '{{json .}}', ...selectedFiles]
            : ['--format=json1', ...selectedFiles]
        );
        if (result.stderr.trim() || result.status > 1)
          throw new Error(result.stderr || `${binary} failed`);
        const diagnostics =
          check === 'workflows'
            ? result.stdout.trim()
              ? JSON.parse(result.stdout)
              : []
            : JSON.parse(result.stdout).comments;
        if (!Array.isArray(diagnostics))
          throw new Error('Invalid tool diagnostics');
        findings = diagnostics.map((item) => ({
          path: item.filepath ?? item.file,
          rule: item.kind ?? `SC${item.code}`,
          message: item.message,
          line: item.line,
          column: item.column
        }));
        if (result.status !== 0 && !findings.length)
          throw new Error(`${binary} failed without diagnostics`);
      }
    } else if (check === 'docs') {
      version = 'local-links@1';
      for (const file of await editableFiles()) {
        if (!file.endsWith('.md')) continue;
        findings.push(
          ...(await checkLocalLinks(file, await readFile(file, 'utf8'), root))
        );
      }
    } else {
      version = await versions(['prettier', 'prettier-plugin-svelte']);
      const prettier = await import('prettier');
      for (const file of await editableFiles()) {
        const info = await prettier.getFileInfo(file, {
          ignorePath: '.prettierignore'
        });
        if (info.ignored || !info.inferredParser) continue;
        // Git may check text out as CRLF or LF. Compare and fingerprint the
        // canonical LF representation so checkout policy is not source debt.
        const source = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
        if (
          !(await prettier.check(source, {
            ...(await prettier.resolveConfig(file)),
            filepath: file
          }))
        ) {
          findings.push({
            path: file,
            rule: 'format',
            message: 'File differs from Prettier output',
            context: createHash('sha256').update(source).digest('hex')
          });
        }
      }
    }
    findings = await Promise.all(
      findings.map(async (rawFinding) => {
        const finding = normalizeDiagnostic(rawFinding, root);
        const enriched = { ...finding, tool: check };
        let context = finding.context ?? '';
        if (
          check === 'unused' &&
          ['dependencies', 'devDependencies', 'optionalDependencies'].includes(
            finding.rule
          )
        ) {
          const manifest = JSON.parse(await readFile(finding.path, 'utf8'));
          const declaration = manifest[finding.rule]?.[finding.message];
          if (typeof declaration !== 'string')
            throw new Error('Unused dependency has no manifest declaration');
          context = `${finding.rule}:${finding.message}:${declaration}`;
        }
        if (!context && finding.line && (await exists(finding.path))) {
          const lines = (await readFile(finding.path, 'utf8')).split(/\r?\n/u);
          context = lines
            .slice(Math.max(0, finding.line - 2), finding.line + 1)
            .join('\n');
        }
        if (finding.path.startsWith('node_modules/')) {
          const parts = finding.path.slice('node_modules/'.length).split('/');
          const name = parts[0].startsWith('@')
            ? parts.slice(0, 2).join('/')
            : parts[0];
          context = `${await versions([name])}\n${context}`;
        }
        return {
          ...enriched,
          fingerprint: fingerprintFinding(enriched, context)
        };
      })
    );
    const baselinePath = `quality/baselines/${check}.json`;
    const baseline = (await exists(baselinePath))
      ? JSON.parse(await readFile(baselinePath, 'utf8'))
      : null;
    const result = compareBaseline(findings, baseline, {
      tool: check,
      version,
      today
    });
    if (report) {
      await mkdir('.quality-reports', { recursive: true });
      await writeFile(
        `.quality-reports/${check}.json`,
        JSON.stringify({ tool: check, version, findings, ...result }, null, 2) +
          '\n'
      );
    } else if (
      prune &&
      baseline &&
      !result.errors.length &&
      !result.newFindings.length
    ) {
      const counts = new Map();
      for (const finding of findings)
        counts.set(
          finding.fingerprint,
          (counts.get(finding.fingerprint) ?? 0) + 1
        );
      baseline.entries = baseline.entries
        .filter((entry) => counts.has(entry.fingerprint))
        .map((entry) => ({ ...entry, count: counts.get(entry.fingerprint) }));
      await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + '\n');
      result.staleEntries = [];
      result.ok = true;
    }
    console.log(
      `${check}: ${result.accepted.length} reviewed, ${result.newFindings.length} new, ${result.staleEntries.length} stale${result.errors.length ? `, ${result.errors.join('; ')}` : ''}`
    );
    for (const finding of result.newFindings.slice(0, 15))
      console.error(
        `  ${finding.path}${finding.line ? `:${finding.line}` : ''} ${finding.rule}: ${finding.message}`
      );
    if (!result.ok) failed = true;
  } catch (error) {
    console.error(`${check}: TOOL FAILURE: ${error.message}`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
