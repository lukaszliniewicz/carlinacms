import { execFile } from 'node:child_process';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const cli = path.join(packageDirectory, 'src', 'cli.mjs');
const version: string = JSON.parse(
  await readFile(path.join(packageDirectory, 'package.json'), 'utf8')
).version;

const kitTwoConfig = `import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter()
  }
};
`;

const kitThreeConfig = `import type { Config } from '@sveltejs/kit';
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ out: 'build' }),
    paths: { relative: false }
  }
} satisfies Config;
`;

const viteConfig = `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit()]
});
`;

/**
 * A site doctor accepts, with the installed engine package it reads, and the
 * SvelteKit version whose configuration the upgrade may move.
 */
async function siteWithKit({
  kit,
  svelteConfig,
  vite
}: {
  kit: string;
  svelteConfig?: string;
  vite?: string;
}) {
  const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-upgrade-kit-'));
  const target = path.join(root, 'site');
  await mkdir(path.join(target, 'drizzle', 'meta'), { recursive: true });
  await mkdir(path.join(target, 'src', 'lib', 'site'), { recursive: true });
  await mkdir(path.join(target, 'node_modules', '@carlinacms', 'sveltekit'), {
    recursive: true
  });
  await writeFile(
    path.join(target, 'package.json'),
    `${JSON.stringify(
      {
        name: 'fixture-site',
        version: '0.1.0',
        type: 'module',
        dependencies: { '@carlinacms/sveltekit': version },
        devDependencies: { '@sveltejs/kit': kit },
        carlinacms: {
          role: 'site',
          schema: {
            journal: 'drizzle/meta/_journal.json',
            adoptionManifest: 'carlinacms.schema.json',
            owners: { '@carlinacms/sveltekit': 10 }
          }
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(target, 'carlinacms.schema.json'),
    `${JSON.stringify(
      {
        formatVersion: 1,
        owners: {
          '@carlinacms/sveltekit': {
            schemaVersion: 10,
            mode: 'site-history',
            sourceJournal: 'drizzle/meta/_journal.json',
            adoptedMigrations: []
          }
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(target, 'src', 'lib', 'site', 'module.ts'),
    `export const siteModule = { engineVersion: '^${version}' };\n`
  );
  await writeFile(
    path.join(target, 'drizzle', 'meta', '_journal.json'),
    `${JSON.stringify({
      version: '7',
      dialect: 'mysql',
      entries: [{ tag: '0000_test' }]
    })}\n`
  );
  await writeFile(
    path.join(
      target,
      'node_modules',
      '@carlinacms',
      'sveltekit',
      'package.json'
    ),
    `${JSON.stringify(
      {
        name: '@carlinacms/sveltekit',
        version,
        carlinacms: {
          role: 'engine',
          releaseTrain: 'platform',
          schemaVersion: 10,
          migrationManifest: 'manifest.json'
        }
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    path.join(
      target,
      'node_modules',
      '@carlinacms',
      'sveltekit',
      'manifest.json'
    ),
    `${JSON.stringify({
      formatVersion: 1,
      owner: '@carlinacms/sveltekit',
      schemaVersion: 10,
      migrations: []
    })}\n`
  );
  if (svelteConfig !== undefined) {
    await writeFile(path.join(target, 'svelte.config.js'), svelteConfig);
  }
  if (vite !== undefined) {
    await writeFile(path.join(target, 'vite.config.ts'), vite);
  }
  return { root, target };
}

function upgrade(target: string, ...flags: string[]) {
  return upgradeTo(version, target, ...flags);
}

function upgradeTo(release: string, target: string, ...flags: string[]) {
  return execute(process.execPath, [
    cli,
    'upgrade',
    '--cwd',
    target,
    '--to',
    release,
    '--skip-registry',
    '--no-install',
    ...flags
  ]);
}

describe('carlinacms upgrade and the SvelteKit configuration', () => {
  it("moves a Kit 3 site's svelte.config.js into vite.config.ts", async () => {
    const { root, target } = await siteWithKit({
      kit: '^3.0.0',
      svelteConfig: kitThreeConfig,
      vite: viteConfig
    });
    try {
      const result = await upgrade(target, '--apply');
      expect(result.stdout).toContain(
        'svelte.config.js -> vite.config.ts sveltekit(): preprocess, adapter, paths'
      );
      await expect(
        access(path.join(target, 'svelte.config.js'))
      ).rejects.toThrow();
      const moved = await readFile(path.join(target, 'vite.config.ts'), 'utf8');
      expect(moved).toContain("import adapter from '@sveltejs/adapter-node';");
      expect(moved).toContain(
        "import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';"
      );
      // A type imported for the dropped `satisfies` annotation stays behind.
      expect(moved).not.toContain("from '@sveltejs/kit';");
      expect(moved).toContain('sveltekit({');
      expect(moved).toContain('preprocess: vitePreprocess()');
      expect(moved).toContain("adapter: adapter({ out: 'build' })");
      expect(moved).toContain('paths: { relative: false }');
      expect(moved).toContain('plugins: [sveltekit({');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('moves the configuration with the import rewrites of the same upgrade', async () => {
    const moduleBefore = '@carlinacms/core/calendar-channel-capabilities';
    const moduleAfter =
      '@carlinacms/domain-contracts/calendar-channel-capabilities';
    const { root, target } = await siteWithKit({
      kit: '3.5.3',
      svelteConfig: `import adapter from '@sveltejs/adapter-node';
import { channelCapabilities } from '${moduleBefore}';

export default {
  kit: {
    adapter: adapter(),
    version: { name: String(channelCapabilities) }
  }
};
`,
      vite: `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { calendarChannels } from '${moduleBefore}';

export default defineConfig({
  define: { CHANNELS: JSON.stringify(calendarChannels) },
  plugins: [sveltekit()]
});
`
    });
    try {
      // The closing doctor fails on the uninstalled domain-contracts package,
      // which --no-install leaves out; the files are what this checks.
      const result = await upgrade(target, '--apply').catch(
        (error: { stdout: string }) => error
      );
      expect(result.stdout).toContain(
        'svelte.config.js -> vite.config.ts sveltekit(): adapter, version'
      );
      const moved = await readFile(path.join(target, 'vite.config.ts'), 'utf8');
      expect(moved).not.toContain(moduleBefore);
      expect(moved).toContain(
        `import { calendarChannels } from '${moduleAfter}';`
      );
      expect(moved).toContain(
        `import { channelCapabilities } from '${moduleAfter}';`
      );
      expect(moved).toContain('version: { name: String(channelCapabilities) }');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('follows the declared SvelteKit major over a stale installed copy', async () => {
    const { root, target } = await siteWithKit({
      kit: '3.5.3',
      svelteConfig: kitThreeConfig,
      vite: viteConfig
    });
    try {
      // Kit 2 is still installed; --apply would install the declared Kit 3.
      await mkdir(path.join(target, 'node_modules', '@sveltejs', 'kit'), {
        recursive: true
      });
      await writeFile(
        path.join(target, 'node_modules', '@sveltejs', 'kit', 'package.json'),
        `${JSON.stringify({ name: '@sveltejs/kit', version: '2.70.1' })}\n`
      );
      const result = await upgrade(target);
      expect(result.stdout).toContain('svelte.config.js -> vite.config.ts');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['declared', '^2.70.1', undefined],
    ['installed', '<3', '2.70.1']
  ])(
    'refuses 0.15 on a site whose %s SvelteKit is 2',
    async (_source, kit, installed) => {
      const { root, target } = await siteWithKit({
        kit,
        svelteConfig: kitTwoConfig,
        vite: viteConfig
      });
      const read = (file: string) => readFile(path.join(target, file), 'utf8');
      try {
        if (installed) {
          const directory = path.join(target, 'node_modules/@sveltejs/kit');
          await mkdir(directory, { recursive: true });
          await writeFile(
            path.join(directory, 'package.json'),
            `${JSON.stringify({ name: '@sveltejs/kit', version: installed })}\n`
          );
        }
        const manifest = await read('package.json');
        for (const flags of [[], ['--apply']]) {
          await expect(
            upgradeTo('0.15.0', target, ...flags)
          ).rejects.toMatchObject({
            stderr: expect.stringContaining(
              'CarlinaCMS 0.15.0 needs SvelteKit 3 and this site uses SvelteKit 2.'
            )
          });
        }
        expect(await read('package.json')).toBe(manifest);
        expect(await read('svelte.config.js')).toBe(kitTwoConfig);
        expect(await read('vite.config.ts')).toBe(viteConfig);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  );

  it('still plans 0.14 for a Kit 2 site and leaves its configuration alone', async () => {
    const { root, target } = await siteWithKit({
      kit: '^2.70.1',
      svelteConfig: kitTwoConfig,
      vite: viteConfig
    });
    try {
      const result = await upgradeTo('0.14.2', target);
      expect(result.stdout).toContain('-> 0.14.2');
      expect(result.stdout).not.toContain('svelte.config.js ->');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses a configuration it cannot move mechanically', async () => {
    const config = `import adapter from '@sveltejs/adapter-node';

const dev = process.env.NODE_ENV !== 'production';

export default {
  kit: {
    adapter: adapter(),
    ...(dev ? { paths: { relative: false } } : {})
  }
};
`;
    const { root, target } = await siteWithKit({
      kit: '^3.0.0',
      svelteConfig: config,
      vite: viteConfig
    });
    try {
      const failure = await upgrade(target, '--apply').then(
        () => undefined,
        (error: { code: number; stdout: string; stderr: string }) => error
      );
      expect(failure?.code).toBe(1);
      expect(failure?.stderr).toContain(
        '! svelte.config.js has statements besides imports and the default export. Move it into sveltekit({...}) in vite.config.ts by hand.'
      );
      expect(
        await readFile(path.join(target, 'svelte.config.js'), 'utf8')
      ).toBe(config);
      expect(await readFile(path.join(target, 'vite.config.ts'), 'utf8')).toBe(
        viteConfig
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
