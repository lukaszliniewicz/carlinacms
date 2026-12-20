import { readdirSync, readFileSync, existsSync } from 'node:fs';

/** Resolve first-party package owners from manifests, never a copied package list. */
export function packageOwners() {
  return ['packages', 'packages/modules'].flatMap((base) =>
    !existsSync(base)
      ? []
      : readdirSync(base, { withFileTypes: true })
          .filter(
            (entry) =>
              entry.isDirectory() &&
              existsSync(`${base}/${entry.name}/package.json`)
          )
          .map((entry) => {
            const root = `${base}/${entry.name}`;
            const manifest = JSON.parse(
              readFileSync(`${root}/package.json`, 'utf8')
            );
            return {
              root,
              name: manifest.name,
              role: manifest.carlinacms?.role,
              manifest
            };
          })
          .filter((entry) => entry.name.startsWith('@carlinacms/'))
  );
}

export function dependencyConfig({ platform = false } = {}) {
  const owners = platform ? packageOwners() : [];
  const rules = [
    {
      name: 'browser-runtime-never-imports-server-code',
      severity: 'error',
      from: {
        path: [
          '(?:^|/)src/(?:components|editor|diagrams)(?:/|$)',
          '(?:^|/)src/.*/(?:components|editor|diagrams)(?:/|$)',
          '\\.svelte$'
        ]
      },
      to: {
        path: [
          '(?:^|/)server(?:/|$)',
          '\\.server\\.(?:js|mjs|ts)$',
          '(?:^|/)(?:\\+server|\\+page\\.server|\\+layout\\.server|hooks\\.server)\\.(?:js|mjs|ts)$',
          '^\\$env/(?:static|dynamic)/private$'
        ],
        dependencyTypesNot: ['type-only']
      }
    },
    {
      name: 'browser-runtime-never-imports-node-builtins',
      severity: 'error',
      from: {
        path: [
          '(?:^|/)src/(?:components|editor|diagrams)(?:/|$)',
          '(?:^|/)src/.*/(?:components|editor|diagrams)(?:/|$)',
          '\\.svelte$'
        ]
      },
      to: {
        dependencyTypes: ['core'],
        dependencyTypesNot: ['type-only']
      }
    },
    {
      name: 'no-runtime-cycles',
      severity: 'error',
      from: {},
      to: {
        circular: true,
        dependencyTypesNot: ['type-only'],
        viaOnly: { dependencyTypesNot: ['type-only'] }
      }
    }
  ];
  if (platform) {
    for (const owner of owners) {
      const forbidden = owners.filter(
        (target) =>
          target !== owner &&
          // Engine packages never reach domain contracts, modules or
          // integrations; modules reach the engine and the domain
          // contracts; the domain contracts reach core alone.
          ((owner.role === 'engine' &&
            ['contracts', 'module', 'integration', 'tooling'].includes(
              target.role
            )) ||
            (owner.role === 'module' &&
              !['engine', 'contracts'].includes(target.role)) ||
            (owner.role === 'contracts' && target.name !== '@carlinacms/core'))
      );
      if (forbidden.length)
        rules.push({
          name: `layer-${owner.name.split('/')[1]}`,
          severity: 'error',
          from: { path: `^${owner.root}/src/` },
          to: {
            path: `^(?:${forbidden.map((target) => target.root).join('|')})/`
          }
        });
    }
    // The agent transport (MCP, REST handlers, OpenAPI) is built on the
    // engine and never part of it: the engine and core stay free of the
    // package and of the protocol SDK.
    rules.push(
      {
        name: 'engine-never-imports-the-agent-transport',
        severity: 'error',
        from: { path: '^packages/(?:cms-core|cms-sveltekit)/src/' },
        to: { path: '^packages/cms-agent/' }
      },
      {
        name: 'engine-never-imports-the-mcp-sdk',
        severity: 'error',
        from: { path: '^packages/(?:cms-core|cms-sveltekit)/src/' },
        to: { path: '(?:^|/)node_modules/@modelcontextprotocol/' }
      }
    );
    rules.push({
      name: 'packages-never-import-sites',
      severity: 'error',
      from: { path: '^packages/(?:[^/]+|modules/[^/]+)/src/' },
      to: { path: '^apps/' }
    });
    // Administration screens change configuration through the operation
    // registry, never by calling a mutating service directly.
    rules.push(
      {
        name: 'admin-screens-never-import-site-configuration-services',
        severity: 'error',
        from: {
          path: '^packages/cms-sveltekit/src/server/admin/(?:navigation|languages|redirects)\\.ts$'
        },
        to: {
          path: '^packages/cms-sveltekit/src/server/(?:navigation-service|locale-admin-service|redirect-service)\\.ts$'
        }
      },
      {
        name: 'media-routes-never-import-media-writers',
        severity: 'error',
        from: {
          path: '^packages/cms-media/src/server/(?:routes|mount)\\.ts$'
        },
        to: {
          path: '^(?:packages/cms-media/src/server/(?:library|admin|openverse-import)\\.ts|packages/cms-sveltekit/src/server/(?:api/agent-operations|media-admin-service)\\.ts)$'
        }
      }
    );
  }
  return {
    forbidden: rules,
    options: {
      doNotFollow: { path: 'node_modules' },
      exclude: {
        path: '(?:^|/)(?:node_modules|build|dist|generated|drizzle|migrations|artifacts|graphify-out)/|^packages/cms-cli/template/'
      },
      tsConfig: { fileName: './tsconfig.quality.json' },
      tsPreCompilationDeps: 'specify',
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['svelte', 'import', 'node', 'default'],
        mainFields: ['svelte', 'module', 'main']
      }
    }
  };
}
