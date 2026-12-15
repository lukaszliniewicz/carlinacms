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
