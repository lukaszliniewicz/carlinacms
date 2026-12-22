import { execFile } from 'node:child_process';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  importMoves,
  importMovesForTarget,
  planImportRewrites,
  resolveExportTarget,
  unreleasedImportMoves,
  planSourceImportRewrites
} from '../../packages/cms-cli/src/import-rewrites.mjs';
import {
  dataSubjectRetentionNames,
  domainContractNames
} from '../../packages/cms-cli/src/moved-import-names.mjs';
import * as domainContracts from '@carlinacms/domain-contracts';

const execute = promisify(execFile);
const oldDomain = '@carlinacms/core/private-domain-capabilities';
const oldCalendar = '@carlinacms/core/calendar-channel-capabilities';
const retention = '@carlinacms/core/data-subject-retention';
const contracts = '@carlinacms/domain-contracts';

function rewrite(source: string) {
  return planImportRewrites(source);
}

/** Exported names of a TypeScript entry file, types included. */
function exportedNames(file: string): Set<string> {
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true
  });
  const source = program.getSourceFile(file);
  if (!source) throw new Error(`${file} was not loaded.`);
  const symbol = program.getTypeChecker().getSymbolAtLocation(source);
  if (!symbol) throw new Error(`${file} has no module symbol.`);
  return new Set(
    program
      .getTypeChecker()
      .getExportsOfModule(symbol)
      .map((entry) => entry.name)
  );
}

