import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  EDITOR_CHUNK_NAMES,
  EDITOR_CONTENT_MARKERS,
  formatAnonymousPublicBundleLine,
  verifyAnonymousPublicBundle
} from '../../scripts/lib/public-bundle-gate.mjs';

const publicViewSource = 'src/lib/site/components/SitePublicPage.svelte';
const editorViewSource = 'src/lib/site/components/SiteEditorPage.svelte';
const publicStyleFile = '_app/immutable/assets/public.css';

type FixtureChunk = {
  css?: string[];
  dynamicImports?: string[];
  file?: string;
  imports?: string[];
  name?: string;
  src?: string;
};

type Fixture = {
  files: Record<string, string>;
  manifest: Record<string, FixtureChunk>;
  /** Where SvelteKit wrote the generated client route table. */
  generatedDirectory?: string;
  /** The route table entry, such as `[~5,[2]]` for a route with a layout. */
  route?: string;
  /** The slug route's entry; the locale route's by default, `null` to omit. */
  slugRoute?: string | null;
};

function standardFixture(generatedDirectory = 'client-optimized'): Fixture {
  const routeKey = `.svelte-kit/generated/${generatedDirectory}/nodes/5.js`;
  return {
    generatedDirectory,
    manifest: {
      [routeKey]: {
        file: '_app/immutable/nodes/5.js',
        name: 'nodes/5',
        src: routeKey,
        imports: ['loader.js']
      },
      'loader.js': {
        file: '_app/immutable/chunks/loader.js',
        name: 'loader',
        dynamicImports: ['public-view', 'editor-view', 'lazy.js']
      },
      'public-view': {
        css: [publicStyleFile],
        file: '_app/immutable/chunks/public.js',
        imports: ['public-shared.js'],
        name: 'SitePublicPage',
        src: publicViewSource
      },
      'public-shared.js': {
        file: '_app/immutable/chunks/public-shared.js',
        name: 'public-shared'
      },
      'editor-view': {
        file: '_app/immutable/chunks/editor.js',
        imports: ['rich-text.js'],
        name: 'SiteEditorPage',
        src: editorViewSource
      },
      'rich-text.js': {
        file: '_app/immutable/chunks/rich-text.js',
        name: 'RichTextEditor'
      },
      'lazy.js': {
        file: '_app/immutable/chunks/lazy.js',
        name: 'lazy-widget',
        src: 'src/lib/site/components/LazyWidget.svelte'
      }
    },
    files: {
      '_app/immutable/nodes/5.js': 'route\n',
      '_app/immutable/chunks/loader.js': 'loader\n',
      '_app/immutable/chunks/public.js': 'public view\n',
      '_app/immutable/chunks/public-shared.js': 'shared public code\n',
      [publicStyleFile]: '.public { color: red; }\n',
      '_app/immutable/chunks/editor.js': 'editor inline-editor-toolbar\n',
      '_app/immutable/chunks/rich-text.js': 'cms-edit- editor\n',
      '_app/immutable/chunks/lazy.js': 'lazy code\n'
    }
  };
}

