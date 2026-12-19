import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  discoverPackages,
  discoverSourceFiles
} from '../../quality/inventory.mjs';

let packages: Awaited<ReturnType<typeof discoverPackages>> = [];

beforeAll(async () => {
  packages = await discoverPackages(process.cwd());
});

const domainIdentifier =
  /^[A-Za-z_$]*(?:Party|LegalReceipt|OutboundCommunication|AddressAssistance|Payment|Calendar|Booking|Reservation|Obligation|Settlement|Refund|Invoice|Crm|PrivateDomain)[\w$]*$|^(?:party|legalReceipt|outboundCommunication|addressAssistance|payment|calendar|booking|reservation|obligation|settlement|refund|invoice|crm|privateDomain)[A-Z][\w$]*$/;

/** The CRM, Booking, Payments and Calendar identifiers in a source file. */
function domainIdentifiers(source: string): string[] {
  const names: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) &&
      domainIdentifier.test(node.text)
    ) {
      names.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true));
  return names;
}

function exportTargets(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(exportTargets);
}

async function sourceFiles(root: string): Promise<string[]> {
  return discoverSourceFiles(process.cwd(), [root]);
}

describe('workspace package boundaries', () => {
  it('keeps Booking repository helpers private while preserving its public entry point', () => {
    const require = createRequire(import.meta.url);
    expect(
      require.resolve('@carlinacms/module-booking/server/repository')
    ).toMatch(/repository\.ts$/);
    for (const helper of [
      'reads',
      'catalog-projections',
      'quote-projections',
      'reservation-projections',
      'database-time'
    ]) {
      expect(() =>
        require.resolve(
          `@carlinacms/module-booking/server/repository-internals/${helper}`
        )
      ).toThrowError(
        expect.objectContaining({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
      );
    }
  });

  it('pins every root workspace dependency to the current internal version', async () => {
    const rootManifest = JSON.parse(await readFile('package.json', 'utf8'));
    const releaseVersion = JSON.parse(
      await readFile('packages/cms-core/package.json', 'utf8')
    ).version;
    const rootDependencies = {
      ...(rootManifest.dependencies ?? {}),
      ...(rootManifest.devDependencies ?? {})
    };
    for (const { root } of packages) {
      const manifest = JSON.parse(
        await readFile(path.join(root, 'package.json'), 'utf8')
      );
      expect(manifest.version).toBe(releaseVersion);
      expect(rootDependencies[manifest.name]).toBe(
        `workspace:${releaseVersion}`
      );
      for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
        if (name.startsWith('@carlinacms/')) {
          expect(range).toBe(`workspace:${releaseVersion}`);
        }
      }
      for (const target of exportTargets(manifest.exports ?? {})) {
        expect(target).toMatch(/^\.\/src\//);
        expect(target).not.toContain('..');
      }
    }
  });

  it('keeps package source independent of application aliases and paths', async () => {
    const violations: string[] = [];
    for (const { root } of packages) {
      for (const file of await sourceFiles(path.posix.join(root, 'src'))) {
        const source = await readFile(file, 'utf8');
        if (
          /(?:from|import)\s*(?:\(|)[^'"]*['"]\$(?:lib|server|components)\//.test(
            source
          ) ||
          /src\/lib\/site\//.test(source)
        ) {
          violations.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps module and integration server code loadable outside SvelteKit', async () => {
    // Standalone workers load this code with plain Node, which cannot resolve
    // SvelteKit's virtual modules or the browser-shared seo helpers that read
    // them. Unit tests alias those modules, so only this rule catches a
    // worker that would fail to start.
    const violations: string[] = [];
    for (const { root, role } of packages) {
      if (role !== 'module' && role !== 'integration') continue;
      const serverRoot =
        role === 'module'
          ? path.posix.join(root, 'src', 'server')
          : path.posix.join(root, 'src');
      for (const file of await sourceFiles(serverRoot)) {
        if (!file.endsWith('.ts') || file.endsWith('.svelte.ts')) continue;
        const source = await readFile(file, 'utf8');
        if (
          /(?:from|import)\s*\(?\s*['"](?:\$(?:env|app)\/|@carlinacms\/sveltekit\/seo['"]|@carlinacms\/sveltekit['"])/.test(
            source
          )
        ) {
          violations.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(violations).toEqual([]);
  });

  // Installation names and private hosts are the maintainer's to list, so the
  // pattern comes from the environment (a regular expression source) rather
  // than from this public file; without it the check does not run.
  const privateNames = process.env.CARLINACMS_PRIVATE_NAMES;
  it.skipIf(!privateNames)(
    'keeps private names out of package source and the CLI template',
    async () => {
      const forbidden = new RegExp(privateNames ?? '(?!)', 'iu');
      const violations: string[] = [];
      for (const { root } of packages) {
        for (const file of await sourceFiles(path.posix.join(root, 'src'))) {
          if (forbidden.test(await readFile(file, 'utf8'))) {
            violations.push(path.relative(process.cwd(), file));
          }
        }
      }
      const skipped = new Set(['node_modules', '.svelte-kit', 'build', 'dist']);
      async function walkTemplate(directory: string): Promise<void> {
        for (const entry of await readdir(directory, {
          withFileTypes: true
        })) {
          const target = path.join(directory, entry.name);
          if (entry.isDirectory()) {
            if (!skipped.has(entry.name)) await walkTemplate(target);
          } else if (
            entry.isFile() &&
            forbidden.test(await readFile(target, 'utf8'))
          ) {
            violations.push(path.relative(process.cwd(), target));
          }
        }
      }
      await walkTemplate('packages/cms-cli/template');
      expect(violations).toEqual([]);
    }
  );

  it('keeps engine packages independent of optional modules', async () => {
    const violations: string[] = [];
    for (const { root } of packages.filter((pkg) => pkg.role === 'engine')) {
      const sourceRoot = path.posix.join(root, 'src');
      for (const file of await sourceFiles(sourceRoot)) {
        if (/@carlinacms\/module-/.test(await readFile(file, 'utf8'))) {
          violations.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the core package browser- and framework-independent', async () => {
    const violations: string[] = [];
    const corePackage = packages.find((pkg) => pkg.name === '@carlinacms/core');
    expect(corePackage).toBeDefined();
    for (const file of await sourceFiles(
      path.posix.join(corePackage!.root, 'src')
    )) {
      const source = await readFile(file, 'utf8');
      if (/from ['"](?:node:|@sveltejs\/kit|svelte(?:\/|['"]))/.test(source)) {
        violations.push(path.relative(process.cwd(), file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps CRM, Booking, Payments and Calendar vocabulary out of core', async () => {
    // Identifiers only, read from the syntax tree: the data-subject retention
    // data classes ('party', 'booking', 'payment', 'invoice'), which the
    // engine's coordinator validates, are string literals and stay allowed.
    const corePackage = packages.find((pkg) => pkg.name === '@carlinacms/core');
    const violations: string[] = [];
    for (const file of await sourceFiles(
      path.posix.join(corePackage!.root, 'src')
    )) {
      const source = await readFile(file, 'utf8');
      for (const name of domainIdentifiers(source)) {
        violations.push(`${path.relative(process.cwd(), file)}: ${name}`);
      }
      if (source.includes('@carlinacms/domain-contracts')) {
        violations.push(
          `${path.relative(process.cwd(), file)}: imports the domain contracts`
        );
      }
    }
    expect([...new Set(violations)]).toEqual([]);
  });

  it('finds domain identifiers wherever code can hold them', () => {
    expect(
      domainIdentifiers(
        [
          "const url = 'http://example.test'; const paymentTotal = 1;",
          'const label = `${order.partyName}`;',
          '// bookingWindow in a comment',
          "const dataClass = 'booking';"
        ].join('\n')
      )
    ).toEqual(['paymentTotal', 'partyName']);
  });

  it('keeps the domain contracts framework-independent and on core alone', async () => {
    const contracts = packages.find(
      (pkg) => pkg.name === '@carlinacms/domain-contracts'
    );
    expect(contracts?.role).toBe('contracts');
    expect(
      Object.keys({
        ...(contracts!.manifest.dependencies ?? {}),
        ...(contracts!.manifest.peerDependencies ?? {})
      })
    ).toEqual(['@carlinacms/core']);
    const violations: string[] = [];
    for (const file of await sourceFiles(
      path.posix.join(contracts!.root, 'src')
    )) {
      const source = await readFile(file, 'utf8');
      if (/from ['"](?:node:|@sveltejs\/kit|svelte(?:\/|['"]))/.test(source)) {
        violations.push(path.relative(process.cwd(), file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the agent transport out of the engine and core', async () => {
    // MCP, the REST handlers and OpenAPI generation live in
    // `@carlinacms/agent`. The operation registry, its context and its policy
    // stay in the engine.
    const violations: string[] = [];
    const transportName = /(?:^|[/\\-])(?:mcp|openapi)[^/\\]*\.[cm]?[jt]s$/i;
    const transportImport =
      /(?:from|import)\s*\(?\s*['"](?:@modelcontextprotocol\/|@carlinacms\/agent(?:\/|['"]))/;
    for (const name of ['@carlinacms/core', '@carlinacms/sveltekit']) {
      const pkg = packages.find((candidate) => candidate.name === name);
      expect(pkg).toBeDefined();
      for (const section of [
        'dependencies',
        'devDependencies',
        'optionalDependencies',
        'peerDependencies'
      ]) {
        const declared = pkg!.manifest[section] as
          Record<string, unknown> | undefined;
        for (const forbidden of [
          '@carlinacms/agent',
          '@modelcontextprotocol/server'
        ]) {
          if (declared?.[forbidden] !== undefined) {
            violations.push(`${name} ${section} declares ${forbidden}`);
          }
        }
      }
      for (const file of await sourceFiles(path.posix.join(pkg!.root, 'src'))) {
        const relative = path.relative(process.cwd(), file);
        if (transportName.test(relative))
          violations.push(`${relative} is named for a protocol`);
        if (transportImport.test(await readFile(file, 'utf8'))) {
          violations.push(`${relative} imports the transport`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps engine packages from declaring the domain contracts', () => {
    const violations = packages
      .filter((pkg) => pkg.role === 'engine')
      .flatMap((pkg) =>
        [
          'dependencies',
          'devDependencies',
          'optionalDependencies',
          'peerDependencies'
        ]
          .filter(
            (section) =>
              (pkg.manifest[section] as Record<string, unknown> | undefined)?.[
                '@carlinacms/domain-contracts'
              ] !== undefined
          )
          .map((section) => `${pkg.name} ${section}`)
      );
    expect(violations).toEqual([]);
  });

  it('keeps modules dependent only on engine packages, the domain contracts and external packages', () => {
    const packageByName = new Map(packages.map((pkg) => [pkg.name, pkg]));
    const dependencySections = [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies'
    ] as const;
    const violations: string[] = [];

    for (const pkg of packages.filter(
      (candidate) => candidate.role === 'module'
    )) {
      for (const section of dependencySections) {
        const declared = pkg.manifest[section];
        if (
          !declared ||
          typeof declared !== 'object' ||
          Array.isArray(declared)
        )
          continue;
        for (const dependencyName of Object.keys(declared)) {
          if (!dependencyName.startsWith('@carlinacms/')) continue;
          const dependency = packageByName.get(dependencyName);
          if (
            dependency?.role !== 'engine' &&
            dependency?.role !== 'contracts'
          ) {
            violations.push(`${pkg.name} ${section} -> ${dependencyName}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
