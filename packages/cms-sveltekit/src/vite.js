/**
 * Keep the ProseMirror runtime behind the rich-text editor's dynamic import.
 * Rolldown's automatic chunking can otherwise co-locate it with shared icon
 * modules, making anonymous pages download the editor runtime even though
 * they never execute it.
 */
export function carlinaCmsCodeSplitting() {
  return {
    groups: [
      {
        name: 'carlinacms-rich-text-editor',
        test: (moduleId) => {
          const normalized = moduleId.replaceAll('\\', '/');
          const proseMirrorDependency =
            /\/node_modules\/(?:\.pnpm\/prosemirror-[^/]+\/node_modules\/)?prosemirror-[^/]+\//;
          return proseMirrorDependency.test(normalized);
        },
        priority: 100
      }
    ]
  };
}

/**
 * Bundle the whole ProseMirror runtime into the server build. Vite leaves a
 * dependency external when the site can resolve it and inlines it when it
 * cannot, so a site that declares only some ProseMirror packages ends up
 * with both: a later bundler (adapter-node, for one) then adds a second copy
 * of `prosemirror-model`, and the editor's schema fails on the server with
 * "Schema is missing its top node type". Pass this to `ssr.noExternal`.
 */
export const carlinaCmsSsrNoExternal = Object.freeze([
  /^prosemirror-/,
  'orderedmap',
  'rope-sequence',
  'w3c-keyname'
]);
