import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TranslationBlockState } from '@carlinacms/core/content-types';
import { pages } from '@carlinacms/sveltekit/server/db/schema/core';
import { mapDbPage } from '@carlinacms/sveltekit/server/content/repository';
import {
  cloneBlocksForTranslation,
  normalizeTopLevelBlockIds,
  structuredBlocks
} from '@carlinacms/sveltekit/server/content/block-ids';
import {
  buildLegacyTranslationMetadata,
  reconcilePairedTranslationMetadata,
  reconcileTranslationMetadata
} from '@carlinacms/sveltekit/server/content/translation-metadata';
import {
  translationBlockStateSchema,
  translationFieldStateSchema
} from '@carlinacms/sveltekit/server/content/validation';
import { sanitizeTranslationBlockState } from '@carlinacms/sveltekit/server/content/sanitize';

const unsafeSnapshot =
  '<p data-block-id="snapshot-block">Safe <strong>rich text</strong></p>' +
  '<script>alert(1)</script>' +
  '<img src="/media/image-1" alt="Image" onerror="alert(2)">' +
  '<a href="javascript:alert(3)">Unsafe link</a>';

function expectSafeSnapshot(
  snapshot: string | undefined,
  blockId = 'snapshot-block'
) {
  if (typeof snapshot !== 'string') {
    throw new Error('Expected a string translation source snapshot.');
  }
  expect(snapshot).toContain(`data-block-id="${blockId}"`);
  expect(snapshot).toContain('<strong>rich text</strong>');
  expect(snapshot).not.toMatch(/<script|onerror=|javascript:/i);
}

function pageRow(translationBlockState: unknown): typeof pages.$inferSelect {
  return {
    id: 'page-1',
    seedKey: null,
    pageGroupId: 'group-1',
    locale: 'en',
    slug: 'snapshot-safety',
    kind: 'standard',
    status: 'draft',
    needsReview: false,
    translationStatus: 'current',
    sourcePageId: null,
    sourceRevisionNumber: null,
    translationBlockState,
    translationFieldState: null,
    h1: 'Snapshot safety',
    eyebrow: null,
    introduction: 'Introduction',
    bodyHtml: '<p data-block-id="target-1">Translated body</p>',
    structuredContent: null,
    heroVariant: 'split',
    heroMediaId: null,
    heroAlt: null,
    heroDecorative: false,
    heroFocalX: 50,
    heroFocalY: 50,
    seoTitle: 'Snapshot safety',
    metaDescription: 'Snapshot metadata test',
    socialTitle: null,
    socialDescription: null,
    socialMediaId: null,
    socialImageAlt: '',
    excludeFromSearch: false,
    lockVersion: 1,
    publishedAt: null,
    publishedBy: null,
    seedOwned: false,
    editedSinceSeed: false,
    createdAt: new Date('2026-10-12T00:00:00.000Z'),
    updatedAt: new Date('2026-10-12T00:00:00.000Z')
  };
}

