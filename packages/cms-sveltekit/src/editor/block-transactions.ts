import type { Node as ProseMirrorNode } from 'prosemirror-model';
import {
  NodeSelection,
  type EditorState,
  type Transaction
} from 'prosemirror-state';

export type TopLevelBlock = {
  node: ProseMirrorNode;
  offset: number;
  index: number;
};

export function topLevelBlockAt(
  doc: ProseMirrorNode,
  requestedIndex: number
): TopLevelBlock | null {
  if (requestedIndex < 0 || requestedIndex >= doc.childCount) return null;
  let offset = 0;
  for (let index = 0; index < doc.childCount; index += 1) {
    const node = doc.child(index);
    if (index === requestedIndex) return { node, offset, index };
    offset += node.nodeSize;
  }
  return null;
}

export function insertionPoint(
  doc: ProseMirrorNode,
  index: number,
  side: 'above' | 'below'
): number | null {
  const block = topLevelBlockAt(doc, index);
  if (!block) return null;
  return side === 'above' ? block.offset : block.offset + block.node.nodeSize;
}

export function moveTopLevelBlock(
  state: EditorState,
  index: number,
  direction: -1 | 1
): { transaction: Transaction; index: number } | null {
  const current = topLevelBlockAt(state.doc, index);
  const targetIndex = index + direction;
  if (!current || targetIndex < 0 || targetIndex >= state.doc.childCount)
    return null;
  const adjacent = state.doc.child(targetIndex);
  const nextOffset =
    direction < 0
      ? current.offset - adjacent.nodeSize
      : current.offset + adjacent.nodeSize;
  let transaction = state.tr
    .delete(current.offset, current.offset + current.node.nodeSize)
    .insert(nextOffset, current.node);
  transaction = transaction.setSelection(
    NodeSelection.create(transaction.doc, nextOffset)
  );
  return { transaction, index: targetIndex };
}

export function moveTopLevelBlockTo(
  state: EditorState,
  fromIndex: number,
  toIndex: number
): { transaction: Transaction; index: number } | null {
  const current = topLevelBlockAt(state.doc, fromIndex);
  const target = topLevelBlockAt(state.doc, toIndex);
  if (!current || !target || fromIndex === toIndex) return null;
  const insertAt =
    fromIndex < toIndex
      ? target.offset + target.node.nodeSize - current.node.nodeSize
      : target.offset;
  let transaction = state.tr
    .delete(current.offset, current.offset + current.node.nodeSize)
    .insert(insertAt, current.node);
  transaction = transaction.setSelection(
    NodeSelection.create(transaction.doc, insertAt)
  );
  return { transaction, index: toIndex };
}

export function duplicateTopLevelBlock(
  state: EditorState,
  index: number
): { transaction: Transaction; index: number } | null {
  const current = topLevelBlockAt(state.doc, index);
  if (!current) return null;
  const insertAt = current.offset + current.node.nodeSize;
  const copy = current.node.copy(current.node.content);
  let transaction = state.tr.insert(insertAt, copy);
  transaction = transaction.setSelection(
    NodeSelection.create(transaction.doc, insertAt)
  );
  return { transaction, index: index + 1 };
}
