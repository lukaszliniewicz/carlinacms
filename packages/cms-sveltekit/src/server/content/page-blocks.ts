import { classifyTopLevelBlock } from '@carlinacms/core/block-classification';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import {
  structuredReferenceValues,
  type EditableWriteRole,
  type StructuredReferenceValue
} from '@carlinacms/core/editable-surfaces';
import { fromJsonColumn } from '../db/json';
import {
  readTagAttributes,
  topLevelElements
} from '@carlinacms/core/block-markup';
import {
  dataBlockMediaReferences as dataBlockValueMediaReferences,
  dataBlockReferenceValues as dataBlockValueReferenceValues,
  isDataBlock,
  isDataBlockElement,
  readDataBlockAttributes,
  validateDataBlockValues,
  type DataBlockValues,
  type PageDataBlockReferenceValue
} from '@carlinacms/core/data-blocks';

export type { PageDataBlockReferenceValue };

export interface PageBlockIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly blockId?: string;
  readonly kind?: string;
  readonly path: string;
  readonly message: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface PageBlocksValidationOptions {
  /** Body HTML that has already passed the rich-text sanitiser. */
  readonly bodyHtml: string;
  readonly registry: Pick<
    CmsRegistry,
    'blocks' | 'getPageEditorProfile' | 'getBlockByKind'
  >;
  readonly pageKind: string;
  readonly mode?: 'draft' | 'publish';
  readonly actorRole?: EditableWriteRole;
  /** Body HTML currently stored for the page, for capability checks. */
  readonly current?: string;
  /**
   * Body HTML of the stored version being brought back, when it is not the
   * current one: its blocks may stay whatever the palette allows now.
   */
  readonly stored?: string;
  /** Body HTML of the source page, for shared fields and collections. */
  readonly source?: string;
  /**
   * The translation's block metadata, which names each block's source block.
   * A block is compared with its source only through this mapping (or a
   * shared block id), so reordering a translation never misaligns them.
   */
  readonly translationBlockState?: Readonly<
    Record<string, { readonly sourceBlockId?: string }>
  >;
}

interface IndexedDataBlock {
  readonly kind: string;
  readonly values?: unknown;
}

function objectValues(value: unknown): DataBlockValues | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as DataBlockValues)
    : undefined;
}

function indexDataBlocks(html: string | undefined) {
  const byId = new Map<string, IndexedDataBlock>();
  if (!html) return byId;
  for (const element of topLevelElements(html)) {
    if (!isDataBlockElement(element.tagName, element.attributes)) continue;
    const instance = readDataBlockAttributes(element.attributes);
    if (instance.blockId) {
      byId.set(instance.blockId, {
        kind: instance.kind,
        values: instance.values
      });
    }
  }
  return byId;
}

function nestedDataBlocks(
  html: string,
  topLevelStarts: ReadonlySet<number>
): readonly {
  readonly kind: string;
  readonly blockId?: string;
  readonly offset: number;
}[] {
  const nested: {
    kind: string;
    blockId?: string;
    offset: number;
  }[] = [];
  for (const match of html.matchAll(/<section\b[^>]*>/gi)) {
    if (topLevelStarts.has(match.index ?? -1)) continue;
    const attributes = readTagAttributes(match[0]);
    if (!isDataBlockElement('section', attributes)) continue;
    const instance = readDataBlockAttributes(attributes);
    nested.push({
      kind: instance.kind,
      ...(instance.blockId ? { blockId: instance.blockId } : {}),
      offset: match.index ?? 0
    });
  }
  return nested;
}

/**
 * Validates the top-level blocks of a page body against the page kind's
 * profile and the registered data blocks.
 */
