import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseDependencies,
  parseEslint,
  parseKnip,
  parseTypes,
  normalizeDiagnostic
} from '../../quality/collectors.mjs';

const fixtures: string[] = [];

async function createRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quality-collectors-'));
  fixtures.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    fixtures.splice(0).map((root) => rm(root, { recursive: true, force: true }))
  );
});

describe('quality diagnostic collectors', () => {
  it('normalizes checkout roots and pnpm peer folders without mutating findings or merging module formats', () => {
    const localRoot = '/home/user/work/carlinacms';
    const ciRoot = '/runner/builds/carlinacms';
    const diagnosticFor = (root: string, peerFolder: string) => ({
      path: 'packages\\cms-core\\src\\entry.ts',
      rule: 'TS7016',
      tool: 'typescript',
      message: `Unable to find ${root.replaceAll('/', '\\')}\\node_modules\\.pnpm\\svelte@5.56.5_${peerFolder}\\node_modules\\svelte\\src\\internal\\index.cjs`,
      line: 11,
      column: 8
    });
    const localDiagnostic = diagnosticFor(localRoot, 'peer-a');
    const ciDiagnostic = diagnosticFor(ciRoot, 'peer-b');
    const original = structuredClone(localDiagnostic);
    const normalizedLocal = normalizeDiagnostic(localDiagnostic, localRoot);
    const normalizedCi = normalizeDiagnostic(ciDiagnostic, ciRoot);

    expect(normalizedLocal).toEqual(normalizedCi);
    expect(normalizedLocal).not.toBe(localDiagnostic);
    expect(localDiagnostic).toEqual(original);
    expect(normalizedLocal.path).toBe('packages/cms-core/src/entry.ts');
    expect(normalizedLocal.message).toBe(
      'Unable to find node_modules/svelte/src/internal/index.cjs'
    );
    expect(normalizedLocal.line).toBe(11);
    expect(normalizedLocal.column).toBe(8);
    const absolutePnpmPathFor = (root: string, peerFolder: string) => ({
      ...localDiagnostic,
      path: `${root.replaceAll('/', '\\')}\\node_modules\\.pnpm\\@carlinacms+core@0.5.3_${peerFolder}\\node_modules\\@carlinacms\\core\\src\\types.d.ts`
    });
    const normalizedLocalPath = normalizeDiagnostic(
      absolutePnpmPathFor(localRoot, 'peer-a'),
      localRoot
    );
    const normalizedCiPath = normalizeDiagnostic(
      absolutePnpmPathFor(ciRoot, 'peer-b'),
      ciRoot
    );
    expect(normalizedLocalPath.path).toBe(
      'node_modules/@carlinacms/core/src/types.d.ts'
    );
    expect(normalizedLocalPath.path).toBe(normalizedCiPath.path);
    expect(
      normalizeDiagnostic(
        {
          path: 'src\\stripe.ts',
          rule: 'TS7016',
          message: `${localRoot}/node_modules/.pnpm/stripe-node@5/node_modules/stripe/esm/request.mjs`,
          line: 1
        },
        localRoot
      ).message
    ).not.toBe(
      normalizeDiagnostic(
        {
          path: 'src\\stripe.ts',
          rule: 'TS7016',
          message: `${localRoot}/node_modules/.pnpm/stripe-node@5/node_modules/stripe/cjs/request.cjs`,
          line: 1
        },
        localRoot
      ).message
    );
  });

  it('does not strip a neighboring checkout-root prefix from diagnostic messages', () => {
    const root = '/workspace/carlinacms';
    const result = normalizeDiagnostic(
      {
        path: '/workspace/carlinacms-next/src/entry.ts',
        rule: 'TS7016',
        message:
          'Found /workspace/carlinacms-next/node_modules/somewhere/index.d.ts',
        line: 2
      },
      root
    );

    expect(result.message).toBe(
      'Found /workspace/carlinacms-next/node_modules/somewhere/index.d.ts'
    );
    expect(result.path).toBe('/workspace/carlinacms-next/src/entry.ts');
  });

  it('parses tsc diagnostics and indented continuation lines, rejecting global output', () => {
    expect(
      parseTypes(
        [
          'src/model.ts(4,7): error TS2322: First line.',
          '  Continued detail.',
          '    Nested detail.',
          '',
          'scripts/tool.mjs(9,2): error TS7006: Second diagnostic.'
        ].join('\n')
      )
    ).toEqual([
      {
        path: 'src/model.ts',
        rule: 'TS2322',
        message: 'First line.\n  Continued detail.\n    Nested detail.',
        line: 4,
        column: 7
      },
      {
        path: 'scripts/tool.mjs',
        rule: 'TS7006',
        message: 'Second diagnostic.',
        line: 9,
        column: 2
      }
    ]);
    expect(() => parseTypes('error TS18003: No inputs were found.')).toThrow(
      'Unrecognized TypeScript output'
    );
    expect(() => parseTypes('not a TypeScript diagnostic')).toThrow(
      'Unrecognized TypeScript output'
    );
  });

  it('normalizes ESLint paths and includes warnings and errors while rejecting invalid results', async () => {
    const root = await createRoot();
    const filePath = path.join(root, 'packages', 'core', 'src', 'index.ts');
    expect(
      parseEslint(
        [
          {
            filePath,
            messages: [
              {
                ruleId: 'no-console',
                message: 'warning message',
                line: 3,
                column: 4,
                severity: 1
              },
              {
                ruleId: '@typescript-eslint/no-explicit-any',
                message: 'error message',
                line: 5,
                column: 2,
                severity: 2
              }
            ]
          }
        ],
        root
      )
    ).toEqual([
      {
        path: 'packages/core/src/index.ts',
        rule: '@typescript-eslint/no-explicit-any',
        message: 'error message',
        line: 5,
        column: 2
      },
      {
        path: 'packages/core/src/index.ts',
        rule: 'no-console',
        message: 'warning message',
        line: 3,
        column: 4
      }
    ]);

    expect(() =>
      parseEslint(
        [
          {
            filePath,
            fatalErrorCount: 1,
            messages: []
          }
        ],
        root
      )
    ).toThrow('fatal');
    expect(() =>
      parseEslint(
        [
          {
            filePath,
            messages: [{ ruleId: null, message: 'parser error', fatal: true }]
          }
        ],
        root
      )
    ).toThrow('fatal');
    expect(() =>
      parseEslint(
        [
          {
            filePath,
            messages: [
              { ruleId: null, message: 'missing rule', line: 1, column: 1 }
            ]
          }
        ],
        root
      )
    ).toThrow('ruleId');
    expect(() =>
      parseEslint(
        [
          {
            filePath: path.join(root, '..', 'outside.ts'),
            messages: []
          }
        ],
        root
      )
    ).toThrow('outside the workspace root');
  });

  it('flattens Knip categories and sorts duplicate names', () => {
    expect(
      parseKnip({
        issues: [
          {
            file: 'packages/cms-core/src/index.ts',
            files: [{ name: 'packages/cms-core/src/unused.ts' }],
            dependencies: [{ name: 'old-dependency', line: 6, col: 3 }],
            catalogReferences: [{ name: 'shared-range', line: 2, col: 5 }],
            duplicates: [
              [
                { name: 'zeta', line: 8, col: 9 },
                { name: 'alpha', line: 4, col: 2 }
              ],
              [{ name: 'omega' }, { name: 'beta' }]
            ]
          }
        ]
      })
    ).toEqual([
      {
        path: 'packages/cms-core/src/index.ts',
        rule: 'catalogReferences',
        message: 'shared-range',
        line: 2,
        column: 5
      },
      {
        path: 'packages/cms-core/src/index.ts',
        rule: 'dependencies',
        message: 'old-dependency',
        line: 6,
        column: 3
      },
      {
        path: 'packages/cms-core/src/index.ts',
        rule: 'duplicates',
        message: 'alpha = zeta',
        line: 4,
        column: 2
      },
      {
        path: 'packages/cms-core/src/index.ts',
        rule: 'duplicates',
        message: 'beta = omega'
      },
      {
        path: 'packages/cms-core/src/index.ts',
        rule: 'files',
        message: 'packages/cms-core/src/unused.ts'
      }
    ]);
    expect(() =>
      parseKnip({
        issues: [
          {
            file: 'packages/core/src/index.ts',
            futureCategory: [{ name: 'new' }]
          }
        ]
      })
    ).toThrow('Unknown non-empty Knip issue category');
    expect(() => parseKnip({ issues: {} })).toThrow('issues must be an array');
  });

  it('collects dependency graph findings and enforces cross-package declarations and exports', () => {
    const core = {
      root: 'packages/cms-core',
      name: '@carlinacms/core',
      role: 'engine',
      manifest: {
        exports: {
          '.': './src/index.ts',
          './public/*': './src/public/*.ts'
        }
      }
    };
    const booking = {
      root: 'packages/modules/booking',
      name: '@carlinacms/module-booking',
      role: 'module',
      manifest: {
        dependencies: { '@carlinacms/core': 'workspace:0.5.3' }
      }
    };
    const news = {
      root: 'packages/modules/news',
      name: '@carlinacms/module-news',
      role: 'module',
      manifest: {
        devDependencies: { '@carlinacms/core': 'workspace:0.5.3' }
      }
    };
    const findings = parseDependencies(
      {
        modules: [
          {
            source: 'packages/modules/booking/src/entry.ts',
            dependencies: [
              {
                module: '@carlinacms/core/public/widgets/button',
                resolved: 'packages/cms-core/src/public/widgets/button.ts',
                coreModule: false,
                couldNotResolve: false,
                dependencyTypes: ['type-only']
              },
              {
                module: '@carlinacms/core',
                resolved: 'packages/cms-core/src/index.ts',
                coreModule: false,
                couldNotResolve: false,
                dependencyTypes: ['npm']
              },
              {
                module: '../../cms-core/src/internal.ts',
                resolved: 'packages/cms-core/src/internal.ts',
                coreModule: false,
                couldNotResolve: false,
                dependencyTypes: ['local']
              },
              {
                module: './local.ts',
                resolved: 'packages/modules/booking/src/local.ts',
                coreModule: false,
                couldNotResolve: false,
                dependencyTypes: ['local']
              }
            ]
          },
          {
            source: 'packages/modules/news/src/consumer.ts',
            dependencies: [
              {
                module: '@carlinacms/core/private/hidden',
                resolved: null,
                coreModule: false,
                couldNotResolve: true,
                dependencyTypes: ['type-only']
              }
            ]
          },
          {
            source: 'packages/cms-core/src/index.ts',
            dependencies: [
              {
                module: 'node:path',
                resolved: null,
                coreModule: true,
                couldNotResolve: false,
                dependencyTypes: ['core']
              }
            ]
          }
        ],
        summary: {
          violations: [
            {
              from: 'packages/modules/booking/src/entry.ts',
              to: 'packages/modules/news/src/consumer.ts',
              rule: { name: 'no-circular' },
              cycle: [
                {
                  name: 'packages/modules/booking/src/entry.ts',
                  dependencyTypes: ['local']
                },
                {
                  name: 'packages/modules/news/src/consumer.ts',
                  dependencyTypes: ['type-only']
                }
              ]
            },
            {
              from: 'packages/modules/booking/src/entry.ts',
              to: 'packages/cms-core/src/internal.ts',
              rule: { name: 'no-private-core' }
            }
          ]
        }
      },
      [core, booking, news]
    );

    expect(findings).toEqual([
      {
        path: 'packages/modules/booking/src/entry.ts',
        rule: 'no-circular',
        message:
          '{"to":"packages/modules/news/src/consumer.ts","cycle":["packages/modules/booking/src/entry.ts","packages/modules/news/src/consumer.ts"]}'
      },
      {
        path: 'packages/modules/booking/src/entry.ts',
        rule: 'no-private-core',
        message: '{"to":"packages/cms-core/src/internal.ts","cycle":[]}'
      },
      {
        path: 'packages/modules/booking/src/entry.ts',
        rule: 'package-boundaries/no-relative-cross-package-import',
        message:
          'Relative import ../../cms-core/src/internal.ts resolves into @carlinacms/core.'
      },
      {
        path: 'packages/modules/news/src/consumer.ts',
        rule: 'package-boundaries/private-package-subpath',
        message:
          'Import @carlinacms/core/private/hidden has no public export from @carlinacms/core.'
      },
      {
        path: 'packages/modules/news/src/consumer.ts',
        rule: 'package-boundaries/undeclared-package-dependency',
        message:
          'Missing runtime dependency declaration for @carlinacms/core (type-only).'
      }
    ]);
  });

  it('requires a public package root and honors a blocked specific wildcard', () => {
    const consumer = {
      root: 'packages/modules/consumer',
      name: '@carlinacms/module-consumer',
      role: 'module',
      manifest: {
        dependencies: { '@carlinacms/core': 'workspace:0.5.3' }
      }
    };
    const graphFor = (specifier: string) => ({
      modules: [
        {
          source: 'packages/modules/consumer/src/index.ts',
          dependencies: [
            {
              module: specifier,
              resolved: 'packages/cms-core/src/index.ts',
              coreModule: false,
              couldNotResolve: false,
              dependencyTypes: ['local']
            }
          ]
        }
      ],
      summary: { violations: [] }
    });
    const coreWithExports = (exports: Record<string, unknown>) => ({
      root: 'packages/cms-core',
      name: '@carlinacms/core',
      role: 'engine',
      manifest: { exports }
    });

    expect(
      parseDependencies(graphFor('@carlinacms/core'), [
        consumer,
        { ...coreWithExports({ './public/*': './src/public/*.ts' }) }
      ]).map(({ rule }) => rule)
    ).toContain('package-boundaries/private-package-subpath');
    expect(
      parseDependencies(graphFor('@carlinacms/core'), [
        consumer,
        coreWithExports({ '.': null })
      ]).map(({ rule }) => rule)
    ).toContain('package-boundaries/private-package-subpath');
    expect(
      parseDependencies(graphFor('@carlinacms/core/public/button'), [
        consumer,
        coreWithExports({
          './*': './src/*.ts',
          './public/*': null
        })
      ]).map(({ rule }) => rule)
    ).toContain('package-boundaries/private-package-subpath');
    expect(() =>
      parseDependencies({
        modules: [],
        summary: {
          violations: [
            {
              from: 'packages/modules/consumer/src/index.ts',
              to: 'packages/cms-core/src/index.ts',
              rule: { name: 'bad-cycle' },
              cycle: 'not-a-cycle-array'
            }
          ]
        }
      })
    ).toThrow('cycle must be an array');
  });
});
