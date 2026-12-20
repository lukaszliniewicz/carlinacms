import { ESLint } from 'eslint';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dependencyConfig } from '../../quality/dependencies.mjs';
import { eslintConfig } from '../../quality/eslint.mjs';

const root = process.cwd();

interface RestrictedGlobalEntry {
  name: string;
}

interface DependencyCruiserViolation {
  rule: { name: string };
  from: string;
  to?: string;
  unresolvedTo?: string;
}

interface DependencyCruiserDependency {
  dependencyTypes: string[];
  preCompilationOnly?: boolean;
}

interface DependencyCruiserModule {
  source: string;
  dependencies: DependencyCruiserDependency[];
}

interface DependencyCruiserOutput {
  summary: { violations: DependencyCruiserViolation[] };
  modules: DependencyCruiserModule[];
}

function isRestrictedGlobalEntry(
  entry: unknown
): entry is RestrictedGlobalEntry {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'name' in entry &&
    typeof entry.name === 'string'
  );
}

function restrictedGlobals(config: ESLint.CalculatedConfig): string[] {
  const rule: unknown = config.rules?.['no-restricted-globals'];
  const entries: unknown[] = Array.isArray(rule) ? rule.slice(1) : [];
  return entries.filter(isRestrictedGlobalEntry).map((entry) => entry.name);
}

async function configForFile(
  eslint: ESLint,
  filePath: string
): Promise<ESLint.CalculatedConfig> {
  const config = await eslint.calculateConfigForFile(filePath);
  if (!config) throw new Error(`ESLint produced no config for ${filePath}`);
  return config;
}

