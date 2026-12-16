import type {
  BlockDefinition,
  BlockMediaRoleDefinition,
  BlockPaletteCategory,
  CmsRegistry
} from './cms-registry';
import {
  isStructuredReferenceValue,
  normalizeEditableFieldDefinition,
  normalizeReferenceValue,
  validateStructuredContent,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition,
  type EditableWriteRole,
  type StructuredContentValidationIssue,
  type StructuredReferenceValue
} from './editable-surfaces';
import {
  classNames,
  escapeHtmlAttribute,
  topLevelElements,
  type TopLevelElement
} from './block-markup';

/**
 * Data blocks: registered blocks whose content is a value object described by
 * a field schema in the editable-surface field kinds. Page HTML stores one as
 * an empty SECTION carrying its kind, schema version and values as JSON:
 *
 *   <section class="data-content-block content-block-{kind}"
 *     data-content-block="{kind}" data-block-schema="{version}"
 *     data-block-data="{escaped JSON}" data-block-id="{id}"></section>
 *
 * Editors change the values through a form generated from the fields, the
 * server validates them against the same fields, and the public page renders
 * them with the site component that the block's renderer adapter names.
 */

export const DATA_BLOCK_CLASS = 'data-content-block';
/** The editor adapter of every data block: the generated field form. */
export const DATA_BLOCK_EDITOR_ADAPTER = 'data-block.form';
/** The content type a data block's synthetic surface applies to. */
const dataBlockContentType = 'data-block';

export type DataBlockDefinition = BlockDefinition & {
  readonly fields: readonly EditableFieldDefinition[];
};

export type DataBlockValues = Readonly<Record<string, unknown>>;

export interface DataBlockInput {
  readonly id: string;
  readonly moduleId: string;
  /** Persisted kind; lower-case words joined by hyphens. */
  readonly kind: string;
  readonly schemaVersion: number;
  readonly label: string;
  /** The label in other interface languages, by code. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly description: string;
  /** Palette group; defaults to Feature. */
  readonly category?: Exclude<BlockPaletteCategory, 'Managed'>;
  /** Editor-only palette identifier; defaults to the kind in camel case. */
  readonly paletteKind?: string;
  readonly fields: readonly EditableFieldDefinition[];
  /** The renderer adapter, which the site maps to its public component. */
  readonly renderer: string;
  readonly agentGuidance: string;
  readonly translationGuidance?: string;
  readonly constraints?: readonly string[];
}

const camelCase = (kind: string) =>
  kind.replace(/-([a-z0-9])/g, (_match, letter: string) =>
    letter.toUpperCase()
  );

