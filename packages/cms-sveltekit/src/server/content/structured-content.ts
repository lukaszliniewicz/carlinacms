import { isDeepStrictEqual } from 'node:util';
import {
  normalizeReferenceValue,
  structuredReferenceValues,
  validateStructuredContent,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type StructuredContentPayload,
  type StructuredContentValidationIssue,
  type StructuredContentValidationOptions
} from '@carlinacms/core/editable-surfaces';

export { structuredReferenceValues };
import {
  blockKindsIn,
  classifyTopLevelBlock
} from '@carlinacms/core/block-classification';
import {
  readTagAttributes,
  topLevelElements
} from '@carlinacms/core/block-markup';
import {
  DATA_BLOCK_CLASS,
  isDataBlockElement
} from '@carlinacms/core/data-blocks';
import type {
  BlockDefinition,
  CmsRegistry
} from '@carlinacms/core/cms-registry';
import type { PageContent } from '@carlinacms/core/content-types';
import { sanitizeRichText, sanitizeStoredRichText } from './sanitize';
import {
  cleanSubmittedRichText,
  markupWarnings,
  type MarkupWarning
} from './removed-markup';

export interface StructuredMediaReference {
  readonly mediaId: string;
  readonly path: string;
  readonly acceptedKinds?: readonly (
    'image' | 'video' | 'audio' | 'document'
  )[];
}

const emptyPayload = (): StructuredContentPayload => ({
  formatVersion: 1,
  surfaces: {}
});

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function valueAtPath(value: Record<string, unknown>, path: string) {
  let current: unknown = value;
  for (const segment of path.split('.')) {
    const object = record(current);
    if (!object) return undefined;
    current = object[segment];
  }
  return current;
}

function setAtPath(
  value: Record<string, unknown>,
  path: string,
  next: unknown
) {
  const segments = path.split('.');
  const last = segments.pop()!;
  let current = value;
  for (const segment of segments) {
    const child = record(current[segment]);
    if (child) {
      current = child;
    } else {
      const created: Record<string, unknown> = {};
      current[segment] = created;
      current = created;
    }
  }
  current[last] = next;
}

/**
 * Cleans one rich-text value. `path` holds the surface's id, the field's path
 * and, inside a collection, the item's id and field: dots are allowed in each.
 */
type RichTextCleaner = (
  html: string,
  path: readonly string[],
  field: EditableFieldDefinition
) => string;

function sanitizeField(
  field: EditableFieldDefinition,
  values: Record<string, unknown>,
  container: readonly string[],
  clean: RichTextCleaner
) {
  const value = valueAtPath(values, field.path);
  const path = [...container, field.path];
  if (field.kind === 'rich-text' && typeof value === 'string') {
    setAtPath(values, field.path, clean(value, path, field));
    return;
  }
  if (field.kind === 'reference') {
    const normalized = normalizeReferenceValue(value);
    if (normalized) setAtPath(values, field.path, normalized);
    return;
  }
  if (field.kind !== 'collection' || !Array.isArray(value)) {
    return;
  }
  for (const entry of value) {
    const item = record(entry);
    if (!item) continue;
    for (const itemField of field.fields) {
      sanitizeField(itemField, item, [...path, String(item.id)], clean);
    }
  }
}

