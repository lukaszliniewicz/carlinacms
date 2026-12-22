export type CarlinaCmsCodeSplittingGroup = {
  name: 'carlinacms-rich-text-editor';
  test: (moduleId: string) => boolean;
  priority: 100;
};

export function carlinaCmsCodeSplitting(): {
  groups: [CarlinaCmsCodeSplittingGroup];
};

/** Pass to `ssr.noExternal` so the server build holds one ProseMirror copy. */
export const carlinaCmsSsrNoExternal: readonly (string | RegExp)[];

/**
 * SvelteKit's `csrf` option for a site that uses `createSiteHandle`, which
 * applies the cross-site request check itself. Only for such a site: without
 * the site handle its forms would accept submissions from any other site.
 */
export const carlinaCmsCsrf: Readonly<{ trustedOrigins: string[] }>;

/**
 * The Vite plugin a site adds to `vite.config.ts`. It excludes every
 * `@carlinacms/*` dependency from dependency pre-bundling, keeps the
 * ProseMirror runtime in the server build, and removes every CMS package from
 * the server environment's `ssr.external` list, so Vite transforms their
 * TypeScript source instead of asking Node to run it. Vite merges the other
 * lists with the site's own settings.
 */
export function carlinaCms(): {
  name: string;
  config: (config: { root?: string }) => {
    optimizeDeps: {
      exclude: string[];
      rolldownOptions: { plugins: unknown[] };
    };
    ssr: { noExternal: (string | RegExp)[] };
  };
  configEnvironment: (
    name: string,
    config: {
      resolve?: {
        external?: string[] | true;
        noExternal?: string | RegExp | (string | RegExp)[] | true;
      };
    }
  ) => {
    optimizeDeps: {
      exclude: string[];
      rolldownOptions: { plugins: unknown[] };
    };
  };
};