function recordInput(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function localizedPaths(fields: readonly EditableFieldDefinition[]) {
  const paths: string[] = [];
  for (const field of fields) {
    if (field.kind === 'collection') {
      for (const item of field.fields) {
        if (item.localization === 'localized') {
          paths.push(`${field.path}.*.${item.path}`);
        }
      }
    } else if (field.localization === 'localized') {
      paths.push(field.path);
    }
  }
  return paths;
}

function mediaRoles(
  fields: readonly EditableFieldDefinition[]
): BlockMediaRoleDefinition[] {
  const role = (
    path: string,
    acceptedKinds: BlockMediaRoleDefinition['acceptedKinds'] | undefined
  ): BlockMediaRoleDefinition => ({
    path: `${path}.mediaId`,
    role: 'content',
    acceptedKinds: acceptedKinds?.length ? acceptedKinds : ['image'],
    altPath: `${path}.alt`,
    focalPoint: true
  });
  const roles: BlockMediaRoleDefinition[] = [];
  for (const field of fields) {
    if (field.kind === 'media')
      roles.push(role(field.path, field.acceptedKinds));
    if (field.kind === 'collection') {
      for (const item of field.fields) {
        if (item.kind === 'media') {
          roles.push(role(`${field.path}.*.${item.path}`, item.acceptedKinds));
        }
      }
    }
  }
  return roles;
}

/** Builds the registry definition of a data block from its field schema. */
export function defineDataBlock(input: DataBlockInput): DataBlockDefinition {
  const fields = input.fields.map((field) =>
    normalizeEditableFieldDefinition(field)
  );
  const hasCollection = fields.some((field) => field.kind === 'collection');
  return {
    id: input.id,
    moduleId: input.moduleId,
    kind: input.kind,
    schemaVersion: input.schemaVersion,
    label: input.label,
    ...(input.labels ? { labels: input.labels } : {}),
    description: input.description,
    managed: false,
    palette: {
      kind: input.paletteKind ?? camelCase(input.kind),
      category: input.category ?? 'Feature'
    },
    localizedFields: localizedPaths(fields),
    mediaRoles: mediaRoles(fields),
    structuralCapabilities: {
      insert: true,
      remove: true,
      reorder: true,
      duplicate: true,
      children: hasCollection ? 'collection' : 'none'
    },
    adapters: { renderer: input.renderer, editor: DATA_BLOCK_EDITOR_ADAPTER },
    authoring: {
      configurable: true,
      fields: Object.fromEntries(
        fields.map((field) => [
          field.path,
          field.agentGuidance ?? field.description ?? field.label
        ])
      ),
      constraints: [
        `Store the values as JSON in data-block-data on one empty SECTION with class "${DATA_BLOCK_CLASS} content-block-${input.kind}", data-content-block="${input.kind}" and data-block-schema="${input.schemaVersion}".`,
        'Keep the data-block-id stable across edits.',
        ...(input.constraints ?? [])
      ],
      workflow: [
        'Read the field schema from {list_block_types}.',
        'Validate the page before saving.'
      ]
    },
    ...(input.translationGuidance
      ? { translationGuidance: input.translationGuidance }
      : {}),
    agentGuidance: input.agentGuidance,
    fields
  };
}

export function isDataBlock(
  block: BlockDefinition
): block is DataBlockDefinition {
  return Array.isArray(block.fields);
}

export function isDataBlockElement(
  tagName: string,
  attributes: Readonly<Record<string, string>>
): boolean {
  return (
    tagName.toLowerCase() === 'section' &&
    classNames(attributes).includes(DATA_BLOCK_CLASS)
  );
}

export interface DataBlockInstance {
  readonly kind: string;
  /** Undefined when the stored version is missing or not a positive integer. */
  readonly schemaVersion: number | undefined;
  /** Undefined when the stored JSON is missing or does not parse. */
  readonly values: unknown;
  readonly blockId?: string;
}

/** Reads a data block from the decoded attributes of its SECTION. */
export function readDataBlockAttributes(
  attributes: Readonly<Record<string, string | undefined>>
): DataBlockInstance {
  const version = Number(attributes['data-block-schema']);
  let values: unknown;
  try {
    values = JSON.parse(attributes['data-block-data'] ?? '');
  } catch {
    values = undefined;
  }
  return {
    kind: attributes['data-content-block'] ?? '',
    schemaVersion:
      Number.isInteger(version) && version > 0 ? version : undefined,
    values,
    ...(attributes['data-block-id']
      ? { blockId: attributes['data-block-id'] }
      : {})
  };
}

export function serializeDataBlock(block: {
  readonly kind: string;
  readonly schemaVersion: number;
  readonly values: DataBlockValues;
  readonly blockId?: string;
}): string {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(block.kind)) {
    throw new Error(`Invalid data block kind "${block.kind}".`);
  }
  const id = block.blockId
    ? ` data-block-id="${escapeHtmlAttribute(block.blockId)}"`
    : '';
  return `<section class="${DATA_BLOCK_CLASS} content-block-${block.kind}" data-content-block="${block.kind}" data-block-schema="${block.schemaVersion}" data-block-data="${escapeHtmlAttribute(JSON.stringify(block.values))}"${id}></section>`;
}

export type DataBlockSegment =
  | { readonly type: 'html'; readonly html: string }
  | {
      readonly type: 'block';
      readonly block: DataBlockInstance;
      readonly element: TopLevelElement;
    };

/**
 * Splits page HTML into runs of ordinary HTML and the top-level data blocks
 * between them, in document order. Data blocks nested inside other elements
 * are left in the HTML; validation rejects them.
 */
export function splitDataBlocks(html: string): readonly DataBlockSegment[] {
  const segments: DataBlockSegment[] = [];
  let cursor = 0;
  for (const element of topLevelElements(html)) {
    if (!isDataBlockElement(element.tagName, element.attributes)) continue;
    if (element.start > cursor) {
      segments.push({ type: 'html', html: html.slice(cursor, element.start) });
    }
    segments.push({
      type: 'block',
      block: readDataBlockAttributes(element.attributes),
      element
    });
    cursor = element.end;
  }
  if (cursor < html.length) {
    segments.push({ type: 'html', html: html.slice(cursor) });
  }
  return Object.freeze(segments);
}

export function dataBlocksIn(html: string): readonly DataBlockInstance[] {
  return splitDataBlocks(html).flatMap((segment) =>
    segment.type === 'block' ? [segment.block] : []
  );
}

function dataBlockSurface(
  definition: DataBlockDefinition
): EditableSurfaceDefinition {
  return {
    id: definition.id,
    moduleId: definition.moduleId,
    schemaVersion: definition.schemaVersion,
    label: definition.label,
    description: definition.description,
    appliesTo: { contentTypeId: dataBlockContentType },
    fields: definition.fields
  };
}

