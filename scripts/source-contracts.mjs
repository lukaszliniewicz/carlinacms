import ts from 'typescript';

/**
 * Compare code tokens while preserving quoted and template literal contents.
 * @param {string} source
 * @returns {string}
 */
export function compactCode(source) {
  const parsed = ts.createSourceFile(
    'contract.ts',
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const tokens = [];
  /** @param {import('typescript').Node} node */
  const visit = (node) => {
    const children = node.getChildren(parsed);
    if (children.length) children.forEach(visit);
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken) {
      const text = node.getText(parsed);
      if (text) tokens.push(text);
    }
  };
  visit(parsed);
  return tokens.join(' ');
}