async function writeFixture(fixture: Fixture): Promise<string> {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-public-bundle-gate-')
  );
  try {
    const clientRoot = path.join(directory, '.svelte-kit', 'output', 'client');
    const generatedDirectory = fixture.generatedDirectory ?? 'client-optimized';
    await mkdir(
      path.join(directory, '.svelte-kit', 'generated', generatedDirectory),
      { recursive: true }
    );
    await writeFile(
      path.join(
        directory,
        '.svelte-kit',
        'generated',
        generatedDirectory,
        'app.js'
      ),
      `export const dictionary = { "/[locale]": ${fixture.route ?? '[~5]'}${
        fixture.slugRoute === null
          ? ''
          : `, "/[locale]/[slug]": ${fixture.slugRoute ?? fixture.route ?? '[~5]'}`
      } };\n`,
      'utf8'
    );
    await mkdir(path.join(clientRoot, '.vite'), { recursive: true });
    await writeFile(
      path.join(clientRoot, '.vite', 'manifest.json'),
      `${JSON.stringify(fixture.manifest, null, 2)}\n`,
      'utf8'
    );
    for (const [file, content] of Object.entries(fixture.files)) {
      const target = path.join(clientRoot, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

async function withFixture(
  fixture: Fixture,
  operation: (directory: string) => Promise<void>
): Promise<void> {
  const directory = await writeFixture(fixture);
  try {
    await operation(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function gzipBytes(contents: string[]): number {
  return contents.reduce(
    (total, content) =>
      total + gzipSync(Buffer.from(content, 'utf8'), { level: 9 }).byteLength,
    0
  );
}

describe('verifyAnonymousPublicBundle', () => {
  it('exports the editor chunk names and content markers', () => {
    expect(EDITOR_CHUNK_NAMES).toContain('RegularPage');
    expect(EDITOR_CHUNK_NAMES).toContain('SiteEditorPage');
    expect(EDITOR_CHUNK_NAMES).toContain('carlinacms-rich-text-editor');
    expect(EDITOR_CONTENT_MARKERS).toEqual([
      'inline-editor-toolbar',
      'cms-edit-',
      '/api/admin/pages',
      'data-carlinacms-editor'
    ]);
  });

  it('passes when editor code is only behind the editor view dynamic import', async () => {
    await withFixture(standardFixture(), async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);

      expect(bundle.chunks).toBe(4);
      expect(bundle.publicViews).toEqual([publicViewSource]);
    });
  });

  it('fails on an editor chunk name in the static graph', async () => {
    const fixture = standardFixture();
    fixture.manifest['loader.js'].imports = [
      ...(fixture.manifest['loader.js'].imports ?? []),
      'rich-text.js'
    ];

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /chunk "RichTextEditor".*editor chunk name "RichTextEditor"/u
      );
    });
  });

  it('fails on a marker inside the public view static graph', async () => {
    const fixture = standardFixture();
    fixture.files['_app/immutable/chunks/public-shared.js'] =
      'shared data-carlinacms-editor code\n';

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /chunk "public-shared".*editor content marker "data-carlinacms-editor"/u
      );
    });
  });

  it('fails on a marker in a CSS file', async () => {
    const fixture = standardFixture();
    fixture.files[publicStyleFile] =
      '.inline-editor-toolbar { display: none; }\n';

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /style "_app\/immutable\/assets\/public\.css" contains editor content marker "inline-editor-toolbar"/u
      );
    });
  });

  it('ignores a marker reachable only through a non-public dynamic import', async () => {
    const fixture = standardFixture();
    fixture.manifest['lazy.js'].imports = ['lazy-shared.js'];
    fixture.manifest['lazy-shared.js'] = {
      file: '_app/immutable/chunks/lazy-shared.js',
      name: 'lazy-shared'
    };
    fixture.files['_app/immutable/chunks/lazy-shared.js'] =
      'lazy cms-edit- code\n';

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);

      expect(bundle.chunks).toBe(4);
      expect(bundle.publicViews).toEqual([publicViewSource]);
    });
  });

  it('fails on a stylesheet only the editor view reaches, which SvelteKit links eagerly', async () => {
    const fixture = standardFixture();
    const editorStyle = '_app/immutable/assets/rich-text.css';
    fixture.manifest['rich-text.js'].css = [editorStyle];
    fixture.files[editorStyle] = '.controls { display: flex; }\n';

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /style "_app\/immutable\/assets\/rich-text\.css" is linked on the page because "src\/lib\/site\/components\/SiteEditorPage\.svelte" is imported dynamically/u
      );
    });
  });

  it('accepts a stylesheet the editor view shares with the public page', async () => {
    const fixture = standardFixture();
    fixture.manifest['rich-text.js'].css = [publicStyleFile];

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);
      expect(bundle.publicViews).toEqual([publicViewSource]);
    });
  });

  it('leaves a lazily loaded public widget its own stylesheet', async () => {
    const fixture = standardFixture();
    const widgetStyle = '_app/immutable/assets/lazy.css';
    fixture.manifest['lazy.js'].css = [widgetStyle];
    fixture.files[widgetStyle] = '.lightbox { position: fixed; }\n';

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);
      expect(bundle.publicViews).toEqual([publicViewSource]);
    });
  });

  it('walks the root layout and the layouts the route lists', async () => {
    const fixture = standardFixture();
    fixture.route = '[~5,[2]]';
    const layoutStyle = '_app/immutable/assets/layout.css';
    fixture.manifest['.svelte-kit/generated/client-optimized/nodes/0.js'] = {
      file: '_app/immutable/nodes/0.js',
      name: 'nodes/0',
      src: '.svelte-kit/generated/client-optimized/nodes/0.js'
    };
    fixture.manifest['.svelte-kit/generated/client-optimized/nodes/2.js'] = {
      css: [layoutStyle],
      file: '_app/immutable/nodes/2.js',
      name: 'nodes/2',
      src: '.svelte-kit/generated/client-optimized/nodes/2.js'
    };
    fixture.files['_app/immutable/nodes/0.js'] = 'root layout\n';
    fixture.files['_app/immutable/nodes/2.js'] = 'locale layout\n';
    fixture.files[layoutStyle] = '.page { color: blue; }\n';

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);
      expect(bundle.chunks).toBe(6);
    });

    fixture.files[layoutStyle] = '.inline-editor-toolbar { color: blue; }\n';
    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /style "_app\/immutable\/assets\/layout\.css" contains editor content marker "inline-editor-toolbar"/u
      );
    });
  });

  it('refuses a route whose listed layout is missing', async () => {
    const fixture = standardFixture();
    fixture.route = '[~5,[2]]';

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /layout .*nodes\/2\.js is missing from the production manifest/u
      );
    });
  });

  it('checks the slug route as well as the locale route', async () => {
    const fixture = standardFixture();
    const slugKey = '.svelte-kit/generated/client-optimized/nodes/6.js';
    fixture.slugRoute = '[~6]';
    fixture.manifest[slugKey] = {
      file: '_app/immutable/nodes/6.js',
      name: 'nodes/6',
      src: slugKey,
      imports: ['loader.js', 'slug-only.js']
    };
    fixture.manifest['slug-only.js'] = {
      file: '_app/immutable/chunks/slug-only.js',
      name: 'slug-only'
    };
    fixture.files['_app/immutable/nodes/6.js'] = 'slug route\n';
    fixture.files['_app/immutable/chunks/slug-only.js'] =
      'fetch("/api/admin/pages")\n';

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /\/\[locale\]\/\[slug\]: chunk "slug-only".*editor content marker "\/api\/admin\/pages"/u
      );
    });
  });

  it('refuses a missing public route', async () => {
    const fixture = standardFixture();
    fixture.slugRoute = null;

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /does not expose the public route \/\[locale\]\/\[slug\]/u
      );
      // A site with other routes names them.
      await expect(
        verifyAnonymousPublicBundle(directory, { routes: ['/[locale]'] })
      ).resolves.toMatchObject({ routes: ['/[locale]'] });
    });
  });

  it('reads the route table SvelteKit 3 nests under generated/build', async () => {
    const fixture = standardFixture('build/client-optimized');

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);

      expect(bundle.chunks).toBe(4);
      expect(bundle.publicViews).toEqual([publicViewSource]);
    });
  });

  it('ignores a stale SvelteKit 2 route table beside a SvelteKit 3 build', async () => {
    const fixture = standardFixture('build/client-optimized');

    await withFixture(fixture, async (directory) => {
      const stale = path.join(
        directory,
        '.svelte-kit',
        'generated',
        'client-optimized'
      );
      await mkdir(stale, { recursive: true });
      await writeFile(
        path.join(stale, 'app.js'),
        'export const dictionary = { "/[locale]": [~9] };\n',
        'utf8'
      );

      const bundle = await verifyAnonymousPublicBundle(directory);
      expect(bundle.chunks).toBe(4);
    });
  });

  it('fails when a route never reaches a public view', async () => {
    const fixture = standardFixture();
    fixture.manifest['loader.js'].dynamicImports = ['editor-view', 'lazy.js'];

    await withFixture(fixture, async (directory) => {
      await expect(verifyAnonymousPublicBundle(directory)).rejects.toThrow(
        /route \/\[locale\] loads none of the public views .*SitePublicPage\.svelte, so its page was not measured/u
      );
    });
  });

  it('measures a statically rendered page when told there is no view', async () => {
    const fixture = standardFixture();
    fixture.manifest['loader.js'].dynamicImports = ['editor-view'];
    fixture.manifest[
      '.svelte-kit/generated/client-optimized/nodes/5.js'
    ].imports = ['loader.js', 'public-shared.js'];

    await withFixture(fixture, async (directory) => {
      await expect(
        verifyAnonymousPublicBundle(directory, { publicViews: [] })
      ).resolves.toMatchObject({ chunks: 3, publicViews: [] });
    });
  });

  it('reports script and style byte counts', async () => {
    const fixture = standardFixture();
    const scriptContents = [
      fixture.files['_app/immutable/nodes/5.js'],
      fixture.files['_app/immutable/chunks/loader.js'],
      fixture.files['_app/immutable/chunks/public.js'],
      fixture.files['_app/immutable/chunks/public-shared.js']
    ];
    const styleContent = fixture.files[publicStyleFile];

    await withFixture(fixture, async (directory) => {
      const bundle = await verifyAnonymousPublicBundle(directory);

      expect(bundle.scriptBytes).toBe(
        scriptContents.reduce(
          (total, content) => total + Buffer.byteLength(content, 'utf8'),
          0
        )
      );
      expect(bundle.scriptGzipBytes).toBe(gzipBytes(scriptContents));
      expect(bundle.styleBytes).toBe(Buffer.byteLength(styleContent, 'utf8'));
      expect(bundle.styleGzipBytes).toBe(gzipBytes([styleContent]));
      expect(formatAnonymousPublicBundleLine(bundle)).toBe(
        `Anonymous public bundle: 4 chunks, ${bundle.scriptBytes} bytes (${bundle.scriptGzipBytes} gzip) scripts, ${bundle.styleBytes} bytes (${bundle.styleGzipBytes} gzip) styles.`
      );
    });
  });
});
