import {
  parseTranslationBlocks,
  replaceTranslationBlockId
} from '@carlinacms/sveltekit/editor/translation-units';
import type {
  TranslationBlockState,
  TranslationUnitStatus
} from '@carlinacms/core/content-types';

export type ApiBlockMetadata = Record<
  string,
  {
    sourceBlockId?: string;
    translationStatus?: TranslationUnitStatus;
  }
>;

type BlockAssemblyResult =
  | { ok: true; bodyHtml: string; metadata: ApiBlockMetadata }
  | { ok: false; message: string };

const translationStatuses = new Set<TranslationUnitStatus>([
  'copied',
  'translated',
  'reviewed',
  'outdated',
  'missing'
]);

export function assembleApiBlocks(value: unknown): BlockAssemblyResult {
  if (!Array.isArray(value))
    return { ok: false, message: 'blocks must be an array.' };
  const used = new Set<string>();
  const html: string[] = [];
  const metadata: ApiBlockMetadata = {};

  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object')
      return { ok: false, message: `Block ${index + 1} must be an object.` };
    const block = raw as Record<string, unknown>;
    const id = String(block.id ?? '').trim();
    const blockHtml = String(block.html ?? '').trim();
    if (!id || id.length > 100)
      return {
        ok: false,
        message: `Block ${index + 1} needs a stable id of at most 100 characters.`
      };
    if (used.has(id))
      return { ok: false, message: `Duplicate block id: ${id}` };
    const parsed = parseTranslationBlocks(blockHtml);
    if (parsed.length !== 1 || parsed[0].html.trim() !== blockHtml) {
      return {
        ok: false,
        message: `Block ${index + 1} must contain exactly one top-level element.`
      };
    }
    if (parsed[0].id && parsed[0].id !== id) {
      return {
        ok: false,
        message: `Block ${index + 1} id does not match its HTML data-block-id.`
      };
    }
    const sourceBlockId =
      block.sourceBlockId === undefined
        ? undefined
        : String(block.sourceBlockId).trim();
    if (
      sourceBlockId !== undefined &&
      (!sourceBlockId || sourceBlockId.length > 100)
    ) {
      return {
        ok: false,
        message: `Block ${index + 1} has an invalid sourceBlockId.`
      };
    }
    const translationStatus = block.translationStatus as
      TranslationUnitStatus | undefined;
    if (
      translationStatus !== undefined &&
      !translationStatuses.has(translationStatus)
    ) {
      return {
        ok: false,
        message: `Block ${index + 1} has an invalid translationStatus.`
      };
    }
    if (sourceBlockId !== undefined || translationStatus !== undefined) {
      metadata[id] = { sourceBlockId, translationStatus };
    }
    used.add(id);
    html.push(replaceTranslationBlockId(blockHtml, id));
  }

  return { ok: true, bodyHtml: html.join(''), metadata };
}

export function mergeApiBlockMetadata(
  existing: TranslationBlockState | null | undefined,
  metadata: ApiBlockMetadata
): { ok: true; state: TranslationBlockState } | { ok: false; message: string } {
  const state: TranslationBlockState = { ...(existing ?? {}) };
  for (const [targetId, submitted] of Object.entries(metadata)) {
    const current = state[targetId];
    const sourceBlockId = submitted.sourceBlockId ?? current?.sourceBlockId;
    const status = submitted.translationStatus ?? current?.status;
    if (!sourceBlockId || !status) {
      return {
        ok: false,
        message: `Block ${targetId} must provide both sourceBlockId and translationStatus when creating a translation relationship.`
      };
    }
    state[targetId] = { ...current, sourceBlockId, status };
  }
  const usedSources = new Set<string>();
  for (const relationship of Object.values(state)) {
    if (usedSources.has(relationship.sourceBlockId)) {
      return {
        ok: false,
        message: `Source block ${relationship.sourceBlockId} is linked more than once.`
      };
    }
    usedSources.add(relationship.sourceBlockId);
  }
  return { ok: true, state };
}

export function validateRawBodyIdentity(
  currentHtml: string,
  nextHtml: string
): { ok: true } | { ok: false; message: string } {
  const current = parseTranslationBlocks(currentHtml);
  const next = parseTranslationBlocks(nextHtml);
  const seen = new Set<string>();
  let identified = 0;
  for (const block of next) {
    if (!block.id) continue;
    if (seen.has(block.id))
      return { ok: false, message: `Duplicate data-block-id: ${block.id}` };
    seen.add(block.id);
    identified += 1;
  }
  if (current.some((block) => block.id) && next.length && identified === 0) {
    return {
      ok: false,
      message:
        'The update removed all stable block IDs. Use the structured blocks input or preserve data-block-id attributes.'
    };
  }
  return { ok: true };
}
