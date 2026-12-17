import { createHash } from 'node:crypto';
import type {
  TranslationBlockState,
  TranslationFieldPath,
  TranslationFieldState,
  TranslationReviewPolicy,
  TranslationUnitStatus
} from '@carlinacms/core/content-types';
import type {
  EditableSurfaceDefinition,
  StructuredContentPayload
} from '@carlinacms/core/editable-surfaces';
import { structuredTranslationFieldValues } from '@carlinacms/core/editable-field-paths';
import {
  readTagAttributes,
  setTagAttribute
} from '@carlinacms/core/block-markup';
import {
  isDataBlockElement,
  readDataBlockAttributes
} from '@carlinacms/core/data-blocks';
import { structuredBlocks } from './block-ids';
import { sanitizeTranslationBlockState } from './sanitize';

export const translationFieldKeys = [
  'h1',
  'introduction',
  'heroVariant',
  'heroAlt',
  'seoTitle',
  'metaDescription',
  'socialTitle',
  'socialDescription',
  'socialImageAlt'
] as const;

type PageLike = Record<string, any>;
type MetadataInput = {
  source: PageLike;
  currentTarget: PageLike;
  nextTarget: PageLike;
  existingBlocks?: TranslationBlockState | null;
  existingFields?: TranslationFieldState | null;
  submittedBlocks?: TranslationBlockState;
  submittedFields?: TranslationFieldState;
  surfaces?: readonly EditableSurfaceDefinition[];
};

type PairedMetadataInput = Omit<MetadataInput, 'source'> & {
  currentSource: PageLike;
  nextSource: PageLike;
};

const acknowledged = new Set<TranslationUnitStatus>([
  'copied',
  'translated',
  'reviewed'
]);