export function validatePageBlocks({
  bodyHtml,
  registry,
  pageKind,
  mode = 'draft',
  actorRole,
  current,
  stored = current,
  source,
  translationBlockState
}: PageBlocksValidationOptions): {
  readonly valid: boolean;
  readonly issues: readonly PageBlockIssue[];
} {
  const issues: PageBlockIssue[] = [];
  const profile = registry.getPageEditorProfile('page', pageKind);
  const allowedBlocks = profile.allowedBlocks;
  const elements = topLevelElements(bodyHtml);
  const topLevelStarts = new Set(elements.map((element) => element.start));
  const currentBlocks = indexDataBlocks(current);
  const sourceBlocks = indexDataBlocks(source);

  // A page saved before its kind restricted the palette keeps the blocks it
  // already has: each disallowed kind, and each unregistered element, is
  // allowed up to the number the stored body contains.
  const grandfathered = new Map<string, number>();
  if (allowedBlocks && stored) {
    for (const element of topLevelElements(stored)) {
      const kind = classifyTopLevelBlock(element, registry.blocks) ?? '';
      if (kind && allowedBlocks.includes(kind)) continue;
      grandfathered.set(kind, (grandfathered.get(kind) ?? 0) + 1);
    }
  }
  const keepsExisting = (kind: string) => {
    const remaining = grandfathered.get(kind) ?? 0;
    if (remaining <= 0) return false;
    grandfathered.set(kind, remaining - 1);
    return true;
  };

  for (const nested of nestedDataBlocks(bodyHtml, topLevelStarts)) {
    issues.push({
      severity: 'error',
      code: 'data_block_nested',
      ...(nested.blockId ? { blockId: nested.blockId } : {}),
      ...(nested.kind ? { kind: nested.kind } : {}),
      path: nested.blockId
        ? nested.blockId
        : `bodyHtml.nested[${nested.offset}]`,
      message: nested.kind
        ? `Data block "${nested.kind}" must be a top-level block.`
        : 'A data block must be a top-level block.'
    });
  }

  elements.forEach((element, index) => {
    const attributes = element.attributes;
    const blockId = attributes['data-block-id'];
    const fallbackPath = blockId ?? `bodyHtml[${index}]`;
    const kind = classifyTopLevelBlock(element, registry.blocks);

    if (allowedBlocks && !(kind && allowedBlocks.includes(kind))) {
      if (keepsExisting(kind ?? '')) {
        // Already on the page before the restriction.
      } else if (!kind) {
        issues.push({
          severity: 'error',
          code: 'block_not_allowed',
          ...(blockId ? { blockId } : {}),
          path: fallbackPath,
          message: 'This top-level element is not a registered block.'
        });
      } else {
        const definition = registry.getBlockByKind(kind);
        issues.push({
          severity: 'error',
          code: 'block_not_allowed',
          ...(blockId ? { blockId } : {}),
          kind,
          path: fallbackPath,
          message: `${definition?.label ?? kind} is not allowed on this page.`,
          ...(definition ? { params: { label: definition.label } } : {})
        });
      }
    }

    if (!isDataBlockElement(element.tagName, attributes)) return;
    const instance = readDataBlockAttributes(attributes);
    const dataKind = instance.kind;
    const blockPath = blockId ?? `bodyHtml[${index}]`;
    const definition = registry.getBlockByKind(dataKind);
    if (!definition || !isDataBlock(definition)) {
      issues.push({
        severity: 'error',
        code: 'data_block_unknown',
        ...(blockId ? { blockId } : {}),
        ...(dataKind ? { kind: dataKind } : {}),
        path: blockPath,
        message: dataKind
          ? `Data block kind "${dataKind}" is not registered.`
          : 'The data block does not declare its kind.'
      });
      return;
    }
    if (instance.schemaVersion !== definition.schemaVersion) {
      issues.push({
        severity: 'error',
        code: 'data_block_schema_mismatch',
        ...(blockId ? { blockId } : {}),
        kind: definition.kind,
        path: blockPath,
        message: `Data block "${definition.label}" uses schema version ${instance.schemaVersion ?? 'unknown'}; version ${definition.schemaVersion} is required.`,
        params: {
          label: definition.label,
          expected: definition.schemaVersion,
          actual: instance.schemaVersion ?? 'unknown'
        }
      });
      return;
    }
    if (instance.values === undefined) {
      issues.push({
        severity: 'error',
        code: 'data_block_invalid_json',
        ...(blockId ? { blockId } : {}),
        kind: definition.kind,
        path: blockPath,
        message: `Data block "${definition.label}" does not store valid JSON.`,
        params: { label: definition.label }
      });
      return;
    }

    const currentEntry = blockId ? currentBlocks.get(blockId) : undefined;
    const currentValues =
      currentEntry?.kind === definition.kind
        ? objectValues(currentEntry.values)
        : undefined;
    const sourceBlockId = blockId
      ? (translationBlockState?.[blockId]?.sourceBlockId ?? blockId)
      : undefined;
    const sourceEntry = sourceBlockId
      ? sourceBlocks.get(sourceBlockId)
      : undefined;
    const sourceValues =
      sourceEntry?.kind === definition.kind
        ? objectValues(sourceEntry.values)
        : undefined;
    const validation = validateDataBlockValues(definition, instance.values, {
      mode,
      ...(actorRole ? { actorRole } : {}),
      ...(currentValues ? { current: currentValues } : {}),
      ...(sourceValues ? { source: sourceValues } : {})
    });
    for (const issue of validation.issues) {
      issues.push({
        severity: issue.severity,
        code: issue.code,
        ...(blockId ? { blockId } : {}),
        kind: definition.kind,
        path: issue.path ? `${blockPath}.${issue.path}` : blockPath,
        message: issue.message,
        ...(issue.params ? { params: issue.params } : {})
      });
    }
  });

  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues: Object.freeze(issues)
  };
}