describe('translation source snapshot safety', () => {
  it('sanitizes block snapshots while preserving identity, metadata, undefined values, and input', () => {
    const state = {
      target: {
        sourceBlockId: 'source-1',
        sourceHash: 'hash-1',
        sourceSnapshot: unsafeSnapshot,
        acknowledgeSource: true,
        status: 'reviewed'
      },
      withoutSnapshot: {
        sourceBlockId: 'source-2',
        sourceHash: 'hash-2',
        status: 'translated'
      },
      undefinedSnapshot: {
        sourceBlockId: 'source-3',
        sourceSnapshot: undefined,
        status: 'copied'
      }
    } satisfies TranslationBlockState;
    const original = structuredClone(state);

    const sanitized = sanitizeTranslationBlockState(state);

    expect(sanitized).not.toBe(state);
    expect(sanitized.target).not.toBe(state.target);
    expect(Object.keys(sanitized)).toEqual(Object.keys(state));
    expectSafeSnapshot(sanitized.target?.sourceSnapshot);
    expect(sanitized.target).toMatchObject({
      sourceBlockId: 'source-1',
      sourceHash: 'hash-1',
      acknowledgeSource: true,
      status: 'reviewed'
    });
    expect(sanitized.withoutSnapshot).toEqual(state.withoutSnapshot);
    expect(sanitized.undefinedSnapshot?.sourceSnapshot).toBeUndefined();
    expect(Object.hasOwn(sanitized.undefinedSnapshot, 'sourceSnapshot')).toBe(
      true
    );
    expect(state).toEqual(original);
  });

  it('sanitizes submitted block snapshots but leaves plain-text field snapshots unchanged', () => {
    const blockState = translationBlockStateSchema.parse({
      target: {
        sourceBlockId: 'source-1',
        sourceHash: 'submitted-hash',
        sourceSnapshot: unsafeSnapshot,
        status: 'reviewed'
      }
    });
    const plainText = '<literal> field text & punctuation';
    const fieldState = translationFieldStateSchema.parse({
      h1: {
        sourceHash: 'field-hash',
        sourceSnapshot: plainText,
        status: 'reviewed'
      }
    });

    expectSafeSnapshot(blockState?.target?.sourceSnapshot);
    expect(blockState?.target).toMatchObject({
      sourceBlockId: 'source-1',
      sourceHash: 'submitted-hash',
      status: 'reviewed'
    });
    expect(fieldState?.h1?.sourceSnapshot).toBe(plainText);
  });

  it('sanitizes orphaned historical snapshots in the legacy metadata result without changing field text', () => {
    const source = {
      h1: 'Source heading',
      bodyHtml: '<p data-block-id="source-current">Current source</p>'
    };
    const target = {
      h1: 'Target heading',
      bodyHtml: '<p data-block-id="target-1">Target text</p>'
    };
    const plainFieldSnapshot = '<editorial> text stays plain';
    const blocks: TranslationBlockState = {
      'target-1': {
        sourceBlockId: 'orphan-source',
        sourceHash: 'historical-hash',
        sourceSnapshot: unsafeSnapshot,
        status: 'reviewed'
      }
    };

    const metadata = buildLegacyTranslationMetadata(source, target, blocks, {
      h1: {
        sourceHash: 'field-hash',
        sourceSnapshot: plainFieldSnapshot,
        status: 'reviewed'
      }
    });

    expectSafeSnapshot(metadata.blocks['target-1']?.sourceSnapshot);
    expect(metadata.blocks['target-1']).toMatchObject({
      sourceBlockId: 'orphan-source',
      sourceHash: 'historical-hash',
      status: 'outdated'
    });
    expect(metadata.fields.h1?.sourceSnapshot).toBe(plainFieldSnapshot);
  });

  it.each(['current-source', 'missing-source'])(
    'sanitizes an untrusted submitted snapshot retained for an unchanged target linked to %s with no matching baseline',
    (sourceBlockId) => {
      const source = {
        bodyHtml: '<p data-block-id="current-source">Current source</p>'
      };
      const target = {
        bodyHtml: '<p data-block-id="target-1">Unchanged target</p>'
      };
      const submittedBlocks: TranslationBlockState = {
        'target-1': {
          sourceBlockId,
          sourceHash: 'submitted-hash',
          sourceSnapshot: unsafeSnapshot,
          status: 'outdated'
        }
      };

      const metadata = reconcileTranslationMetadata({
        source,
        currentTarget: target,
        nextTarget: target,
        existingBlocks: {},
        submittedBlocks
      });

      expectSafeSnapshot(metadata.blocks['target-1']?.sourceSnapshot);
      expect(metadata.blocks['target-1']).toMatchObject({
        sourceBlockId,
        sourceHash: 'submitted-hash',
        status: 'outdated'
      });
      expect(target.bodyHtml).toBe(
        '<p data-block-id="target-1">Unchanged target</p>'
      );
      expect(submittedBlocks['target-1']?.sourceSnapshot).toBe(unsafeSnapshot);
    }
  );

  it('sanitizes the paired reconciliation result when its source block is unresolved', () => {
    const currentSource = {
      bodyHtml: '<p data-block-id="source-old">Old source</p>'
    };
    const nextSource = {
      bodyHtml: '<p data-block-id="source-new">New source</p>'
    };
    const target = {
      bodyHtml: '<p data-block-id="target-1">Unchanged target</p>'
    };
    const existingBlocks: TranslationBlockState = {
      'target-1': {
        sourceBlockId: 'source-old',
        sourceHash: 'old-source-hash',
        sourceSnapshot: unsafeSnapshot,
        status: 'reviewed'
      }
    };

    const metadata = reconcilePairedTranslationMetadata({
      currentSource,
      nextSource,
      currentTarget: target,
      nextTarget: target,
      existingBlocks
    });

    expectSafeSnapshot(metadata.blocks['target-1']?.sourceSnapshot);
    expect(metadata.blocks['target-1']).toMatchObject({
      sourceBlockId: 'source-old',
      sourceHash: 'old-source-hash',
      status: 'outdated'
    });
    expect(existingBlocks['target-1']?.sourceSnapshot).toBe(unsafeSnapshot);
  });

  it('sanitizes cloned source snapshots without changing block IDs, HTML, or source hashes', () => {
    const inputHtml =
      '<p data-block-id="source-1">Safe <strong>rich text</strong><script>alert(1)</script><img src="/media/image-1" onerror="alert(2)"><a href="javascript:alert(3)">Unsafe link</a></p>';
    const normalized = normalizeTopLevelBlockIds(inputHtml);

    const clone = cloneBlocksForTranslation(inputHtml);
    const targetId = Object.keys(clone.state)[0];
    const unit = targetId ? clone.state[targetId] : undefined;
    const sourceBlock = structuredBlocks(clone.sourceHtml).blocks.find(
      (block) => block.id === unit?.sourceBlockId
    );
    if (!targetId || !unit || !sourceBlock) {
      throw new Error(
        'Expected the cloned source block and translation state.'
      );
    }

    expect(clone.sourceHtml).toBe(normalized.html);
    expect(clone.sourceHtml).toContain('onerror="alert(2)"');
    expect(unit.sourceBlockId).toBe('source-1');
    expect(clone.targetHtml).toBe(
      clone.sourceHtml.replace(
        'data-block-id="source-1"',
        `data-block-id="${targetId}"`
      )
    );
    expect(unit.sourceHash).toBe(
      createHash('sha256')
        .update(
          sourceBlock.html
            .normalize('NFC')
            .replace(/\sdata-block-id=(?:"[^"]*"|'[^']*')/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
        )
        .digest('hex')
    );
    expectSafeSnapshot(unit.sourceSnapshot, 'source-1');
  });

  it('sanitizes historical snapshots on database mapping without mutating the row or materializing absent state', () => {
    const historicalState: TranslationBlockState = {
      'target-1': {
        sourceBlockId: 'source-old',
        sourceHash: 'historical-hash',
        sourceSnapshot: unsafeSnapshot,
        status: 'outdated'
      }
    };
    const rawState = JSON.stringify(historicalState);
    const row = pageRow(rawState);

    const mapped = mapDbPage(row);

    expectSafeSnapshot(
      mapped.translationBlockState?.['target-1']?.sourceSnapshot
    );
    expect(mapped.translationBlockState?.['target-1']).toMatchObject({
      sourceBlockId: 'source-old',
      sourceHash: 'historical-hash',
      status: 'outdated'
    });
    expect(row.translationBlockState).toBe(rawState);
    const objectState = structuredClone(historicalState);
    const objectRow = pageRow(historicalState);
    const mappedObject = mapDbPage(objectRow);
    expectSafeSnapshot(
      mappedObject.translationBlockState?.['target-1']?.sourceSnapshot
    );
    expect(objectRow.translationBlockState).toEqual(objectState);
    expect(historicalState).toEqual(objectState);
    expect(mapDbPage(pageRow(null)).translationBlockState).toBeUndefined();
    expect(mapDbPage(pageRow(undefined)).translationBlockState).toBeUndefined();
    // Older JSON columns may encode an absent snapshot as null.
    expect(
      mapDbPage(
        pageRow(
          JSON.stringify({
            'target-1': {
              sourceBlockId: 'source-old',
              sourceSnapshot: null,
              status: 'outdated'
            }
          })
        )
      ).translationBlockState?.['target-1']?.sourceSnapshot
    ).toBeNull();
  });
});