export interface DataBlockValidationOptions {
  readonly mode?: 'draft' | 'publish';
  readonly actorRole?: EditableWriteRole;
  /** The block's values before this edit, for count and order capabilities. */
  readonly current?: DataBlockValues;
  /** The source-language values, for shared fields and collection alignment. */
  readonly source?: DataBlockValues;
}

/**
 * Validates a data block's values against its field schema with the
 * editable-surface validator. Issue paths are field paths within the block.
 */
export function validateDataBlockValues(
  definition: DataBlockDefinition,
  values: unknown,
  options: DataBlockValidationOptions = {}
): {
  readonly valid: boolean;
  readonly issues: readonly StructuredContentValidationIssue[];
} {
  const surface = dataBlockSurface(definition);
  const payload = (content: unknown) => ({
    formatVersion: 1 as const,
    surfaces: {
      [definition.id]: {
        schemaVersion: definition.schemaVersion,
        values: content as Record<string, unknown>
      }
    }
  });
  const result = validateStructuredContent(payload(values ?? {}), [surface], {
    contentTypeId: dataBlockContentType,
    mode: options.mode,
    actorRole: options.actorRole,
    ...(options.current ? { current: payload(options.current) } : {}),
    ...(options.source ? { source: payload(options.source) } : {})
  });
  const prefix = `structuredContent.surfaces.${definition.id}`;
  const fieldPrefix = `${definition.id}.`;
  const fieldPath = (path: string) =>
    path.startsWith(`${prefix}.values.`)
      ? path.slice(prefix.length + '.values.'.length)
      : path.startsWith(fieldPrefix)
        ? path.slice(fieldPrefix.length)
        : path === prefix || path === definition.id
          ? ''
          : path;
  // The surface validator names a collection item's fields by item id and
  // the item itself by position; a block's form addresses both by position.
  const root = recordInput(values);
  const itemPositions = new Map<string, string>();
  for (const field of definition.fields) {
    const entries = root?.[field.path];
    if (field.kind !== 'collection' || !Array.isArray(entries)) continue;
    entries.forEach((entry, index) => {
      const id = recordInput(entry)?.id;
      if (typeof id === 'string') {
        itemPositions.set(`${field.path}[${id}]`, `${field.path}[${index}]`);
      }
    });
  }
  const positional = (path: string) => {
    const match = /^([^[]+\[[^\]]+\])(.*)$/u.exec(path);
    const position = match ? itemPositions.get(match[1]) : undefined;
    return position ? `${position}${match![2]}` : path;
  };
  let issues = result.issues.map((issue) => ({
    ...issue,
    path: positional(fieldPath(issue.path))
  }));
  if (options.mode !== 'publish') {
    issues = issues.filter((issue) => issue.code !== 'required_field_missing');
  } else {
    const addMissingRequired = (
      fields: readonly EditableFieldDefinition[],
      container: Record<string, unknown>,
      pathPrefix: string
    ) => {
      for (const field of fields) {
        if (field.kind === 'collection') {
          const entries = container[field.path];
          if (entries === undefined || entries === null) {
            if (field.required && field.localization !== 'code-owned') {
              issues.push({
                severity: 'error',
                code: 'required_field_missing',
                path: `${pathPrefix}${field.path}`,
                message: `${field.label} is required.`,
                params: { label: field.label }
              });
            }
          } else if (Array.isArray(entries)) {
            // Items are addressed by position, as the surface validator does.
            entries.forEach((entry, index) => {
              const item = recordInput(entry);
              if (!item || typeof item.id !== 'string') return;
              addMissingRequired(
                field.fields,
                item,
                `${pathPrefix}${field.path}[${index}].`
              );
            });
          }
          continue;
        }
        if (!field.required || field.localization === 'code-owned') continue;
        const value = container[field.path];
        if (
          value === undefined ||
          value === null ||
          (field.kind === 'text' && value === '')
        ) {
          issues.push({
            severity: 'error',
            code: 'required_field_missing',
            path: `${pathPrefix}${field.path}`,
            message: `${field.label} is required.`,
            params: { label: field.label }
          });
        }
      }
    };
    if (root) {
      addMissingRequired(definition.fields, root, '');
    }
  }
  const seen = new Set<string>();
  issues = issues.filter((issue) => {
    const key = `${issue.code}\u0000${issue.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (values === null || typeof values !== 'object' || Array.isArray(values)) {
    issues.unshift({
      severity: 'error',
      code: 'invalid_data_block_values',
      path: '',
      message: `${definition.label} needs an object of field values.`,
      params: { label: definition.label }
    });
  }
  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues: Object.freeze(issues)
  };
}

/** The values a newly inserted block starts with, before the editor fills it. */
export function initialDataBlockValues(
  definition: DataBlockDefinition
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of definition.fields) {
    if (field.localization === 'code-owned' || !field.capabilities.value) {
      continue;
    }
    if (field.kind === 'text') values[field.path] = '';
    if (field.kind === 'boolean') values[field.path] = false;
    if (field.kind === 'enum' && field.options[0]) {
      values[field.path] = field.options[0].value;
    }
    if (field.kind === 'reference') values[field.path] = null;
    if (field.kind === 'collection') values[field.path] = [];
  }
  return values;
}

export interface DataBlockReferenceValue {
  readonly path: string;
  readonly value: StructuredReferenceValue;
}

export interface PageDataBlockReferenceValue extends DataBlockReferenceValue {
  readonly blockId?: string;
  readonly kind: string;
}

/**
 * The reference values a block's values carry, with field paths inside the
 * block (collection items are addressed by position, as in the block form).
 */
export function dataBlockReferenceValues(
  definition: DataBlockDefinition,
  values: unknown
): readonly DataBlockReferenceValue[];
/**
 * Reference values stored in the values of the body's top-level data blocks.
 * Paths prefix the block ID, like data block validation issues.
 */
export function dataBlockReferenceValues(
  bodyHtml: string,
  registry: Pick<CmsRegistry, 'getBlockByKind'>
): readonly PageDataBlockReferenceValue[];
export function dataBlockReferenceValues(
  first: DataBlockDefinition | string,
  second: unknown
): readonly (DataBlockReferenceValue | PageDataBlockReferenceValue)[] {
  if (typeof first === 'string') {
    const registry = second as Pick<CmsRegistry, 'getBlockByKind'>;
    const references: PageDataBlockReferenceValue[] = [];
    for (const element of topLevelElements(first)) {
      if (!isDataBlockElement(element.tagName, element.attributes)) continue;
      const instance = readDataBlockAttributes(element.attributes);
      const definition = registry.getBlockByKind(instance.kind);
      if (
        !definition ||
        !isDataBlock(definition) ||
        instance.schemaVersion !== definition.schemaVersion ||
        instance.values === undefined
      ) {
        continue;
      }
      const prefix = instance.blockId ?? definition.kind;
      for (const reference of dataBlockReferenceValues(
        definition,
        instance.values
      )) {
        references.push({
          ...reference,
          ...(instance.blockId ? { blockId: instance.blockId } : {}),
          kind: definition.kind,
          path: `${prefix}.${reference.path}`
        });
      }
    }
    return Object.freeze(references);
  }
  const definition = first;
  const references: DataBlockReferenceValue[] = [];
  const record = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  const root = record(second);
  if (!root) return references;
  const visit = (
    fields: readonly EditableFieldDefinition[],
    container: Record<string, unknown>,
    prefix: string
  ) => {
    for (const field of fields) {
      const value = container[field.path];
      if (field.kind === 'reference') {
        const normalized = normalizeReferenceValue(value);
        if (normalized && isStructuredReferenceValue(normalized)) {
          references.push({
            path: `${prefix}${field.path}`,
            value: normalized
          });
        }
      }
      if (field.kind === 'collection' && Array.isArray(value)) {
        value.forEach((item, index) => {
          const entry = record(item);
          if (entry) {
            visit(field.fields, entry, `${prefix}${field.path}.${index}.`);
          }
        });
      }
    }
  };
  visit(definition.fields, root, '');
  return Object.freeze(references);
}

/** The media IDs a block's values refer to, with the kinds each field accepts. */
export function dataBlockMediaReferences(
  definition: DataBlockDefinition,
  values: unknown
): readonly {
  readonly mediaId: string;
  readonly path: string;
  readonly acceptedKinds?: readonly string[];
}[] {
  const references: {
    mediaId: string;
    path: string;
    acceptedKinds?: readonly string[];
  }[] = [];
  const record = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  const root = record(values);
  if (!root) return references;
  const visit = (
    fields: readonly EditableFieldDefinition[],
    container: Record<string, unknown>,
    prefix: string
  ) => {
    for (const field of fields) {
      const value = container[field.path];
      if (field.kind === 'media') {
        const media = record(value);
        if (typeof media?.mediaId === 'string' && media.mediaId) {
          references.push({
            mediaId: media.mediaId,
            path: `${prefix}${field.path}`,
            acceptedKinds: field.acceptedKinds?.length
              ? field.acceptedKinds
              : ['image']
          });
        }
      }
      if (field.kind === 'collection' && Array.isArray(value)) {
        value.forEach((item, index) => {
          const entry = record(item);
          if (entry) {
            visit(field.fields, entry, `${prefix}${field.path}.${index}.`);
          }
        });
      }
    }
  };
  visit(definition.fields, root, '');
  return Object.freeze(references);
}