describe('environment-specific quality rules', () => {
  it('rejects browser globals and globalThis properties in server paths', async () => {
    const eslint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: eslintConfig({ platform: true })
    });
    const [result] = await eslint.lintText(
      'window; globalThis.document; navigator; globalThis["sessionStorage"];',
      { filePath: 'apps/reference-site/src/server/quality-fixture.js' }
    );
    const rules = result.messages.map((message) => message.ruleId);

    expect(rules).toContain('no-restricted-globals');
    expect(rules).toContain('no-restricted-properties');

    for (const filePath of [
      'apps/reference-site/src/lib/entry.server.js',
      'apps/reference-site/src/lib/site/server/quality-fixture.js',
      'apps/reference-site/src/routes/+server.js',
      'apps/reference-site/src/routes/+page.server.js',
      'apps/reference-site/src/routes/+layout.server.js',
      'apps/reference-site/src/hooks.server.js'
    ]) {
      const config = await configForFile(eslint, filePath);
      expect(restrictedGlobals(config)).toContain('window');
    }
  });

  it('rejects Node globals in browser components and includes Svelte files', async () => {
    const eslint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: eslintConfig({ platform: true })
    });
    const [result] = await eslint.lintText(
      'process; Buffer; require; __dirname; __filename; globalThis.process; globalThis.Buffer;',
      {
        filePath: 'apps/reference-site/src/components/quality-fixture.js'
      }
    );
    const rules = result.messages.map((message) => message.ruleId);
    expect(rules).toContain('no-restricted-globals');
    expect(rules).toContain('no-restricted-properties');

    for (const filePath of [
      'apps/reference-site/src/quality-fixture.svelte',
      'apps/reference-site/src/lib/editor/quality-fixture.ts',
      'apps/reference-site/src/diagrams/quality-fixture.ts'
    ]) {
      const config = await configForFile(eslint, filePath);
      expect(restrictedGlobals(config)).toContain('Buffer');
    }
  });

  it('keeps scripts mixed and confirms type-only dependencies are identified', async () => {
    const eslint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: eslintConfig({ platform: true })
    });
    const scriptConfig = await configForFile(
      eslint,
      'scripts/quality-fixture.js'
    );
    expect(restrictedGlobals(scriptConfig)).not.toContain('window');
    expect(restrictedGlobals(scriptConfig)).not.toContain('process');
    expect(
      dependencyConfig({ platform: true }).options.tsPreCompilationDeps
    ).toBe('specify');
  });

  it('rejects browser runtime imports of server modules and Node builtins while allowing type-only edges', async () => {
    const fixtureRoot = path.join(
      root,
      '.temp/maintenance',
      `quality-environment-${randomUUID()}`
    );
    const sourceRoot = path.join(fixtureRoot, 'src');
    const componentRoot = path.join(sourceRoot, 'components');
    const editorRoot = path.join(sourceRoot, 'lib', 'editor');
    const routeRoot = path.join(sourceRoot, 'routes', 'api');
    const serverRoot = path.join(sourceRoot, 'server');
    const svelteFile = path.join(sourceRoot, 'quality-fixture.svelte');

    try {
      await Promise.all([
        mkdir(componentRoot, { recursive: true }),
        mkdir(editorRoot, { recursive: true }),
        mkdir(routeRoot, { recursive: true }),
        mkdir(serverRoot, { recursive: true })
      ]);
      await Promise.all([
        writeFile(
          path.join(serverRoot, 'private.server.js'),
          'export const privateValue = "server";\n'
        ),
        writeFile(
          path.join(serverRoot, 'private.server.ts'),
          'export type Secret = string;\n'
        ),
        writeFile(
          path.join(routeRoot, '+server.js'),
          'export const routeValue = "server";\n'
        ),
        writeFile(
          path.join(componentRoot, 'runtime.js'),
          'import { privateValue } from "../server/private.server.js";\nimport { routeValue } from "../routes/api/+server.js";\nimport { readFile } from "node:fs";\nvoid privateValue;\nvoid routeValue;\nvoid readFile;\n'
        ),
        writeFile(
          path.join(componentRoot, 'private-env.js'),
          'import privateEnv from "$env/static/private";\nvoid privateEnv;\n'
        ),
        writeFile(
          path.join(editorRoot, 'runtime.js'),
          'import { readFile } from "node:fs";\nvoid readFile;\n'
        ),
        writeFile(
          path.join(componentRoot, 'type-only.ts'),
          'import type { Secret } from "../server/private.server.js";\nexport type Public = Secret;\n'
        ),
        writeFile(
          svelteFile,
          '<script>\nimport { readFile } from "node:fs";\nvoid readFile;\n</script>\n'
        )
      ]);

      const packageJson = JSON.parse(
        await readFile(
          path.join(root, 'node_modules/dependency-cruiser/package.json'),
          'utf8'
        )
      );
      const binary =
        typeof packageJson.bin === 'string'
          ? packageJson.bin
          : packageJson.bin.depcruise;
      const result = spawnSync(
        process.execPath,
        [
          path.join(root, 'node_modules/dependency-cruiser', binary),
          '--config',
          '.dependency-cruiser.mjs',
          '--output-type',
          'json',
          path.relative(root, sourceRoot)
        ],
        { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
      );

      if (result.error) throw result.error;
      expect([0, 1]).toContain(result.status);
      if (!result.stdout.trim()) {
        throw new Error(
          result.stderr ||
            `dependency-cruiser returned no JSON (status ${result.status})`
        );
      }
      const output = JSON.parse(result.stdout) as DependencyCruiserOutput;
      const violations = output.summary.violations;
      expect(violations.map((violation) => violation.rule.name)).toContain(
        'browser-runtime-never-imports-server-code'
      );
      expect(violations.map((violation) => violation.rule.name)).toContain(
        'browser-runtime-never-imports-node-builtins'
      );

      const normalized = (value: string) => value.replaceAll('\\', '/');
      const routeSource = normalized(
        path.relative(root, path.join(componentRoot, 'runtime.js'))
      );
      expect(
        violations.some(
          (violation) =>
            normalized(violation.from).endsWith(routeSource) &&
            violation.rule.name ===
              'browser-runtime-never-imports-server-code' &&
            [violation.to, violation.unresolvedTo]
              .filter((value) => typeof value === 'string')
              .some((value) => normalized(value).endsWith('/+server.js'))
        )
      ).toBe(true);

      const privateEnvSource = normalized(
        path.relative(root, path.join(componentRoot, 'private-env.js'))
      );
      expect(
        violations.some(
          (violation) =>
            normalized(violation.from).endsWith(privateEnvSource) &&
            violation.rule.name === 'browser-runtime-never-imports-server-code'
        )
      ).toBe(true);

      const nestedEditorSource = normalized(
        path.relative(root, path.join(editorRoot, 'runtime.js'))
      );
      expect(
        violations.some(
          (violation) =>
            normalized(violation.from).endsWith(nestedEditorSource) &&
            violation.rule.name ===
              'browser-runtime-never-imports-node-builtins'
        )
      ).toBe(true);

      const typeOnlyPath = path
        .relative(root, path.join(componentRoot, 'type-only.ts'))
        .replaceAll(path.sep, '/');
      const typeOnlyModule = output.modules.find((module) =>
        normalized(module.source).endsWith(typeOnlyPath)
      );
      expect(typeOnlyModule).toBeDefined();
      if (!typeOnlyModule)
        throw new Error('Type-only fixture was not analyzed.');
      expect(
        typeOnlyModule.dependencies.some(
          (dependency) =>
            dependency.dependencyTypes.includes('type-only') &&
            dependency.preCompilationOnly === true
        )
      ).toBe(true);
      expect(
        violations.some(
          (violation) =>
            normalized(violation.from).endsWith(typeOnlyPath) &&
            violation.rule.name.startsWith('browser-runtime-')
        )
      ).toBe(false);
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  });
});
