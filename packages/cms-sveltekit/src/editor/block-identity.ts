import type { Node as ProseMirrorNode } from 'prosemirror-model';

export function addBlockIdentity(spec: any) {
  const parseDOM = (spec.parseDOM ?? []).map((rule: any) => {
    const getAttrs = rule.getAttrs;
    return {
      ...rule,
      getAttrs(node: HTMLElement) {
        const original = getAttrs ? getAttrs(node) : (rule.attrs ?? {});
        if (original === false) return false;
        return {
          ...(typeof original === 'object' && original ? original : {}),
          blockId: node.getAttribute('data-block-id')
        };
      }
    };
  });
  const toDOM = spec.toDOM;
  return {
    ...spec,
    attrs: { ...(spec.attrs ?? {}), blockId: { default: null } },
    parseDOM,
    toDOM(node: ProseMirrorNode) {
      const output = toDOM(node);
      if (!node.attrs.blockId || !Array.isArray(output)) return output;
      const result = [...output] as any[];
      if (
        result[1] &&
        typeof result[1] === 'object' &&
        !Array.isArray(result[1])
      ) {
        result[1] = { ...result[1], 'data-block-id': node.attrs.blockId };
      } else {
        result.splice(1, 0, { 'data-block-id': node.attrs.blockId });
      }
      return result as any;
    }
  };
}