describe('carlinacms upgrade import rewrites', () => {
  it('moves a domain-only import by changing just its specifier', () => {
    const source = [
      'import {',
      '  partyDirectoryCapability,',
      '  type PartyDirectoryContract',
      `} from '${oldDomain}';`,
      ''
    ].join('\n');
    const plan = rewrite(source);
    expect(plan.payload).toBe(source.replace(oldDomain, contracts));
    expect(plan.rewrites).toEqual([
      { line: 1, from: oldDomain, to: [contracts] }
    ]);
    expect(plan.manual).toEqual([]);
  });

  it('splits a mixed import, keeping type modifiers, aliases and quotes', () => {
    const source = [
      'function first() {}',
      'import {',
      '  partyDirectoryCapability as directory,',
      '  dataSubjectRetentionCapability,',
      '  type DataSubjectRetentionCoordinatorV2,',
      '  type PaymentCollectionContract',
      `} from "${oldDomain}"`,
      ''
    ].join('\n');
    expect(rewrite(source).payload).toBe(
      [
        'function first() {}',
        'import {',
        '  partyDirectoryCapability as directory,',
        '  type PaymentCollectionContract',
        `} from "${contracts}"`,
        'import {',
        '  dataSubjectRetentionCapability,',
        '  type DataSubjectRetentionCoordinatorV2',
        `} from "${retention}"`,
        ''
      ].join('\n')
    );
  });

  it('keeps a type-only import type-only on every side and wraps long lines', () => {
    const plan = rewrite(
      `  export type { DataSubjectRetentionCoordinatorV2, PaymentSettlementConsumerContract, PartySnapshot } from '${oldDomain}';\n`
    );
    expect(plan.payload).toBe(
      [
        `  export type { DataSubjectRetentionCoordinatorV2 } from '${retention}';`,
        '  export type {',
        '    PaymentSettlementConsumerContract,',
        '    PartySnapshot',
        `  } from '${contracts}';`,
        ''
      ].join('\n')
    );
  });

  it('takes only moved names out of the core root and keeps the rest', () => {
    const plan = rewrite(
      `import { defineCapability, partyDirectoryCapability, dataSubjectRetentionCapability } from '@carlinacms/core';\n`
    );
    expect(plan.payload).toBe(
      [
        'import {',
        '  defineCapability,',
        '  dataSubjectRetentionCapability',
        `} from '@carlinacms/core';`,
        `import { partyDirectoryCapability } from '${contracts}';`,
        ''
      ].join('\n')
    );
    expect(
      rewrite(`import { defineCapability } from '@carlinacms/core';\n`).changed
    ).toBe(false);
  });

  it('moves the calendar subpath', () => {
    expect(
      rewrite(
        `import { availabilityPublicationSourceCapability } from '${oldCalendar}';\n`
      ).payload
    ).toBe(
      `import { availabilityPublicationSourceCapability } from '${contracts}/calendar-channel-capabilities';\n`
    );
  });

  it('expands a star re-export to every new home', () => {
    expect(rewrite(`export * from '${oldDomain}';\n`).payload).toBe(
      `export * from '${retention}';\nexport * from '${contracts}';\n`
    );
    const root = rewrite(`export * from '@carlinacms/core';\n`);
    expect(root.changed).toBe(false);
    expect(root.manual).toHaveLength(1);
  });

  it('reports what it cannot rewrite safely', () => {
    const plan = rewrite(
      [
        `import * as domain from '${oldDomain}';`,
        'domain.partyDirectoryCapability;',
        'domain.dataSubjectRetentionCapability;',
        `vi.mock('${oldDomain}');`,
        `const lazy = await import("${oldDomain}"); load(lazy);`,
        `import broken from '${oldDomain}';`,
        'import {',
        '  // the directory',
        '  partyDirectoryCapability,',
        '  dataSubjectRetentionCapability',
        `} from '${oldDomain}';`,
        ''
      ].join('\n')
    );
    expect(plan.payload.split('\n')[0]).toBe(
      `import * as domain from '${contracts}';`
    );
    expect(plan.manual.map((item) => item.line)).toEqual([1, 4, 5, 6, 7]);
    expect(plan.manual[0].reason).toContain(
      `domain.dataSubjectRetentionCapability moved; import it from ${retention}`
    );
  });

  it('follows destructured and bound dynamic imports', () => {
    const plan = rewrite(
      [
        `const { partyDirectoryCapability } = await import('${oldDomain}');`,
        `const { dataSubjectRetentionCapability, partyDirectoryCapability: party } = await import('${oldDomain}');`,
        "const { freezePaymentSettlementEvidence } = await import('@carlinacms/core');",
        "const { defineCapability, freezePaymentSettlementEvidence: freeze } = await import('@carlinacms/core');",
        "const core = await import('@carlinacms/core');",
        'core.freezePaymentSettlementEvidence;',
        "const { defineCapability: define } = await import('@carlinacms/core');",
        "import('@carlinacms/core').then(load);",
        ''
      ].join('\n')
    );
    const lines = plan.payload.split('\n');
    expect(lines[0]).toBe(
      `const { partyDirectoryCapability } = await import('${contracts}');`
    );
    expect(lines[2]).toContain(`await import('${contracts}')`);
    expect(lines[4]).toBe(`const core = await import('${contracts}');`);
    expect(lines[6]).toContain("await import('@carlinacms/core')");
    expect(plan.manual.map((item) => item.line)).toEqual([2, 4, 8]);
    expect(plan.manual[1].reason).toContain(
      `freezePaymentSettlementEvidence from import('@carlinacms/core') moved to ${contracts}`
    );
  });

  it('strips comments from the names of a destructured dynamic import', () => {
    const plan = rewrite(
      [
        `const { /* mutation helper */ idempotentJson } = await import('@carlinacms/agent/auth');`,
        'const {',
        '  // the mutation helper',
        '  idempotentJson: helper',
        `} = await import('@carlinacms/agent/auth');`,
        ''
      ].join('\n')
    );
    expect(plan.manual).toEqual([]);
    expect(plan.payload.split('\n')).toEqual([
      `const { /* mutation helper */ idempotentJson } = await import('@carlinacms/agent/rest-handler');`,
      'const {',
      '  // the mutation helper',
      '  idempotentJson: helper',
      `} = await import('@carlinacms/agent/rest-handler');`,
      ''
    ]);
    expect(rewrite(plan.payload).changed).toBe(false);
  });

  it('reports a destructuring it cannot read instead of the catch-all', () => {
    const source = [
      `const { [key]: idempotentJson } = await import('@carlinacms/agent/auth');`,
      ''
    ].join('\n');
    const plan = rewrite(source);
    expect(plan.payload).toBe(source);
    expect(plan.rewrites).toEqual([]);
    expect(plan.manual).toHaveLength(1);
    expect(plan.manual[0].line).toBe(1);
    expect(plan.manual[0].reason).toContain(
      "the names destructured from import('@carlinacms/agent/auth') could not be read"
    );
  });

  it('moves type queries by their member and keeps type-only star exports', () => {
    const plan = rewrite(
      [
        `type A = import('${oldDomain}').PaymentCollectionContractV2;`,
        `type B = import('${oldDomain}').DataSubjectRetentionCoordinatorV2;`,
        `type C = typeof import('${oldCalendar}');`,
        `type D = import('@carlinacms/core').PartySnapshot;`,
        `export type * from '${oldDomain}';`,
        ''
      ].join('\n')
    );
    expect(plan.payload).toBe(
      [
        `type A = import('${contracts}').PaymentCollectionContractV2;`,
        `type B = import('${retention}').DataSubjectRetentionCoordinatorV2;`,
        `type C = typeof import('${contracts}/calendar-channel-capabilities');`,
        `type D = import('${contracts}').PartySnapshot;`,
        `export type * from '${retention}';`,
        `export type * from '${contracts}';`,
        ''
      ].join('\n')
    );
    expect(plan.manual).toEqual([]);
  });

  it('keeps CRLF line endings and reports lines of the original source', () => {
    const source = [
      `import { partyDirectoryCapability, dataSubjectRetentionCapability, privateDomainBounds, isValidDataSubjectRetentionRequestId } from '${oldDomain}';`,
      'const later = 1;',
      `vi.mock('${oldDomain}'); import broken from '${oldDomain}';`,
      `import pdc from '${oldDomain}'; import * as n from '${oldDomain}';`,
      'n.dataSubjectRetentionCapability;',
      ''
    ].join('\r\n');
    const plan = rewrite(source);
    expect(plan.payload.replaceAll('\r\n', '')).not.toContain('\n');
    expect(plan.payload.split('\r\n').slice(0, 4)).toEqual([
      'import {',
      '  partyDirectoryCapability,',
      '  privateDomainBounds',
      `} from '${contracts}';`
    ]);
    expect(plan.manual.map((item) => item.line)).toEqual([3, 3, 4, 4]);
    expect(plan.manual[0].reason).toContain('no default export');
    expect(plan.manual[1].reason).toContain('has moved');
    expect(plan.manual[2].reason).toContain('no default export');
    expect(plan.manual[3].reason).toContain('n.dataSubjectRetentionCapability');
  });

  it('reports namespaces used as a whole and runtime import() chains', () => {
    const plan = rewrite(
      [
        `import * as domain from '${oldDomain}';`,
        'const { dataSubjectRetentionCapability } = domain;',
        `import * as core from '@carlinacms/core';`,
        'register(core);',
        `import('${oldDomain}').then((module) => module);`,
        `import('@carlinacms/core/calendar-channel-capabilities').then(load);`,
        ''
      ].join('\n')
    );
    expect(plan.manual.map((item) => item.line)).toEqual([1, 3, 5]);
    expect(plan.manual[0].reason).toContain('used as a whole');
    expect(plan.payload).toContain(
      `import('${contracts}/calendar-channel-capabilities').then(load);`
    );
    expect(plan.payload).toContain(`import('${oldDomain}').then`);
  });

  it('refuses to version a train that removes an entry point before its move', () => {
    const since = importMoves[0].since;
    const gone = new Set([
      oldDomain,
      oldCalendar,
      '@carlinacms/sveltekit/server/api/mcp-server'
    ]);
    const resolves = (specifier: string) => !gone.has(specifier);
    expect(
      unreleasedImportMoves('0.10.0', resolves).map((move) => move.from)
    ).toEqual([
      oldDomain,
      oldDomain,
      oldCalendar,
      '@carlinacms/sveltekit/server/api/mcp-server'
    ]);
    expect(unreleasedImportMoves(since, resolves)).toEqual([]);
    expect(unreleasedImportMoves('0.10.0', () => true)).toEqual([]);
  });

  it('resolves a subpath through exact and wildcard exports', () => {
    const exportsField = {
      '.': './src/index.ts',
      './server/api/*': './src/server/api/*.ts',
      './server': './src/server/index.ts'
    };
    expect(resolveExportTarget(exportsField, '')).toBe('./src/index.ts');
    expect(resolveExportTarget(exportsField, 'server')).toBe(
      './src/server/index.ts'
    );
    expect(resolveExportTarget(exportsField, 'server/api/auth')).toBe(
      './src/server/api/auth.ts'
    );
    expect(resolveExportTarget(exportsField, 'other')).toBeNull();
  });

  it('picks the most specific export pattern, as Node does', () => {
    const exportsField = {
      './*': './src/*.ts',
      './server/*': './src/server/*.ts',
      './server/api/*': './src/server/api/*.ts',
      './server/api/auth*': './src/special/auth*.ts'
    };
    expect(resolveExportTarget(exportsField, 'server/api/auth')).toBe(
      './src/special/auth.ts'
    );
    expect(resolveExportTarget(exportsField, 'server/api/media')).toBe(
      './src/server/api/media.ts'
    );
    expect(resolveExportTarget(exportsField, 'server/health')).toBe(
      './src/server/health.ts'
    );
    expect(resolveExportTarget(exportsField, 'readme')).toBe('./src/readme.ts');
  });

  it('treats a null export target as blocked instead of falling through', () => {
    const exportsField = {
      '.': './src/index.ts',
      './private': null,
      './private/*': null,
      './*': './src/*.ts'
    };
    expect(resolveExportTarget(exportsField, '')).toBe('./src/index.ts');
    expect(resolveExportTarget(exportsField, 'private')).toBeNull();
    expect(resolveExportTarget(exportsField, 'private/keys')).toBeNull();
    expect(resolveExportTarget(exportsField, 'public')).toBe('./src/public.ts');
  });

  it('resolves conditional export targets through import and default', () => {
    const exportsField = {
      '.': {
        types: './src/index.d.ts',
        svelte: './src/index.svelte.ts',
        default: './src/index.ts'
      },
      './feature': {
        import: './src/feature.mts',
        default: './src/feature.cjs'
      },
      './nested': {
        import: { default: './src/nested.mjs' },
        default: './src/nested.cjs'
      },
      './blocked': { import: null, default: './src/blocked.cjs' },
      './pattern/*': {
        import: './esm/*.mjs',
        default: './cjs/*.cjs'
      }
    };
    expect(resolveExportTarget(exportsField, '')).toBe('./src/index.ts');
    expect(resolveExportTarget(exportsField, 'feature')).toBe(
      './src/feature.mts'
    );
    expect(resolveExportTarget(exportsField, 'nested')).toBe(
      './src/nested.mjs'
    );
    expect(resolveExportTarget(exportsField, 'blocked')).toBeNull();
    expect(resolveExportTarget(exportsField, 'pattern/tool')).toBe(
      './esm/tool.mjs'
    );
  });

  it('applies a move only to targets at or after its first release', () => {
    for (const since of new Set(importMoves.map((move) => move.since))) {
      const applied = importMovesForTarget(since);
      expect(applied.map((move) => move.since)).toContain(since);
      expect(importMovesForTarget(`${since}-next.1`)).toEqual(applied);
    }
    expect(importMovesForTarget('1.0.0')).toEqual(importMoves);
    expect(importMovesForTarget('0.9.0')).toEqual([]);
    expect(importMovesForTarget('0.10.0')).toEqual([]);
  });

  it('rewrites a side-effect import and is idempotent', () => {
    const source = `import '${oldDomain}';\nimport { privateDomainBounds, isValidDataSubjectRetentionRequestId } from '${oldDomain}';\n`;
    const once = rewrite(source);
    expect(once.payload).toBe(
      `import '${contracts}';\nimport { privateDomainBounds } from '${contracts}';\nimport { isValidDataSubjectRetentionRequestId } from '${retention}';\n`
    );
    expect(rewrite(once.payload).changed).toBe(false);
  });

  it('records moved names that their new homes still export', () => {
    const retentionExports = exportedNames(
      path.resolve('packages/cms-core/src/data-subject-retention.ts')
    );
    const contractExports = exportedNames(
      path.resolve('packages/domain-contracts/src/index.ts')
    );
    expect(dataSubjectRetentionNames.length).toBeGreaterThan(0);
    for (const name of dataSubjectRetentionNames) {
      expect(retentionExports, name).toContain(name);
    }
    for (const name of domainContractNames) {
      expect(contractExports, name).toContain(name);
      expect(dataSubjectRetentionNames).not.toContain(name);
    }
    // Runtime values resolve through the package a rewritten import names.
    const runtime = new Set(Object.keys(domainContracts));
    expect(runtime).toContain('partyDirectoryCapability');
    for (const name of runtime) expect(domainContractNames).toContain(name);
    expect(importMoves.map((move) => move.from)).toContain(oldDomain);
  });

  it('moves cmsPath out of the SvelteKit 2 compatibility module', () => {
    const compat = '@carlinacms/sveltekit/kit-compat';
    expect(rewrite(`import { cmsPath } from '${compat}';\n`).payload).toBe(
      "import { cmsPath } from '@carlinacms/sveltekit/paths';\n"
    );
    // The engine no longer has the types; SvelteKit exports them.
    const types = `import type { Handle } from '${compat}';\n`;
    expect(rewrite(types).payload).toBe(types);
  });

  it('moves the agent transport out of the engine and drops the forwarding paths', () => {
    const engine = '@carlinacms/sveltekit/server';
    const source = [
      `import { createCmsMcpServer } from '${engine}/api/mcp-server';`,
      `import { createApiRouter, type ApiRoute } from '${engine}/api/router';`,
      `import { registerModuleMcpOperations } from '${engine}/api/mcp/module-operations';`,
      `import { idempotentJson, hashApiToken, API_SCOPES } from '${engine}/api/auth';`,
      `import { toolEnvelopeSchema, idSchema } from '${engine}/api/contracts';`,
      `import { createCollectionApiRoutes, collectionRecordPath } from '${engine}/collections';`,
      `import { createServerOperationRegistry, createOpenApiDocument } from '${engine}/operations';`,
      `import { protectedResourceDiscoveryResponse } from '${engine}/discovery';`,
      `import { API_SCOPES as scopes } from '@carlinacms/agent/scopes';`,
      `import { authenticateApiRequest } from '@carlinacms/agent/auth';`,
      `import {`,
      `  createOpenApiDocument as openApi,`,
      `  operationContextFromEditor`,
      `} from '@carlinacms/agent/operations';`,
      `import type { ServerOperationRegistry } from '@carlinacms/agent/operations/registry';`,
      ''
    ].join('\n');
    const plan = rewrite(source);
    expect(plan.manual).toEqual([]);
    expect(plan.payload).toContain(
      `import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';`
    );
    expect(plan.payload).toContain(
      `import { createApiRouter, type ApiRoute } from '@carlinacms/agent/router';`
    );
    expect(plan.payload).toContain(
      `from '@carlinacms/agent/mcp/module-operations';`
    );
    expect(plan.payload).toContain(
      `import { idempotentJson } from '@carlinacms/agent/rest-handler';`
    );
    expect(plan.payload).toContain(
      `import { hashApiToken } from '${engine}/api/auth';`
    );
    expect(plan.payload).toContain(
      `import { API_SCOPES } from '${engine}/api/scopes';`
    );
    expect(plan.payload).toContain(
      `import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';`
    );
    expect(plan.payload).toContain(
      `import { idSchema } from '${engine}/api/contracts';`
    );
    expect(plan.payload).toContain(
      `import { createCollectionApiRoutes } from '@carlinacms/agent/collections/rest';`
    );
    expect(plan.payload).toContain(
      `import { collectionRecordPath } from '${engine}/collections';`
    );
    expect(plan.payload).toContain(
      `import { createServerOperationRegistry } from '${engine}/operations';`
    );
    expect(plan.payload).toContain(
      `import { createOpenApiDocument } from '@carlinacms/agent/operations';`
    );
    expect(plan.payload).toContain(
      `import { protectedResourceDiscoveryResponse } from '@carlinacms/agent/discovery';`
    );
    expect(plan.payload).toContain(
      `import { API_SCOPES as scopes } from '${engine}/api/scopes';`
    );
    expect(plan.payload).toContain(
      `import { authenticateApiRequest } from '${engine}/api/auth';`
    );
    expect(plan.payload).toContain(
      `import { createOpenApiDocument as openApi } from '@carlinacms/agent/operations';`
    );
    expect(plan.payload).toContain(
      `import { operationContextFromEditor } from '${engine}/operations';`
    );
    expect(plan.payload).toContain(
      `import type { ServerOperationRegistry } from '${engine}/operations/registry';`
    );
    expect(rewrite(plan.payload).changed).toBe(false);
  });

  it('moves the engine config helpers by name before the catch-all', () => {
    const engine = '@carlinacms/sveltekit/server';
    const plan = rewrite(
      [
        `import { configuredOrigin, mcpResource } from '${engine}/api/mcp-config';`,
        `import { mcpValidAudiences } from '${engine}/api/mcp-config';`,
        `import { verifyMcpAccessToken } from '${engine}/api/oauth-resource';`,
        ''
      ].join('\n')
    );
    expect(plan.manual).toEqual([]);
    expect(plan.payload).toContain(
      `import { configuredOrigin } from '@carlinacms/sveltekit/server/oauth-resource-config';`
    );
    expect(plan.payload).toContain(
      `import { mcpResource } from '@carlinacms/agent/mcp-config';`
    );
    expect(plan.payload).toContain(
      `import { agentResourceAudiences as mcpValidAudiences } from '@carlinacms/sveltekit/server/oauth-resource-config';`
    );
    expect(plan.payload).toContain(
      `import { verifyAgentAccessToken as verifyMcpAccessToken } from '${engine}/api/oauth-resource';`
    );
    expect(rewrite(plan.payload).changed).toBe(false);
  });

  it('moves the editable-surface handlers out of the agent operations facade', () => {
    const names = [
      'handleListEditableSurfacesRest',
      'handleReadEditableSurfaceRest',
      'handleEditableSurfaceTranslationStatusRest',
      'handleValidateEditableSurfaceRest',
      'handleUpdateEditableSurfaceRest'
    ];
    const plan = rewrite(
      `import { ${names.join(', ')}, createSourcePage } from '@carlinacms/agent/api-operations';\n`
    );
    expect(plan.manual).toEqual([]);
    expect(plan.payload).toContain(
      `from '@carlinacms/agent/editable-surface-rest';`
    );
    for (const name of names) expect(plan.payload).toContain(name);
    expect(plan.payload).toContain(
      `import { createSourcePage } from '@carlinacms/sveltekit/server/api/operations';`
    );
    expect(rewrite(plan.payload).changed).toBe(false);
  });

  it('splits the agent root into the modules that declare its names', () => {
    const plan = rewrite(
      `import { idSchema, createServerOperationRegistry, toolEnvelopeSchema, configuredOrigin, getAgentCapabilities, mcpValidAudiences } from '@carlinacms/agent';\n`
    );
    expect(plan.manual).toEqual([]);
    expect(plan.payload).toBe(
      [
        `import { idSchema } from '@carlinacms/sveltekit/server/api/contracts';`,
        `import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';`,
        `import { toolEnvelopeSchema } from '@carlinacms/agent/mcp/tool-result';`,
        'import {',
        '  configuredOrigin,',
        '  agentResourceAudiences as mcpValidAudiences',
        `} from '@carlinacms/sveltekit/server/oauth-resource-config';`,
        `import { getAgentCapabilities } from '@carlinacms/agent';`,
        ''
      ].join('\n')
    );
    expect(rewrite(plan.payload).changed).toBe(false);
  });

  it('keeps the old binding of a renamed helper and reports what it cannot alias', () => {
    const aliased = rewrite(
      [
        `import { mcpValidAudiences } from '@carlinacms/agent/mcp-config';`,
        `import { verifyMcpAccessToken } from '@carlinacms/agent/oauth-resource';`,
        ''
      ].join('\n')
    );
    expect(aliased.manual).toEqual([]);
    expect(aliased.payload).toBe(
      [
        `import { agentResourceAudiences as mcpValidAudiences } from '@carlinacms/sveltekit/server/oauth-resource-config';`,
        `import { verifyAgentAccessToken as verifyMcpAccessToken } from '@carlinacms/sveltekit/server/api/oauth-resource';`,
        ''
      ].join('\n')
    );
    expect(rewrite(aliased.payload).changed).toBe(false);

    const reported = rewrite(
      [
        `import * as config from '@carlinacms/agent/mcp-config';`,
        'config.mcpValidAudiences;',
        `export * from '@carlinacms/agent/mcp-config';`,
        `const { mcpValidAudiences } = await import('@carlinacms/agent/mcp-config');`,
        ''
      ].join('\n')
    );
    expect(reported.manual.map((item) => item.line)).toEqual([1, 3, 4]);
    for (const item of reported.manual) {
      expect(item.reason).toContain(
        'mcpValidAudiences is now agentResourceAudiences'
      );
    }
  });

  it('reports a renamed helper reached through a namespace', () => {
    const plan = rewrite(
      [
        `import * as agentOauth from '@carlinacms/agent/oauth-resource';`,
        'agentOauth.verifyMcpAccessToken(token);',
        `import * as engineOauth from '@carlinacms/sveltekit/server/api/oauth-resource';`,
        'engineOauth.verifyMcpAccessToken(token);',
        ''
      ].join('\n')
    );
    expect(plan.manual.map((item) => item.line)).toEqual([1, 3]);
    for (const item of plan.manual) {
      expect(item.reason).toContain(
        'verifyMcpAccessToken is now verifyAgentAccessToken'
      );
    }
    expect(plan.payload).toContain(
      `import * as agentOauth from '@carlinacms/sveltekit/server/api/oauth-resource';`
    );
  });

  it('keeps spreading a star export while reporting a renamed name', () => {
    const config = rewrite(
      `export * from '@carlinacms/sveltekit/server/api/mcp-config';\n`
    );
    expect(config.payload).toBe(
      `export * from '@carlinacms/sveltekit/server/oauth-resource-config';\nexport * from '@carlinacms/agent/mcp-config';\n`
    );
    expect(config.manual).toHaveLength(1);
    expect(config.manual[0].reason).toContain(
      'mcpValidAudiences is now agentResourceAudiences'
    );

    const root = rewrite(`export * from '@carlinacms/agent';\n`);
    expect(root.payload).toBe(`export * from '@carlinacms/agent';\n`);
    expect(root.manual).toHaveLength(1);
    const reason = root.manual[0].reason;
    for (const home of [
      '@carlinacms/sveltekit/server/api/contracts',
      '@carlinacms/sveltekit/server/operations',
      '@carlinacms/agent/mcp/tool-result',
      '@carlinacms/sveltekit/server/oauth-resource-config'
    ]) {
      expect(reason).toContain(home);
    }
    expect(reason).toContain('mcpValidAudiences is now agentResourceAudiences');
  });

  it('reports require, spaced import and vi.mock references but not other string literals', () => {
    const plan = rewrite(
      [
        `const manifest = { '@carlinacms/agent/auth': '0.11.0' };`,
        `const owner = '@carlinacms/module-booking';`,
        `const fixture = { owner: '@carlinacms/sveltekit/server/api/auth' };`,
        `const loaded = require('@carlinacms/agent/auth');`,
        `vi.mock('@carlinacms/agent/auth');`,
        `vi.unmock('@carlinacms/agent/auth');`,
        `const auth = await import ('@carlinacms/agent/auth');`,
        `const lazy = import(/* webpackIgnore: true */ '@carlinacms/agent/auth');`,
        `const where = require.resolve('@carlinacms/agent/auth');`,
        ''
      ].join('\n')
    );
    expect(plan.manual.map((item) => item.line)).toEqual([4, 5, 6, 7, 8, 9]);
    for (const item of plan.manual) {
      expect(item.reason).toContain('@carlinacms/agent/auth has moved');
    }
    expect(plan.payload).toContain(
      `const manifest = { '@carlinacms/agent/auth': '0.11.0' };`
    );
    expect(plan.payload).toContain(
      `const fixture = { owner: '@carlinacms/sveltekit/server/api/auth' };`
    );
  });

  it('reports a reference to any moved specifier, including named-only moves', () => {
    const plan = rewrite(
      [
        `vi.mock('@carlinacms/sveltekit/server/api/auth');`,
        `vi.mock('@carlinacms/sveltekit/server/discovery');`,
        `vi.mock('@carlinacms/agent');`,
        `vi.mock('@carlinacms/sveltekit/server/api/oauth-resource');`,
        `vi.mock('@carlinacms/sveltekit/server/db');`,
        ''
      ].join('\n')
    );
    expect(plan.manual.map((item) => item.line)).toEqual([1, 2, 3, 4]);
    expect(plan.manual[0].reason).toContain(
      '@carlinacms/sveltekit/server/api/auth no longer provides the names this reference expects'
    );
    expect(plan.manual[0].reason).toContain(
      '@carlinacms/sveltekit/server/api/scopes'
    );
    expect(plan.manual[1].reason).toContain('@carlinacms/agent/discovery');
    expect(plan.manual[2].reason).toContain(
      '@carlinacms/sveltekit/server/api/contracts'
    );
    expect(plan.manual[2].reason).toContain(
      'mcpValidAudiences is now agentResourceAudiences'
    );
    expect(plan.manual[3].reason).toContain(
      'verifyMcpAccessToken (now verifyAgentAccessToken)'
    );
    expect(plan.payload).toContain(
      `vi.mock('@carlinacms/sveltekit/server/db');`
    );
  });

  it('does not alias a renamed helper to the name the site already uses', () => {
    const plan = rewrite(
      `import { mcpValidAudiences as agentResourceAudiences } from '@carlinacms/agent/mcp-config';\n`
    );
    expect(plan.payload).toBe(
      `import { agentResourceAudiences } from '@carlinacms/sveltekit/server/oauth-resource-config';\n`
    );
  });

  // One TypeScript program per destination entry point: ~25 modules.
  it('moves every name to an entry point that exports it', async () => {
    const manifests = new Map<
      string,
      { directory: string; exports: unknown }
    >();
    for (const parent of ['packages', 'packages/modules']) {
      for (const entry of await readdir(parent, { withFileTypes: true })) {
        const manifestPath = path.join(parent, entry.name, 'package.json');
        const manifest = await readFile(manifestPath, 'utf8').then(
          (text) => JSON.parse(text),
          () => null
        );
        if (manifest?.name) {
          manifests.set(manifest.name, {
            directory: path.join(parent, entry.name),
            exports: manifest.exports
          });
        }
      }
    }
    const fileFor = (specifier: string) => {
      const name = [...manifests.keys()].find(
        (candidate) =>
          specifier === candidate || specifier.startsWith(`${candidate}/`)
      );
      if (!name) return undefined;
      const { directory, exports: exportsField } = manifests.get(name)!;
      const target = resolveExportTarget(
        exportsField as Record<string, unknown>,
        specifier.slice(name.length + 1)
      );
      return target ? path.resolve(directory, target) : undefined;
    };
    const missing: string[] = [];
    const exportsOf = new Map<string, Set<string>>();
    for (const move of importMoves) {
      const target = fileFor(move.to);
      const exists = target
        ? await readFile(target).then(
            () => true,
            () => false
          )
        : false;
      if (!exists) {
        missing.push(`${move.to} does not exist`);
        continue;
      }
      const names = (move as { names?: readonly string[] }).names;
      const rename = (move as { rename?: Record<string, string> }).rename;
      if (!names) continue;
      if (!exportsOf.has(target!)) {
        exportsOf.set(target!, exportedNames(target!));
      }
      for (const name of names) {
        const exported = rename?.[name] ?? name;
        if (!exportsOf.get(target!)!.has(exported)) {
          missing.push(
            `${move.to} does not export ${exported}${rename?.[name] ? ` (was ${name})` : ''}`
          );
        }
      }
    }
    expect(missing).toEqual([]);
  }, 120_000);

  it('plans a site, skipping dependencies and dot directories', async () => {
    const site = await mkdtemp(path.join(tmpdir(), 'carlinacms-imports-'));
    try {
      const domainImport = `import { partyDirectoryCapability } from '${oldDomain}';\n`;
      const discoveryImport = `import { openCodeDiscoveryResponse } from '@carlinacms/sveltekit/server/discovery';\n`;
      for (const [relative, source] of [
        ['src/lib/a.ts', domainImport],
        ['src/routes/+page.svelte', domainImport],
        ['src/routes/.well-known/opencode/+server.ts', discoveryImport],
        ['node_modules/x/index.ts', domainImport],
        ['.temp/copy.ts', domainImport],
        ['.svelte-kit/output/client/app.js', discoveryImport]
      ]) {
        await mkdir(path.dirname(path.join(site, relative)), {
          recursive: true
        });
        await writeFile(path.join(site, relative), source);
      }
      const plan = await planSourceImportRewrites(site);
      expect(plan.files.map((file) => file.path)).toEqual([
        'src/lib/a.ts',
        'src/routes/+page.svelte',
        'src/routes/.well-known/opencode/+server.ts'
      ]);
      expect(plan.importedPackages).toContain(contracts);
      expect(plan.importedPackages).toContain('@carlinacms/agent');
      const discovery = plan.files.find(
        (file) => file.path === 'src/routes/.well-known/opencode/+server.ts'
      );
      expect(discovery?.payload).toBe(
        `import { openCodeDiscoveryResponse } from '@carlinacms/agent/discovery';\n`
      );
    } finally {
      await rm(site, { recursive: true, force: true });
    }
  });

  it.skipIf(process.getuid?.() === 0)(
    'restores the manifest and written sources when a rewrite cannot be written',
    async () => {
      const site = await mkdtemp(path.join(tmpdir(), 'carlinacms-restore-'));
      const original = `import { partyDirectoryCapability } from '${oldDomain}';\n`;
      const manifestText = `${JSON.stringify({
        name: 'fixture-site',
        dependencies: { '@carlinacms/core': '0.9.0' }
      })}\n`;
      try {
        await mkdir(path.join(site, 'src/lib/site'), { recursive: true });
        await writeFile(path.join(site, 'package.json'), manifestText);
        await writeFile(
          path.join(site, 'src/lib/site/module.ts'),
          `export const siteModule = { engineVersion: '^0.9.0' };\n`
        );
        await writeFile(path.join(site, 'src/a.ts'), original);
        await mkdir(path.join(site, 'src/locked'));
        await writeFile(path.join(site, 'src/locked/b.ts'), original);
        await chmod(path.join(site, 'src/locked'), 0o555);
        await expect(
          execute(process.execPath, [
            'packages/cms-cli/src/cli.mjs',
            'upgrade',
            '--cwd',
            site,
            '--to',
            importMoves[0].since,
            '--apply',
            '--no-install',
            '--skip-registry'
          ])
        ).rejects.toMatchObject({
          stderr: expect.stringContaining(
            'could not be written and were restored'
          )
        });
        expect(await readFile(path.join(site, 'src/a.ts'), 'utf8')).toBe(
          original
        );
        expect(await readFile(path.join(site, 'package.json'), 'utf8')).toBe(
          manifestText
        );
        expect(await readFile(path.join(site, 'src/locked/b.ts'), 'utf8')).toBe(
          original
        );
      } finally {
        await chmod(path.join(site, 'src/locked'), 0o755).catch(() => {});
        await rm(site, { recursive: true, force: true });
      }
    }
  );

  it('lists recorded recipe files that differ and names the refresh', async () => {
    const current = JSON.parse(
      await readFile('packages/cms-cli/package.json', 'utf8')
    ).version as string;
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-refresh-'));
    const site = path.join(root, 'site');
    try {
      await cp('packages/cms-cli/template/site', site, { recursive: true });
      await execute(process.execPath, [
        'packages/cms-cli/src/cli.mjs',
        'add',
        'consent',
        '--cwd',
        site
      ]);
      const file = path.join(site, 'src/lib/site/consent-preference-policy.ts');
      await writeFile(file, `${await readFile(file, 'utf8')}// site edit\n`);
      const preview = await execute(process.execPath, [
        'packages/cms-cli/src/cli.mjs',
        'upgrade',
        '--cwd',
        site,
        '--to',
        current
      ]);
      expect(preview.stdout).toContain(
        '! 1 recorded recipe file differ from this CLI'
      );
      expect(preview.stdout).toContain(
        'src/lib/site/consent-preference-policy.ts'
      );
      expect(preview.stdout).toContain(
        'Refresh them with: carlinacms add crm consent --force'
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('declares a package that a recorded recipe now needs', async () => {
    const stripeCheckout = '@carlinacms/integration-stripe-checkout';
    const current = JSON.parse(
      await readFile('packages/cms-cli/package.json', 'utf8')
    ).version as string;
    const site = await mkdtemp(path.join(tmpdir(), 'carlinacms-recipes-'));
    try {
      await mkdir(path.join(site, 'src/lib/site'), { recursive: true });
      await writeFile(
        path.join(site, 'package.json'),
        `${JSON.stringify({
          name: 'fixture-site',
          dependencies: { '@carlinacms/core': current },
          carlinacms: { recipes: ['stripe-checkout'] }
        })}\n`
      );
      await writeFile(
        path.join(site, 'src/lib/site/module.ts'),
        `export const siteModule = { engineVersion: '^${current}' };\n`
      );
      const preview = await execute(process.execPath, [
        'packages/cms-cli/src/cli.mjs',
        'upgrade',
        '--cwd',
        site,
        '--to',
        current
      ]);
      // The fixture declares only core, so the recorded recipe's own
      // integration package is one it now needs.
      expect(preview.stdout).toContain(
        `→ ${stripeCheckout}: (not declared) -> ${current}`
      );
      const older = await execute(process.execPath, [
        'packages/cms-cli/src/cli.mjs',
        'upgrade',
        '--cwd',
        site,
        '--to',
        '0.1.0'
      ]);
      expect(older.stdout).not.toContain(stripeCheckout);
    } finally {
      await rm(site, { recursive: true, force: true });
    }
  });

  it('previews, then applies the rewrites and declares the new package', async () => {
    const current = JSON.parse(
      await readFile('packages/cms-cli/package.json', 'utf8')
    ).version as string;
    const version = importMoves[0].since;
    const site = await mkdtemp(path.join(tmpdir(), 'carlinacms-upgrade-'));
    const source = path.join(site, 'src/lib/site/server/payment.ts');
    const original = `import { paymentCollectionCapability, dataSubjectRetentionCapability } from '${oldDomain}';\n`;
    try {
      await mkdir(path.dirname(source), { recursive: true });
      await writeFile(
        path.join(site, 'package.json'),
        `${JSON.stringify({
          name: 'fixture-site',
          dependencies: { '@carlinacms/core': current, zod: '4.4.3' }
        })}\n`
      );
      await writeFile(
        path.join(site, 'src/lib/site/module.ts'),
        `import { partyDirectoryCapability } from '${oldDomain}';\nexport const siteModule = { engineVersion: '^${current}', partyDirectoryCapability };\n`
      );
      await writeFile(source, original);
      const cli = [
        'packages/cms-cli/src/cli.mjs',
        'upgrade',
        '--cwd',
        site,
        '--to',
        version
      ];

      const preview = await execute(process.execPath, cli);
      expect(preview.stdout).toContain(
        `→ ${contracts}: (not declared) -> ${version}`
      );
      expect(preview.stdout).toContain(
        `→ src/lib/site/server/payment.ts:1 ${oldDomain} -> ${contracts} + ${retention}`
      );
      expect(await readFile(source, 'utf8')).toBe(original);

      await execute(process.execPath, [
        ...cli,
        '--apply',
        '--no-install',
        '--skip-registry'
      ]).catch((error: unknown) => error);
      expect(await readFile(source, 'utf8')).toBe(
        `import { paymentCollectionCapability } from '${contracts}';\nimport { dataSubjectRetentionCapability } from '${retention}';\n`
      );
      const manifest = JSON.parse(
        await readFile(path.join(site, 'package.json'), 'utf8')
      );
      expect(Object.keys(manifest.dependencies)).toEqual([
        '@carlinacms/core',
        contracts,
        'zod'
      ]);
      expect(manifest.dependencies[contracts]).toBe(version);
      expect(
        await readFile(path.join(site, 'src/lib/site/module.ts'), 'utf8')
      ).toBe(
        `import { partyDirectoryCapability } from '${contracts}';\nexport const siteModule = { engineVersion: '^${version}', partyDirectoryCapability };\n`
      );

      await writeFile(source, original);
      const older = await execute(process.execPath, [
        ...cli.slice(0, -1),
        '0.9.0'
      ]);
      expect(older.stdout).not.toContain('payment.ts');
    } finally {
      await rm(site, { recursive: true, force: true });
    }
  });
});