export function translationHash(value: unknown) {
  return createHash('sha256')
    .update(
      String(value ?? '')
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .digest('hex');
}

export function translationBlockHash(html: string) {
  return translationHash(
    html.replace(/<[a-z][a-z0-9-]*(?:\s[^<>]*?)?\/?>/gi, (tag) =>
      setTagAttribute(tag, 'data-block-id', undefined)
    )
  );
}

/** The data block kind a top-level block holds, or '' for any other block. */
function dataBlockKind(html: string) {
  const tag = /^\s*(<([a-z][a-z0-9-]*)(?:\s[^<>]*?)?\/?>)/i.exec(html);
  if (!tag) return '';
  const attributes = readTagAttributes(tag[1]);
  return isDataBlockElement(tag[2], attributes)
    ? readDataBlockAttributes(attributes).kind
    : '';
}

/**
 * Whether a translated block can stand for its linked source block. A data
 * block translates only a data block of the same kind: its fields, shared
 * values and renderer come from that kind. Other blocks are not compared,
 * since a translation may reasonably change a paragraph into a list.
 */
export function translationBlockKindsMatch(
  sourceHtml: string,
  targetHtml: string
) {
  return dataBlockKind(sourceHtml) === dataBlockKind(targetHtml);
}

function structuredPayload(
  value: unknown
): StructuredContentPayload | undefined {
  if (typeof value === 'string') {
    try {
      return structuredPayload(JSON.parse(value));
    } catch {
      return undefined;
    }
  }
  if (
    !value ||
    typeof value !== 'object' ||
    (value as { formatVersion?: unknown }).formatVersion !== 1
  ) {
    return undefined;
  }
  return value as StructuredContentPayload;
}

export function translationFieldValues(
  page: PageLike,
  surfaces: readonly EditableSurfaceDefinition[] = [],
  sourceShape: PageLike = page
): Record<TranslationFieldPath, string> {
  const seo = page.seo ?? {};
  return {
    h1: String(page.h1 ?? ''),
    introduction: String(page.introduction ?? ''),
    heroVariant: page.heroVariant === 'overlay' ? 'overlay' : 'split',
    heroAlt: String(page.heroAlt ?? ''),
    seoTitle: String(page.seoTitle ?? seo.title ?? ''),
    metaDescription: String(page.metaDescription ?? seo.description ?? ''),
    socialTitle: String(page.socialTitle ?? seo.socialTitle ?? ''),
    socialDescription: String(
      page.socialDescription ?? seo.socialDescription ?? ''
    ),
    socialImageAlt: String(page.socialImageAlt ?? seo.socialImageAlt ?? ''),
    ...structuredTranslationFieldValues(
      structuredPayload(page.structuredContent),
      surfaces,
      structuredPayload(sourceShape.structuredContent)
    )
  };
}

export function translationFieldPaths(
  source: PageLike,
  surfaces: readonly EditableSurfaceDefinition[] = []
) {
  return Object.keys(translationFieldValues(source, surfaces));
}

export function createTranslationFieldState(
  source: PageLike,
  status: TranslationUnitStatus = 'copied',
  surfaces: readonly EditableSurfaceDefinition[] = []
): TranslationFieldState {
  const fields = translationFieldValues(source, surfaces);
  return Object.fromEntries(
    Object.keys(fields).map((key) => [
      key,
      {
        sourceHash: translationHash(fields[key]),
        sourceSnapshot: fields[key],
        status
      }
    ])
  ) as TranslationFieldState;
}

export function buildLegacyTranslationMetadata(
  source: PageLike,
  target: PageLike,
  existingBlocks?: TranslationBlockState | null,
  existingFields?: TranslationFieldState | null,
  options: {
    inferUnpaired?: boolean;
    surfaces?: readonly EditableSurfaceDefinition[];
  } = {}
) {
  const sourceBlocks = structuredBlocks(String(source.bodyHtml ?? '')).blocks;
  const targetBlocks = structuredBlocks(String(target.bodyHtml ?? '')).blocks;
  const sourceById = new Map(sourceBlocks.map((block) => [block.id, block]));
  const targetIds = new Set(targetBlocks.map((block) => block.id));
  const usedSourceIds = new Set<string>();
  const blocks: TranslationBlockState = {};

  for (const [targetId, state] of Object.entries(existingBlocks ?? {})) {
    if (!targetIds.has(targetId)) continue;
    const sourceBlock = sourceById.get(state.sourceBlockId);
    if (!sourceBlock && !state.sourceHash && !state.sourceSnapshot) continue;
    if (sourceBlock) usedSourceIds.add(sourceBlock.id);
    blocks[targetId] = sourceBlock
      ? {
          ...state,
          sourceHash:
            state.sourceHash ?? translationBlockHash(sourceBlock.html),
          sourceSnapshot: state.sourceSnapshot ?? sourceBlock.html
        }
      : { ...state, status: 'outdated' };
  }

  const inferUnpaired = options.inferUnpaired ?? existingBlocks == null;
  if (inferUnpaired) {
    const availableSources = sourceBlocks.filter(
      (block) => !usedSourceIds.has(block.id)
    );
    const unpairedTargets = targetBlocks.filter((block) => !blocks[block.id]);
    unpairedTargets.forEach((targetBlock, index) => {
      const sourceBlock = availableSources[index];
      if (!sourceBlock) return;
      const isCopied =
        translationBlockHash(sourceBlock.html) ===
        translationBlockHash(targetBlock.html);
      blocks[targetBlock.id] = {
        sourceBlockId: sourceBlock.id,
        sourceHash: translationBlockHash(sourceBlock.html),
        sourceSnapshot: sourceBlock.html,
        status: isCopied ? 'copied' : 'translated'
      };
    });
  }

  const surfaces = options.surfaces ?? [];
  const sourceFields = translationFieldValues(source, surfaces);
  const fields = createTranslationFieldState(source, 'copied', surfaces);
  const targetFields = translationFieldValues(target, surfaces, source);
  for (const key of Object.keys(sourceFields)) {
    const old = existingFields?.[key];
    fields[key] = old
      ? {
          ...old,
          sourceHash: old.sourceHash ?? translationHash(sourceFields[key]),
          sourceSnapshot: old.sourceSnapshot ?? sourceFields[key]
        }
      : {
          sourceHash: translationHash(sourceFields[key]),
          sourceSnapshot: sourceFields[key],
          status:
            sourceFields[key] === targetFields[key] ? 'copied' : 'translated'
        };
  }
  for (const [key, state] of Object.entries(existingFields ?? {})) {
    if (key in sourceFields) continue;
    fields[key] = {
      ...state,
      status: 'outdated'
    };
  }
  return { blocks: sanitizeTranslationBlockState(blocks), fields };
}

export function reconcileTranslationMetadata(input: MetadataInput) {
  const baseline = buildLegacyTranslationMetadata(
    input.source,
    input.currentTarget,
    input.existingBlocks,
    input.existingFields,
    { surfaces: input.surfaces }
  );
  const sourceBlocks = new Map(
    structuredBlocks(String(input.source.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const oldTargetBlocks = new Map(
    structuredBlocks(String(input.currentTarget.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const nextTargetBlocks = new Map(
    structuredBlocks(String(input.nextTarget.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const candidates = { ...baseline.blocks, ...(input.submittedBlocks ?? {}) };
  const blocks: TranslationBlockState = {};
  const usedSources = new Set<string>();

  for (const [targetId, candidate] of Object.entries(candidates)) {
    const targetBlock = nextTargetBlocks.get(targetId);
    if (
      !targetBlock ||
      !candidate.sourceBlockId ||
      usedSources.has(candidate.sourceBlockId)
    )
      continue;
    usedSources.add(candidate.sourceBlockId);
    const sourceBlock = sourceBlocks.get(candidate.sourceBlockId);
    const previous = baseline.blocks[targetId] ?? candidate;
    const targetChanged =
      oldTargetBlocks.get(targetId)?.html !== targetBlock.html;
    let status: TranslationUnitStatus = candidate.status;
    if (targetChanged)
      status =
        sourceBlock &&
        translationBlockHash(sourceBlock.html) ===
          translationBlockHash(targetBlock.html)
          ? 'copied'
          : 'translated';
    // A link to a missing source, or to a block of another kind, stays
    // outdated whatever the client claims, until the link is corrected.
    if (
      !sourceBlock ||
      !translationBlockKindsMatch(sourceBlock.html, targetBlock.html)
    ) {
      blocks[targetId] = {
        ...previous,
        sourceBlockId: candidate.sourceBlockId,
        status: 'outdated'
      };
    } else if (acknowledged.has(status)) {
      blocks[targetId] = {
        sourceBlockId: sourceBlock.id,
        sourceHash: translationBlockHash(sourceBlock.html),
        sourceSnapshot: sourceBlock.html,
        status
      };
    } else {
      const changedSource =
        previous.sourceHash &&
        previous.sourceHash !== translationBlockHash(sourceBlock.html);
      blocks[targetId] = {
        ...previous,
        sourceBlockId: sourceBlock.id,
        status: changedSource ? 'outdated' : status,
        sourceHash:
          previous.sourceHash ?? translationBlockHash(sourceBlock.html),
        sourceSnapshot: previous.sourceSnapshot ?? sourceBlock.html
      };
    }
  }

  const surfaces = input.surfaces ?? [];
  const sourceFields = translationFieldValues(input.source, surfaces);
  const oldFields = translationFieldValues(
    input.currentTarget,
    surfaces,
    input.source
  );
  const nextFields = translationFieldValues(
    input.nextTarget,
    surfaces,
    input.source
  );
  const candidatesFields = input.submittedFields ?? baseline.fields;
  const fields: TranslationFieldState = {};
  for (const key of new Set([
    ...Object.keys(sourceFields),
    ...Object.keys(baseline.fields)
  ])) {
    const candidate = candidatesFields[key] ?? baseline.fields[key];
    if (!candidate) continue;
    const previous = baseline.fields[key] ?? candidate;
    if (!(key in sourceFields)) {
      fields[key] = {
        ...previous,
        status: 'outdated'
      };
      continue;
    }
    let status = candidate.status;
    if (oldFields[key] !== nextFields[key])
      status = sourceFields[key] === nextFields[key] ? 'copied' : 'translated';
    if (acknowledged.has(status)) {
      fields[key] = {
        sourceHash: translationHash(sourceFields[key]),
        sourceSnapshot: sourceFields[key],
        status
      };
    } else {
      const changedSource =
        previous.sourceHash &&
        previous.sourceHash !== translationHash(sourceFields[key]);
      fields[key] = {
        ...previous,
        status: changedSource ? 'outdated' : status,
        sourceHash: previous.sourceHash ?? translationHash(sourceFields[key]),
        sourceSnapshot: previous.sourceSnapshot ?? sourceFields[key]
      };
    }
  }
  return { blocks: sanitizeTranslationBlockState(blocks), fields };
}

/**
 * Reconcile a save where both sides of a translation pair may have changed.
 * The status is derived from the actual before/after values so a client cannot
 * accidentally acknowledge a newly changed source without changing its target.
 */
export function reconcilePairedTranslationMetadata(input: PairedMetadataInput) {
  const baseline = buildLegacyTranslationMetadata(
    input.currentSource,
    input.currentTarget,
    input.existingBlocks,
    input.existingFields,
    { surfaces: input.surfaces }
  );
  const currentSourceBlocks = new Map(
    structuredBlocks(String(input.currentSource.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const nextSourceBlocks = new Map(
    structuredBlocks(String(input.nextSource.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const currentTargetBlocks = new Map(
    structuredBlocks(String(input.currentTarget.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const nextTargetBlocks = new Map(
    structuredBlocks(String(input.nextTarget.bodyHtml ?? '')).blocks.map(
      (block) => [block.id, block]
    )
  );
  const blockCandidates = input.submittedBlocks ?? baseline.blocks;
  const submittedBlocks: TranslationBlockState = {};

  for (const [targetId, candidate] of Object.entries(blockCandidates)) {
    const nextTarget = nextTargetBlocks.get(targetId);
    if (!nextTarget || !candidate.sourceBlockId) continue;
    const previous = baseline.blocks[targetId];
    const previousSourceId = previous?.sourceBlockId ?? candidate.sourceBlockId;
    const currentSource = currentSourceBlocks.get(previousSourceId);
    const nextSource = nextSourceBlocks.get(candidate.sourceBlockId);
    const currentTarget = currentTargetBlocks.get(targetId);
    const sourceChanged =
      previousSourceId !== candidate.sourceBlockId ||
      !currentSource ||
      !nextSource ||
      translationBlockHash(currentSource.html) !==
        translationBlockHash(nextSource.html);
    const targetChanged =
      !currentTarget ||
      translationBlockHash(currentTarget.html) !==
        translationBlockHash(nextTarget.html);

    let status = candidate.status;
    if (!nextSource) status = 'outdated';
    else if (
      !previous ||
      previousSourceId !== candidate.sourceBlockId ||
      targetChanged
    ) {
      status =
        translationBlockHash(nextSource.html) ===
        translationBlockHash(nextTarget.html)
          ? 'copied'
          : 'translated';
    } else if (sourceChanged && !candidate.acknowledgeSource)
      status = 'outdated';
    submittedBlocks[targetId] = {
      ...candidate,
      sourceBlockId: candidate.sourceBlockId,
      status
    };
  }

  const surfaces = input.surfaces ?? [];
  const currentSourceFields = translationFieldValues(
    input.currentSource,
    surfaces
  );
  const nextSourceFields = translationFieldValues(input.nextSource, surfaces);
  const currentTargetFields = translationFieldValues(
    input.currentTarget,
    surfaces,
    input.currentSource
  );
  const nextTargetFields = translationFieldValues(
    input.nextTarget,
    surfaces,
    input.nextSource
  );
  const fieldCandidates = input.submittedFields ?? baseline.fields;
  const submittedFields: TranslationFieldState = {};
  for (const key of new Set([
    ...Object.keys(nextSourceFields),
    ...Object.keys(baseline.fields)
  ])) {
    const candidate = fieldCandidates[key] ?? baseline.fields[key];
    if (!candidate) continue;
    if (!(key in nextSourceFields)) {
      submittedFields[key] = {
        ...candidate,
        status: 'outdated'
      };
      continue;
    }
    const sourceChanged = currentSourceFields[key] !== nextSourceFields[key];
    const targetChanged = currentTargetFields[key] !== nextTargetFields[key];
    let status = candidate.status;
    if (targetChanged)
      status =
        nextSourceFields[key] === nextTargetFields[key]
          ? 'copied'
          : 'translated';
    else if (sourceChanged && !candidate.acknowledgeSource) status = 'outdated';
    submittedFields[key] = { ...candidate, status };
  }

  return reconcileTranslationMetadata({
    source: input.nextSource,
    currentTarget: input.currentTarget,
    nextTarget: input.nextTarget,
    existingBlocks: input.existingBlocks,
    existingFields: input.existingFields,
    submittedBlocks,
    submittedFields,
    surfaces
  });
}

export function markTranslationMetadataOutdated(
  source: PageLike,
  target: PageLike,
  existingBlocks?: TranslationBlockState | null,
  existingFields?: TranslationFieldState | null,
  surfaces: readonly EditableSurfaceDefinition[] = []
) {
  const baseline = buildLegacyTranslationMetadata(
    source,
    target,
    existingBlocks,
    existingFields,
    { surfaces }
  );
  const sourceBlocks = new Map(
    structuredBlocks(String(source.bodyHtml ?? '')).blocks.map((block) => [
      block.id,
      block
    ])
  );
  const targetBlocks = new Map(
    structuredBlocks(String(target.bodyHtml ?? '')).blocks.map((block) => [
      block.id,
      block
    ])
  );
  const blocks = Object.fromEntries(
    Object.entries(baseline.blocks).map(([targetId, state]) => {
      const sourceBlock = sourceBlocks.get(state.sourceBlockId);
      const targetBlock = targetBlocks.get(targetId);
      const changed =
        !sourceBlock ||
        state.sourceHash !== translationBlockHash(sourceBlock.html) ||
        (targetBlock !== undefined &&
          !translationBlockKindsMatch(sourceBlock.html, targetBlock.html));
      return [
        targetId,
        changed ? { ...state, status: 'outdated' as const } : state
      ];
    })
  );
  const sourceFields = translationFieldValues(source, surfaces);
  const fields = Object.fromEntries(
    Object.entries(baseline.fields).map(([key, state]) => {
      if (!state) {
        return [key, { status: 'missing' as const }];
      }
      if (!(key in sourceFields)) {
        return [key, { ...state, status: 'outdated' as const }];
      }
      const changed = state.sourceHash !== translationHash(sourceFields[key]);
      return [key, changed ? { ...state, status: 'outdated' as const } : state];
    })
  ) as TranslationFieldState;
  return { blocks, fields };
}

export function translationNeedsAttention(
  source: PageLike,
  target: PageLike,
  blocks?: TranslationBlockState | null,
  fields?: TranslationFieldState | null,
  surfaces: readonly EditableSurfaceDefinition[] = []
) {
  const sourceFieldPaths = new Set(translationFieldPaths(source, surfaces));
  if (
    [...sourceFieldPaths].some(
      (key) =>
        !fields?.[key] || ['outdated', 'missing'].includes(fields[key]!.status)
    )
  )
    return true;
  if (Object.keys(fields ?? {}).some((key) => !sourceFieldPaths.has(key)))
    return true;
  if (
    Object.values(blocks ?? {}).some((state) =>
      ['outdated', 'missing'].includes(state.status)
    )
  )
    return true;
  const mappedSourceIds = new Set(
    Object.values(blocks ?? {}).map((state) => state.sourceBlockId)
  );
  const sourceBlocks = structuredBlocks(String(source.bodyHtml ?? '')).blocks;
  if (sourceBlocks.some((block) => !mappedSourceIds.has(block.id))) return true;
  const sourceById = new Map(sourceBlocks.map((block) => [block.id, block]));
  const targetById = new Map(
    structuredBlocks(String(target.bodyHtml ?? '')).blocks.map((block) => [
      block.id,
      block
    ])
  );
  return Object.entries(blocks ?? {}).some(([id, state]) => {
    const targetBlock = targetById.get(id);
    if (!targetBlock) return true;
    const sourceBlock = sourceById.get(state.sourceBlockId);
    return Boolean(
      sourceBlock &&
      !translationBlockKindsMatch(sourceBlock.html, targetBlock.html)
    );
  });
}

export type TranslationReviewSummary = {
  policy: TranslationReviewPolicy;
  counts: Record<TranslationUnitStatus, number>;
  total: number;
  reviewed: number;
  unreviewed: number;
  stale: number;
  hasWarnings: boolean;
  requiresAcknowledgement: boolean;
  canPublish: boolean;
  guidance: string;
  /** The stable `page.…` code for `guidance`, for display translation. */
  guidanceCode: string;
};

const emptyReviewCounts = (): Record<TranslationUnitStatus, number> => ({
  copied: 0,
  translated: 0,
  reviewed: 0,
  outdated: 0,
  missing: 0
});

/**
 * The review policy arithmetic, independent of translation metadata.
 *
 * Page translation and localized record stores share this decision so a new
 * policy meaning is implemented once. Guidance copy belongs to the caller:
 * it names the units being reviewed.
 */
export type TranslationReviewDecision = {
  requiresAcknowledgement: boolean;
  canPublish: boolean;
};

export function decideTranslationReview(
  policy: TranslationReviewPolicy,
  hasWarnings: boolean,
  acknowledged: boolean
): TranslationReviewDecision {
  return {
    requiresAcknowledgement:
      policy === 'advisory' && hasWarnings && !acknowledged,
    canPublish:
      policy === 'open' ||
      !hasWarnings ||
      (policy === 'advisory' && acknowledged)
  };
}

/**
 * Apply the configured publication policy without changing translation metadata.
 *
 * - open: publish immediately; review information remains visible.
 * - advisory: one explicit "publish anyway" acknowledgement is required while
 *   anything remains unreviewed.
 * - required: every source-linked field and block must be marked reviewed.
 */
export function evaluateTranslationReview(
  source: PageLike,
  target: PageLike,
  blocks: TranslationBlockState | null | undefined,
  fields: TranslationFieldState | null | undefined,
  policy: TranslationReviewPolicy,
  acknowledged = false,
  surfaces: readonly EditableSurfaceDefinition[] = []
): TranslationReviewSummary {
  const metadata = buildLegacyTranslationMetadata(
    source,
    target,
    blocks,
    fields,
    { surfaces }
  );
  const counts = emptyReviewCounts();

  for (const key of translationFieldPaths(source, surfaces)) {
    counts[metadata.fields[key]?.status ?? 'missing'] += 1;
  }
  const currentFieldPaths = new Set(translationFieldPaths(source, surfaces));
  for (const key of Object.keys(metadata.fields)) {
    if (!currentFieldPaths.has(key)) counts.outdated += 1;
  }

  const sourceBlocks = structuredBlocks(String(source.bodyHtml ?? '')).blocks;
  const targetBlocks = new Map(
    structuredBlocks(String(target.bodyHtml ?? '')).blocks.map((block) => [
      block.id,
      block.html
    ])
  );
  const linkBySource = new Map(
    Object.entries(metadata.blocks)
      .filter(([targetId]) => targetBlocks.has(targetId))
      .map(([targetId, state]) => [
        state.sourceBlockId,
        { state, targetHtml: targetBlocks.get(targetId)! }
      ])
  );
  for (const block of sourceBlocks) {
    const link = linkBySource.get(block.id);
    // A block of another kind does not translate this one, whatever its
    // recorded status.
    counts[
      !link
        ? 'missing'
        : translationBlockKindsMatch(block.html, link.targetHtml)
          ? link.state.status
          : 'outdated'
    ] += 1;
  }
  for (const [targetId, state] of Object.entries(metadata.blocks)) {
    if (
      !targetBlocks.has(targetId) ||
      !sourceBlocks.some((block) => block.id === state.sourceBlockId)
    ) {
      counts.outdated += 1;
    }
  }

  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const reviewed = counts.reviewed;
  const unreviewed = total - reviewed;
  const stale = counts.outdated + counts.missing;
  const hasWarnings = unreviewed > 0;
  const { requiresAcknowledgement, canPublish } = decideTranslationReview(
    policy,
    hasWarnings,
    acknowledged
  );
  const guidance = !hasWarnings
    ? 'All translation units are reviewed.'
    : policy === 'open'
      ? 'Review is optional. The translation can be published now.'
      : policy === 'advisory'
        ? acknowledged
          ? 'Review warnings were acknowledged for this publication.'
          : 'Review is recommended. Confirm “publish anyway” to continue.'
        : 'Review is required. Mark every translated field and block as reviewed before publishing.';
  const guidanceCode = !hasWarnings
    ? 'page.translation_review_complete'
    : policy === 'open'
      ? 'page.translation_review_optional'
      : policy === 'advisory'
        ? acknowledged
          ? 'page.translation_review_acknowledged'
          : 'page.translation_review_recommended'
        : 'page.translation_review_required';

  return {
    policy,
    counts,
    total,
    reviewed,
    unreviewed,
    stale,
    hasWarnings,
    requiresAcknowledgement,
    canPublish,
    guidance,
    guidanceCode
  };
}
