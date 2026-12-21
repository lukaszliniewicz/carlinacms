import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { planSvelteConfigMove } from '../../packages/cms-cli/src/svelte-config-migration.mjs';

// The upgrade deletes svelte.config.js after the move, so a vite.config.ts
// that no longer parses, or that lost an import its options use, breaks the
// site's next build. These shapes are each one a reviewer found.

const viteConfig = `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit()]
});
`;

function syntaxErrors(source: string) {
  const output = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext }
  });
  return (output.diagnostics ?? []).map((diagnostic) =>
    ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
  );
}

function moved(svelteConfig: string, vite = viteConfig) {
  const plan = planSvelteConfigMove({ svelteConfig, viteConfig: vite });
  if (plan.status !== 'move') throw new Error(plan.reason);
  expect(syntaxErrors(plan.viteConfig)).toEqual([]);
  return plan.viteConfig;
}

describe('moving svelte.config.js into sveltekit()', () => {
  it('keeps the comma out of a trailing line comment', () => {
    const result = moved(
      `import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  kit: {
    adapter: adapter() // node server
  },
  preprocess: vitePreprocess()
};
`,
      `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      inspector: true // while developing
    })
  ]
});
`
    );
    expect(result).toContain('inspector: true, // while developing');
    expect(result).toContain('adapter: adapter(), // node server');
    expect(result).toContain('preprocess: vitePreprocess()');
  });

  it('carries an import used only inside a template substitution', () => {
    const result = moved(`import { execSync } from 'node:child_process';
import adapter from '@sveltejs/adapter-node';

export default {
  kit: {
    adapter: adapter(),
    version: { name: \`build-\${execSync('git rev-parse HEAD')}\` }
  }
};
`);
    expect(result).toContain("import { execSync } from 'node:child_process';");
  });

  it('reads an import without a semicolon that ends in a comment', () => {
    // The first import is not used by the options; the second must still
    // travel with them, not be read as part of the first.
    const result =
      moved(`import type { Config } from '@sveltejs/kit' // the type
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess()
} satisfies Config;
`);
    expect(result).toContain(
      "import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';"
    );
    expect(result).not.toContain("from '@sveltejs/kit' // the type");
  });

  it('carries an import whose binding is followed by a comment', () => {
    const result =
      moved(`import { vitePreprocess /* svelte */ } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess()
};
`);
    expect(result).toContain(
      "import { vitePreprocess /* svelte */ } from '@sveltejs/vite-plugin-svelte';"
    );
  });

  it('refuses a kit value that is more than one object literal', () => {
    const plan = planSvelteConfigMove({
      svelteConfig: `import adapter from '@sveltejs/adapter-node';

export default {
  kit: { adapter: adapter() } && { paths: { base: '/docs' } }
};
`,
      viteConfig
    });
    expect(plan).toMatchObject({ status: 'refused' });
    expect(plan.status === 'refused' && plan.reason).toContain(
      'not an object literal'
    );
  });

  it('keeps its offsets past an emoji in a comment', () => {
    const result = moved(
      `import adapter from '@sveltejs/adapter-node';

export default {
  kit: { adapter: adapter() }
};
`,
      `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Ship it 🚀
export default defineConfig({
  plugins: [sveltekit()]
});
`
    );
    expect(result).toContain('plugins: [sveltekit({');
    expect(result).toContain('// Ship it 🚀');
  });

  it('refuses a quoted string continued over several lines', () => {
    const plan = planSvelteConfigMove({
      svelteConfig: `export default {
  kit: {
    version: { name: 'release-\\
    candidate' }
  }
};
`,
      viteConfig
    });
    expect(plan).toMatchObject({ status: 'refused' });
    expect(plan.status === 'refused' && plan.reason).toContain(
      'string over several lines'
    );
  });

  it('refuses a sveltekit() argument that is more than one object literal', () => {
    const plan = planSvelteConfigMove({
      svelteConfig: `import adapter from '@sveltejs/adapter-node';

export default {
  kit: { adapter: adapter() }
};
`,
      viteConfig: `import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit({ options: { inspector: true } }.options)]
});
`
    });
    expect(plan).toMatchObject({ status: 'refused' });
    expect(plan.status === 'refused' && plan.reason).toContain(
      'other than an object literal'
    );
  });

  it('refuses vitePlugin, which SvelteKit 3 removed', () => {
    const plan = planSvelteConfigMove({
      svelteConfig: `export default {
  vitePlugin: { inspector: true },
  kit: {}
};
`,
      viteConfig
    });
    expect(plan).toMatchObject({ status: 'refused' });
    expect(plan.status === 'refused' && plan.reason).toContain('vitePlugin');
  });

  it('refuses a template literal over several lines', () => {
    const plan = planSvelteConfigMove({
      svelteConfig: `export default {
  kit: {
    csp: { directives: { 'script-src': [\`self
      unsafe-inline\`] } }
  }
};
`,
      viteConfig
    });
    expect(plan).toMatchObject({ status: 'refused' });
  });
});
