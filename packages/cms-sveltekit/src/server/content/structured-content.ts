import {
  validateStructuredContent,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type StructuredContentPayload,
  type StructuredContentValidationOptions
} from '@carlinacms/core/editable-surfaces';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { PageContent } from '@carlinacms/core/content-types';
import { sanitizeRichText } from './sanitize';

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

function sanitizeField(
  field: EditableFieldDefinition,
  values: Record<string, unknown>
) {
  const value = valueAtPath(values, field.path);
  if (field.kind === 'rich-text' && typeof value === 'string') {
    setAtPath(values, field.path, sanitizeRichText(value));
    return;
  }
  if (field.kind !== 'collection' || !Array.isArray(value)) {
    return;
  }
  for (const entry of value) {
    const item = record(entry);
    if (!item) continue;
    for (const itemField of field.fields) {
      sanitizeField(itemField, item);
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
  surfaces: readonly EditableSurfaceDefinition[]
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
      sanitizeField(field, values);
    }
  }
  return cloned as StructuredContentPayload;
}

/**
 * A stored snapshot ready to render: the body and every field the current
 * definitions call rich text pass through the same sanitising a save
 * applies, so a field that changed kind cannot smuggle HTML through.
 */
export function sanitizePageSnapshot(
  snapshot: PageContent,
  surfaces: readonly EditableSurfaceDefinition[] = []
): PageContent {
  return {
    ...snapshot,
    bodyHtml:
      typeof snapshot.bodyHtml === 'string'
        ? sanitizeRichText(snapshot.bodyHtml)
        : snapshot.bodyHtml,
    structuredContent: normalizeStructuredContent(
      snapshot.structuredContent,
      surfaces
    )
  };
}

export function validatePageStructuredContent({
  raw,
  current,
  source,
  registry,
  pageKind,
  mode,
  actorRole
}: {
  raw: unknown;
  current?: unknown;
  source?: unknown;
  registry: Pick<CmsRegistry, 'getEditableSurfacesFor'>;
  pageKind: string;
  mode: StructuredContentValidationOptions['mode'];
  actorRole?: StructuredContentValidationOptions['actorRole'];
}) {
  const surfaces = registry.getEditableSurfacesFor('page', pageKind);
  const payload = normalizeStructuredContent(raw, surfaces);
  const currentPayload = normalizeStructuredContent(current, surfaces);
  const sourcePayload = normalizeStructuredContent(source, surfaces);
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
  return {
    payload,
    surfaces,
    ...validation
  };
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