export interface PageDataBlockMediaReference {
  readonly mediaId: string;
  readonly blockId?: string;
  readonly kind: string;
  readonly path: string;
  readonly acceptedKinds?: readonly string[];
}

/**
 * Media-library references stored in the values of the body's top-level data
 * blocks. Paths prefix the block ID, like data block validation issues.
 */
export function dataBlockMediaReferences(
  bodyHtml: string,
  registry: Pick<CmsRegistry, 'getBlockByKind'>
): readonly PageDataBlockMediaReference[] {
  const references: PageDataBlockMediaReference[] = [];
  for (const element of topLevelElements(bodyHtml)) {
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
    for (const reference of dataBlockValueMediaReferences(
      definition,
      instance.values
    )) {
      references.push({
        mediaId: reference.mediaId,
        ...(instance.blockId ? { blockId: instance.blockId } : {}),
        kind: definition.kind,
        path: `${prefix}.${reference.path}`,
        ...(reference.acceptedKinds
          ? { acceptedKinds: reference.acceptedKinds }
          : {})
      });
    }
  }
  return Object.freeze(references);
}

/**
 * Structured reference values stored in the values of the body's top-level
 * data blocks. Paths prefix the block ID, like data block validation issues.
 */
export function dataBlockReferenceValues(
  bodyHtml: string,
  registry: Pick<CmsRegistry, 'getBlockByKind'>
): readonly PageDataBlockReferenceValue[] {
  return dataBlockValueReferenceValues(bodyHtml, registry);
}

/**
 * The reference values a stored page already holds, in its sections and its
 * body's data blocks. A write checks only the references it adds, so a target
 * removed since never blocks saving the page that names it.
 */
export function storedPageReferenceValues(
  page: {
    readonly kind: string;
    readonly bodyHtml: string;
    readonly structuredContent: unknown;
  },
  registry: Pick<CmsRegistry, 'getBlockByKind' | 'getEditableSurfacesFor'>
): readonly StructuredReferenceValue[] {
  const payload = fromJsonColumn<unknown>(page.structuredContent);
  return [
    ...structuredReferenceValues(
      payload && typeof payload === 'object'
        ? (payload as Parameters<typeof structuredReferenceValues>[0])
        : undefined,
      registry.getEditableSurfacesFor('page', page.kind)
    ),
    ...dataBlockReferenceValues(page.bodyHtml, registry)
  ].map((entry) => entry.value);
}
