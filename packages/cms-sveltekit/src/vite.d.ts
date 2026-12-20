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
 * The Vite plugin a site adds to `vite.config.ts`. It excludes every
 * `@carlinacms/*` dependency from dependency pre-bundling and keeps the
 * ProseMirror runtime in the server build; Vite merges both lists with the
 * site's own settings.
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
  configEnvironment: () => {
    optimizeDeps: {
      exclude: string[];
      rolldownOptions: { plugins: unknown[] };
    };
  };
};