function clonedPayload(raw: unknown): unknown {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string') {
    if (!raw.trim()) return undefined;
    try {
      raw = JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  try {
    return structuredClone(raw);
  } catch {
    return raw;
  }
}

export function normalizeStructuredContent(
  raw: unknown,
  surfaces: readonly EditableSurfaceDefinition[],
  clean: RichTextCleaner = sanitizeRichText
): StructuredContentPayload | undefined {
  const cloned = clonedPayload(raw);
  if (cloned === undefined) return undefined;
  const root = record(cloned);
  const contentSurfaces = record(root?.surfaces);
  if (!root || !contentSurfaces) {
    return cloned as StructuredContentPayload;
  }

  const definitions = new Map(surfaces.map((surface) => [surface.id, surface]));
  for (const [surfaceId, value] of Object.entries(contentSurfaces)) {
    const definition = definitions.get(surfaceId);
    const content = record(value);
    const values = record(content?.values);
    if (!definition || !values) continue;
    for (const field of definition.fields) {
      sanitizeField(field, values, [surfaceId], clean);
    }
  }
  return cloned as StructuredContentPayload;
}

/**
 * Whether two payloads differ in content. A page without sections holds null
 * in its row and nothing in its snapshot, and MySQL returns object keys in an
 * order of its own, so serialised payloads do not compare.
 */
export function structuredContentChanged(
  before: unknown,
  after: unknown
): boolean {
  return !isDeepStrictEqual(before ?? null, after ?? null);
}

/**
 * A stored snapshot ready to render: the body and every field the current
 * definitions call rich text pass through the sanitising that restoring the
 * snapshot applies, so a field that changed kind cannot smuggle HTML through.
 */
export function sanitizePageSnapshot(
  snapshot: PageContent,
  surfaces: readonly EditableSurfaceDefinition[] = []
): PageContent {
  return {
    ...snapshot,
    bodyHtml:
      typeof snapshot.bodyHtml === 'string'
        ? sanitizeStoredRichText(snapshot.bodyHtml)
        : snapshot.bodyHtml,
    structuredContent: normalizeStructuredContent(
      snapshot.structuredContent,
      surfaces,
      sanitizeStoredRichText
    )
  };
}

/**
 * Data blocks live in the page body, where their values are validated and
 * their media tracked; a rich-text field may not carry one at any depth.
 */
function richTextDataBlockIssues(
  field: EditableFieldDefinition,
  value: unknown,
  path: string
): StructuredContentValidationIssue[] {
  if (typeof value !== 'string' || !value.includes(DATA_BLOCK_CLASS)) {
    return [];
  }
  const count = [...value.matchAll(/<section\b[^>]*>/gi)].filter((match) =>
    isDataBlockElement('section', readTagAttributes(match[0]))
  ).length;
  return Array.from({ length: count }, () => ({
    severity: 'error' as const,
    code: 'data_block_not_supported',
    path,
    message: `${field.label} cannot hold data blocks; place them in the page body.`,
    params: { label: field.label }
  }));
}

function richTextAllowedBlockIssues(
  field: EditableFieldDefinition,
  value: unknown,
  path: string,
  blocks: readonly BlockDefinition[]
): StructuredContentValidationIssue[] {
  if (
    field.kind !== 'rich-text' ||
    field.allowedBlocks === undefined ||
    typeof value !== 'string'
  ) {
    return [];
  }
  const allowedBlocks = field.allowedBlocks;
  const elements = topLevelElements(value);
  const kinds = blockKindsIn(value, blocks);
  if (
    kinds.length === elements.length &&
    kinds.every((kind) => allowedBlocks.includes(kind))
  ) {
    return [];
  }
  const disallowed = elements
    .map((element) => classifyTopLevelBlock(element, blocks))
    .filter((kind) => !kind || !allowedBlocks.includes(kind));
  return disallowed.map((kind) => ({
    severity: 'error' as const,
    code: 'block_not_allowed',
    path,
    message: kind
      ? `${field.label} does not allow "${kind}" blocks.`
      : `${field.label} contains an unregistered top-level element.`,
    params: { label: field.label }
  }));
}

/**
 * Rich-text checks the shared validator leaves to the engine: data blocks
 * that do not belong in a field and blocks a field does not allow. Issue
 * paths are anchored on the payload, as `validateStructuredContent` anchors
 * its own.
 */
export function richTextSurfaceIssues(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[],
  blocks: readonly BlockDefinition[]
): StructuredContentValidationIssue[] {
  if (!payload) return [];
  const issues: StructuredContentValidationIssue[] = [];
  for (const surface of surfaces) {
    const content = payload.surfaces[surface.id];
    if (!content) continue;
    const visit = (
      fields: readonly EditableFieldDefinition[],
      container: Record<string, unknown>,
      base: string
    ) => {
      for (const field of fields) {
        const value = valueAtPath(container, field.path);
        const path = `${base}.${field.path}`;
        if (field.kind === 'rich-text') {
          issues.push(
            ...richTextDataBlockIssues(field, value, path),
            ...richTextAllowedBlockIssues(field, value, path, blocks)
          );
        } else if (field.kind === 'collection' && Array.isArray(value)) {
          for (const entry of value) {
            const item = record(entry);
            if (item && typeof item.id === 'string') {
              visit(field.fields, item, `${path}[${item.id}]`);
            }
          }
        }
      }
    };
    visit(
      surface.fields,
      content.values as Record<string, unknown>,
      `structuredContent.surfaces.${surface.id}.values`
    );
  }
  return issues;
}

export function validatePageStructuredContent({
  raw,
  current,
  source,
  stored = current,
  registry,
  pageKind,
  mode,
  actorRole
}: {
  raw: unknown;
  current?: unknown;
  source?: unknown;
  /** Content whose layout may stay: the current one unless named. */
  stored?: unknown;
  registry: Pick<CmsRegistry, 'getEditableSurfacesFor' | 'blocks'>;
  pageKind: string;
  mode: StructuredContentValidationOptions['mode'];
  actorRole?: StructuredContentValidationOptions['actorRole'];
}) {
  const surfaces = registry.getEditableSurfacesFor('page', pageKind);
  const storedRichText = new Map<string, string>();
  normalizeStructuredContent(stored, surfaces, (html, path) => {
    storedRichText.set(JSON.stringify(path), html);
    return html;
  });
  const removedMarkup: MarkupWarning[] = [];
  const payload = normalizeStructuredContent(
    raw,
    surfaces,
    (html, path, field) => {
      const cleaned = cleanSubmittedRichText(
        html,
        storedRichText.get(JSON.stringify(path))
      );
      removedMarkup.push(...markupWarnings(cleaned.removed, field.label));
      return cleaned.html;
    }
  );
  const currentPayload = normalizeStructuredContent(
    current,
    surfaces,
    sanitizeStoredRichText
  );
  const sourcePayload = normalizeStructuredContent(
    source,
    surfaces,
    sanitizeStoredRichText
  );
  const validation = validateStructuredContent(
    payload ?? emptyPayload(),
    surfaces,
    {
      contentTypeId: 'page',
      pageKind,
      mode,
      actorRole,
      current: currentPayload,
      source: sourcePayload
    }
  );
  const blockIssues = richTextSurfaceIssues(payload, surfaces, registry.blocks);
  const issues = Object.freeze([...validation.issues, ...blockIssues]);
  return {
    payload,
    surfaces,
    valid: validation.valid && !blocksHaveErrors(blockIssues),
    issues,
    /** Markup the clean-up took out of rich-text fields. */
    removedMarkup
  };
}

function blocksHaveErrors(issues: readonly StructuredContentValidationIssue[]) {
  return issues.some((issue) => issue.severity === 'error');
}

function visitFields(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[],
  visitor: (
    field: EditableFieldDefinition,
    value: unknown,
    path: string,
    visible: boolean
  ) => void
) {
  if (!payload) return;
  for (const surface of surfaces) {
    const content = payload.surfaces[surface.id];
    if (!content) continue;
    for (const field of surface.fields) {
      const value = valueAtPath(
        content.values as Record<string, unknown>,
        field.path
      );
      const path = `${surface.id}.${field.path}`;
      const visible = content.visibility?.[field.path] !== false;
      visitor(field, value, path, visible);
      if (field.kind !== 'collection' || !Array.isArray(value)) {
        continue;
      }
      for (const entry of value) {
        const item = record(entry);
        if (!item || typeof item.id !== 'string') continue;
        for (const itemField of field.fields) {
          visitor(
            itemField,
            valueAtPath(item, itemField.path),
            `${path}[${item.id}].${itemField.path}`,
            visible &&
              content.visibility?.[
                `${field.path}.${item.id}.${itemField.path}`
              ] !== false
          );
        }
      }
    }
  }
}

export function structuredMediaReferences(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[]
): readonly StructuredMediaReference[] {
  const references: StructuredMediaReference[] = [];
  visitFields(payload, surfaces, (field, value, path) => {
    if (field.kind !== 'media') return;
    const media = record(value);
    if (typeof media?.mediaId !== 'string') return;
    references.push({
      mediaId: media.mediaId,
      path,
      acceptedKinds: field.acceptedKinds
    });
  });
  return Object.freeze(references);
}

export function structuredLinks(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[]
) {
  const links: Array<{ href: string; path: string }> = [];
  visitFields(payload, surfaces, (field, value, path) => {
    if (field.kind === 'link') {
      const link = record(value);
      if (typeof link?.href === 'string') {
        links.push({ href: link.href, path });
      }
    }
    if (field.kind === 'rich-text' && typeof value === 'string') {
      for (const match of value.matchAll(/href="([^"]+)"/g)) {
        links.push({ href: match[1], path });
      }
    }
  });
  return Object.freeze(links);
}

export function structuredPlainText(
  payload: StructuredContentPayload | undefined,
  surfaces: readonly EditableSurfaceDefinition[]
) {
  const values: string[] = [];
  visitFields(payload, surfaces, (field, value, _path, visible) => {
    if (!visible || field.permissions.read !== 'public') return;
    if (field.kind === 'text' && typeof value === 'string') {
      values.push(value);
    } else if (field.kind === 'rich-text' && typeof value === 'string') {
      values.push(
        value
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      );
    } else if (field.kind === 'link') {
      const link = record(value);
      if (typeof link?.label === 'string') values.push(link.label);
    }
  });
  return values.filter(Boolean).join(' ');
}

export function mediaKind(mimeType: string) {
  if (mimeType.startsWith('image/')) return 'image' as const;
  if (mimeType.startsWith('video/')) return 'video' as const;
  if (mimeType.startsWith('audio/')) return 'audio' as const;
  return 'document' as const;
}
