import { getContext, setContext, type Component } from 'svelte';

/**
 * The edit context the primitives read. Public pages never set it, so this
 * module must stay free of editor code: a primitive imports it, renders its
 * public value when no editor is present, and otherwise renders the control
 * the editor supplies.
 */

/** Page fields a primitive can edit, named as in the page editor profile. */
export type EditablePageField =
  'heading' | 'introduction' | 'eyebrow' | 'body' | 'hero';

export interface EditableItemScope {
  /** The collection field's path within its surface. */
  readonly collection: string;
  /** The item's stable id. */
  readonly id: string;
}

export interface EditableScope {
  readonly surface?: string;
  readonly item?: EditableItemScope;
}

export interface EditableAddress {
  /** A page field, or a field path within `surface`. */
  readonly field: string;
  /** The surface the field belongs to; absent for a page field. */
  readonly surface?: string;
  /** The collection item that encloses the field. */
  readonly item?: EditableItemScope;
}

/** Media as a site renders it. */
export interface EditableMediaValue {
  readonly src?: string;
  readonly alt?: string;
  readonly decorative?: boolean;
  readonly focalX?: number;
  readonly focalY?: number;
  /** The responsive source the server resolved, when it still applies. */
  readonly source?: unknown;
  readonly mediaId?: string;
  /** The page hero's layout. */
  readonly variant?: 'split' | 'overlay';
}

/** A link as a site renders it. */
export interface EditableLinkValue {
  readonly href: string;
  readonly label?: string;
}

export interface EditableControls {
  readonly text: Component<any>;
  readonly richText: Component<any>;
  readonly media: Component<any>;
  readonly link: Component<any>;
  readonly collection: Component<any>;
  readonly collectionAdd: Component<any>;
  readonly visible: Component<any>;
  readonly value: Component<any>;
}

export interface EditableEditor {
  readonly controls: EditableControls;
}

const editorKey = Symbol.for('carlinacms.editable.editor');
const scopeKey = Symbol.for('carlinacms.editable.scope');

export const editableEditor = () =>
  getContext<EditableEditor | undefined>(editorKey);

export const provideEditableEditor = (editor: EditableEditor) =>
  setContext(editorKey, editor);

export const editableScope = (): EditableScope =>
  getContext<EditableScope | undefined>(scopeKey) ?? {};

export const provideEditableScope = (scope: EditableScope) =>
  setContext(scopeKey, scope);

/**
 * A primitive's address: its own surface wins over the enclosing one, and
 * `page` names a page field whatever surface encloses it.
 */
export const editableAddress = (
  field: string,
  surface: string | undefined,
  scope: EditableScope,
  page = false
): EditableAddress => {
  if (page) return { field };
  const ownSurface = surface ?? scope.surface;
  return {
    field,
    ...(ownSurface ? { surface: ownSurface } : {}),
    // An item scope only applies to fields of its own surface.
    ...(scope.item && (!surface || surface === scope.surface)
      ? { item: scope.item }
      : {})
  };
};
