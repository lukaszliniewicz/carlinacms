import { describe, expect, it } from 'vitest';
import {
  buildLegacyTranslationMetadata,
  decideTranslationReview,
  evaluateTranslationReview,
  markTranslationMetadataOutdated,
  reconcilePairedTranslationMetadata,
  reconcileTranslationMetadata,
  translationNeedsAttention
} from '@carlinacms/sveltekit/server/content/translation-metadata';
import {
  parseTranslationBlocks,
  replaceTranslationBlockId
} from '@carlinacms/sveltekit/editor/translation-units';
import { pages } from '../../apps/reference-site/src/lib/site/content';
import { northstarCmsRegistry } from '../../apps/reference-site/src/lib/site/registry';
import { translationFieldPathSchema } from '@carlinacms/sveltekit/server/content/validation';
import { serializeDataBlock } from '@carlinacms/core/data-blocks';

const source = {
  h1: 'Source heading',
  introduction: 'Source introduction',
  heroAlt: 'Hero',
  seoTitle: 'SEO',
  metaDescription: 'Meta',
  socialTitle: 'Social',
  socialDescription: 'Description',
  socialImageAlt: 'Social alt',
  bodyHtml: '<h2 data-block-id="s1">First</h2><p data-block-id="s2">Second</p>'
};
const target = {
  h1: 'Zielüberschrift',
  introduction: 'Einleitung',
  heroAlt: 'Hero DE',
  seoTitle: 'SEO DE',
  metaDescription: 'Meta DE',
  socialTitle: 'Social DE',
  socialDescription: 'Beschreibung',
  socialImageAlt: 'Social alt DE',
  bodyHtml: '<h2 data-block-id="t1">Erste</h2><p data-block-id="t2">Zweite</p>'
};

describe('paired translation metadata', () => {
  it('marks only source units that actually changed as outdated', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    Object.values(initial.blocks).forEach(
      (state) => (state.status = 'reviewed')
    );
    Object.values(initial.fields).forEach((state) => {
      if (state) state.status = 'reviewed';
    });
    const changedSource = {
      ...source,
      h1: 'Changed heading',
      bodyHtml:
        '<h2 data-block-id="s1">Changed first</h2><p data-block-id="s2">Second</p>'
    };
    const next = markTranslationMetadataOutdated(
      changedSource,
      target,
      initial.blocks,
      initial.fields
    );
    expect(next.blocks.t1.status).toBe('outdated');
    expect(next.blocks.t2.status).toBe('reviewed');
    expect(next.fields.h1?.status).toBe('outdated');
    expect(next.fields.introduction?.status).toBe('reviewed');
  });

  it('tracks hero layout changes as a paired page field', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    Object.values(initial.fields).forEach((state) => {
      if (state) state.status = 'reviewed';
    });
    const next = markTranslationMetadataOutdated(
      { ...source, heroVariant: 'overlay' },
      target,
      initial.blocks,
      initial.fields
    );

    expect(next.fields.heroVariant?.status).toBe('outdated');
    expect(next.fields.heroVariant?.sourceSnapshot).toBe('split');
  });

  it('keeps pairings valid when the target order changes', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    Object.values(initial.blocks).forEach(
      (state) => (state.status = 'reviewed')
    );
    Object.values(initial.fields).forEach((state) => {
      if (state) state.status = 'reviewed';
    });
    const reordered = {
      ...target,
      bodyHtml:
        '<p data-block-id="t2">Zweite</p><h2 data-block-id="t1">Erste</h2>'
    };
    expect(
      translationNeedsAttention(
        source,
        reordered,
        initial.blocks,
        initial.fields
      )
    ).toBe(false);
    expect(initial.blocks.t1.sourceBlockId).toBe('s1');
    expect(initial.blocks.t2.sourceBlockId).toBe('s2');
  });

  it('acknowledges the current source snapshot after a target edit', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    initial.blocks.t1.status = 'outdated';
    const nextTarget = {
      ...target,
      bodyHtml:
        '<h2 data-block-id="t1">Neu übersetzt</h2><p data-block-id="t2">Zweite</p>'
    };
    const result = reconcileTranslationMetadata({
      source,
      currentTarget: target,
      nextTarget,
      existingBlocks: initial.blocks,
      existingFields: initial.fields
    });
    expect(result.blocks.t1.status).toBe('translated');
    expect(result.blocks.t1.sourceSnapshot).toContain('First');
  });

  it('detects newly inserted source elements without guessing a target by position', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    Object.values(initial.blocks).forEach(
      (state) => (state.status = 'reviewed')
    );
    Object.values(initial.fields).forEach((state) => {
      if (state) state.status = 'reviewed';
    });
    const expandedSource = {
      ...source,
      bodyHtml: `${source.bodyHtml}<h2 data-block-id="s3">New section</h2><p data-block-id="s4">New paragraph</p>`
    };
    const next = markTranslationMetadataOutdated(
      expandedSource,
      target,
      initial.blocks,
      initial.fields
    );
    const mapped = new Set(
      Object.values(next.blocks).map((state) => state.sourceBlockId)
    );

    expect(mapped).not.toContain('s3');
    expect(mapped).not.toContain('s4');
    expect(
      translationNeedsAttention(
        expandedSource,
        target,
        next.blocks,
        next.fields
      )
    ).toBe(true);
  });

  it('does not pair a target-only element to a newly inserted source element by position', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    const targetWithLocalBlock = {
      ...target,
      bodyHtml: `${target.bodyHtml}<p data-block-id="t-local">Nur auf Deutsch</p>`
    };
    const expandedSource = {
      ...source,
      bodyHtml: `${source.bodyHtml}<p data-block-id="s-new">New English paragraph</p>`
    };
    const next = markTranslationMetadataOutdated(
      expandedSource,
      targetWithLocalBlock,
      initial.blocks,
      initial.fields
    );

    expect(next.blocks['t-local']).toBeUndefined();
    expect(
      Object.values(next.blocks).some(
        (state) => state.sourceBlockId === 's-new'
      )
    ).toBe(false);
    expect(
      translationNeedsAttention(
        expandedSource,
        targetWithLocalBlock,
        next.blocks,
        next.fields
      )
    ).toBe(true);
  });

  it('retains a snapshot when a linked source element is removed', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    Object.values(initial.blocks).forEach(
      (state) => (state.status = 'reviewed')
    );
    const reducedSource = {
      ...source,
      bodyHtml: '<p data-block-id="s2">Second</p>'
    };
    const next = markTranslationMetadataOutdated(
      reducedSource,
      target,
      initial.blocks,
      initial.fields
    );

    expect(next.blocks.t1.status).toBe('outdated');
    expect(next.blocks.t1.sourceBlockId).toBe('s1');
    expect(next.blocks.t1.sourceSnapshot).toContain('First');
  });

  it('marks an unchanged target outdated when its source changes in a paired save', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    initial.blocks.t1.status = 'reviewed';
    initial.fields.h1!.status = 'reviewed';
    const nextSource = {
      ...source,
      h1: 'New source heading',
      bodyHtml:
        '<h2 data-block-id="s1">New first</h2><p data-block-id="s2">Second</p>'
    };
    const next = reconcilePairedTranslationMetadata({
      currentSource: source,
      nextSource,
      currentTarget: target,
      nextTarget: target,
      existingBlocks: initial.blocks,
      existingFields: initial.fields,
      submittedBlocks: initial.blocks,
      submittedFields: initial.fields
    });

    expect(next.blocks.t1.status).toBe('outdated');
    expect(next.blocks.t1.sourceSnapshot).toContain('First');
    expect(next.fields.h1?.status).toBe('outdated');
  });

  it('acknowledges simultaneous source and target edits against the new source', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    const nextSource = {
      ...source,
      h1: 'New source heading',
      bodyHtml:
        '<h2 data-block-id="s1">New first</h2><p data-block-id="s2">Second</p>'
    };
    const nextTarget = {
      ...target,
      h1: 'Neue Zielüberschrift',
      bodyHtml:
        '<h2 data-block-id="t1">Neu übersetzt</h2><p data-block-id="t2">Zweite</p>'
    };
    const next = reconcilePairedTranslationMetadata({
      currentSource: source,
      nextSource,
      currentTarget: target,
      nextTarget,
      existingBlocks: initial.blocks,
      existingFields: initial.fields,
      submittedBlocks: initial.blocks,
      submittedFields: initial.fields
    });

    expect(next.blocks.t1.status).toBe('translated');
    expect(next.blocks.t1.sourceSnapshot).toContain('New first');
    expect(next.fields.h1?.status).toBe('translated');
    expect(next.fields.h1?.sourceSnapshot).toBe('New source heading');
  });

  it('allows an explicit review to acknowledge a changed source without rewriting the target', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    const nextSource = { ...source, h1: 'Reviewed source heading' };
    const submittedFields = {
      ...initial.fields,
      h1: {
        ...initial.fields.h1!,
        status: 'reviewed' as const,
        acknowledgeSource: true
      }
    };
    const next = reconcilePairedTranslationMetadata({
      currentSource: source,
      nextSource,
      currentTarget: target,
      nextTarget: target,
      existingBlocks: initial.blocks,
      existingFields: initial.fields,
      submittedBlocks: initial.blocks,
      submittedFields
    });

    expect(next.fields.h1?.status).toBe('reviewed');
    expect(next.fields.h1?.sourceSnapshot).toBe('Reviewed source heading');
    expect(next.fields.h1?.acknowledgeSource).toBeUndefined();
  });

  it('preserves a new linked pair and leaves source-only insertions unmapped', () => {
    const initial = buildLegacyTranslationMetadata(source, target);
    const nextSource = {
      ...source,
      bodyHtml: `${source.bodyHtml}<p data-block-id="s3">Linked addition</p><h2 data-block-id="s4">Source only</h2>`
    };
    const nextTarget = {
      ...target,
      bodyHtml: `${target.bodyHtml}<p data-block-id="t3">Verknüpfte Ergänzung</p>`
    };
    const submitted = {
      ...initial.blocks,
      t3: { sourceBlockId: 's3', status: 'translated' as const }
    };
    const next = reconcilePairedTranslationMetadata({
      currentSource: source,
      nextSource,
      currentTarget: target,
      nextTarget,
      existingBlocks: initial.blocks,
      existingFields: initial.fields,
      submittedBlocks: submitted,
      submittedFields: initial.fields
    });

    expect(next.blocks.t3.sourceBlockId).toBe('s3');
    expect(next.blocks.t3.status).toBe('translated');
    expect(
      Object.values(next.blocks).some((unit) => unit.sourceBlockId === 's4')
    ).toBe(false);
    expect(
      translationNeedsAttention(
        nextSource,
        nextTarget,
        next.blocks,
        next.fields
      )
    ).toBe(true);
  });
});

describe('translation HTML units', () => {
  it('parses nested content as one top-level block and can retain a target ID', () => {
    const blocks = parseTranslationBlocks(
      '<ul data-block-id="one"><li><p>Nested</p></li></ul><p data-block-id="two">Text</p>'
    );
    expect(blocks.map((block) => block.id)).toEqual(['one', 'two']);
    expect(replaceTranslationBlockId(blocks[0].html, 'target')).toContain(
      'data-block-id="target"'
    );
  });
});

describe('translation publication policy', () => {
  it('keeps review optional, advisory, or required without changing metadata', () => {
    const metadata = buildLegacyTranslationMetadata(source, target);

    const open = evaluateTranslationReview(
      source,
      target,
      metadata.blocks,
      metadata.fields,
      'open'
    );
    const advisory = evaluateTranslationReview(
      source,
      target,
      metadata.blocks,
      metadata.fields,
      'advisory'
    );
    const acknowledged = evaluateTranslationReview(
      source,
      target,
      metadata.blocks,
      metadata.fields,
      'advisory',
      true
    );
    const required = evaluateTranslationReview(
      source,
      target,
      metadata.blocks,
      metadata.fields,
      'required'
    );

    expect(open).toMatchObject({
      hasWarnings: true,
      canPublish: true,
      requiresAcknowledgement: false,
      guidanceCode: 'page.translation_review_optional'
    });
    expect(advisory).toMatchObject({
      hasWarnings: true,
      canPublish: false,
      requiresAcknowledgement: true,
      guidanceCode: 'page.translation_review_recommended'
    });
    expect(acknowledged).toMatchObject({
      hasWarnings: true,
      canPublish: true,
      requiresAcknowledgement: false,
      guidanceCode: 'page.translation_review_acknowledged'
    });
    expect(required).toMatchObject({
      hasWarnings: true,
      canPublish: false,
      requiresAcknowledgement: false,
      guidanceCode: 'page.translation_review_required'
    });
  });

  it('allows required publication after every linked field and block is reviewed', () => {
    const metadata = buildLegacyTranslationMetadata(source, target);
    Object.values(metadata.blocks).forEach(
      (unit) => (unit.status = 'reviewed')
    );
    Object.values(metadata.fields).forEach((unit) => {
      if (unit) unit.status = 'reviewed';
    });

    expect(
      evaluateTranslationReview(
        source,
        target,
        metadata.blocks,
        metadata.fields,
        'required'
      )
    ).toMatchObject({
      hasWarnings: false,
      canPublish: true,
      reviewed: expect.any(Number),
      unreviewed: 0,
      guidanceCode: 'page.translation_review_complete'
    });
  });
});

describe('structured-field translation metadata', () => {
  const surface = northstarCmsRegistry.getEditableSurface(
    'northstar.feature-cards'
  )!;
  const structuredSource = pages.find(
    (page) => page.locale === 'en' && page.kind === 'feature-overview'
  )!;
  const structuredTarget = pages.find(
    (page) => page.locale === 'de' && page.kind === 'feature-overview'
  )!;
  const cardTitlePath =
    '/structured/surfaces/northstar.feature-cards/values/cards/items/decisions/title';
  const otherCardTitlePath =
    '/structured/surfaces/northstar.feature-cards/values/cards/items/rhythm/title';

  it('accepts only legacy keys or canonical structured paths', () => {
    expect(translationFieldPathSchema.safeParse(cardTitlePath).success).toBe(
      true
    );
    expect(translationFieldPathSchema.safeParse('h1').success).toBe(true);
    expect(
      translationFieldPathSchema.safeParse('/arbitrary/runtime/key').success
    ).toBe(false);
  });

  it('derives localized units from schemas and stable item IDs', () => {
    const metadata = buildLegacyTranslationMetadata(
      structuredSource,
      structuredTarget,
      undefined,
      undefined,
      { surfaces: [surface] }
    );

    expect(metadata.fields).toHaveProperty(
      '/structured/surfaces/northstar.feature-cards/values/label'
    );
    expect(metadata.fields).toHaveProperty(cardTitlePath);
    expect(metadata.fields).toHaveProperty(
      '/structured/surfaces/northstar.feature-cards/values/cards/items/decisions/description'
    );
    expect(
      Object.keys(metadata.fields).some((path) => path.endsWith('/number'))
    ).toBe(false);
  });

  it('marks only the changed structured unit outdated', () => {
    const initial = buildLegacyTranslationMetadata(
      structuredSource,
      structuredTarget,
      undefined,
      undefined,
      { surfaces: [surface] }
    );
    Object.values(initial.fields).forEach((unit) => {
      if (unit) unit.status = 'reviewed';
    });
    const changedSource = structuredClone(structuredSource);
    const cards = changedSource.structuredContent!.surfaces[surface.id].values
      .cards as Array<Record<string, unknown>>;
    cards[0].title = 'A revised source title';

    const next = markTranslationMetadataOutdated(
      changedSource,
      structuredTarget,
      initial.blocks,
      initial.fields,
      [surface]
    );

    expect(next.fields[cardTitlePath]?.status).toBe('outdated');
    expect(next.fields[otherCardTitlePath]?.status).toBe('reviewed');
  });

  it('retains a removed collection unit as an outdated orphan', () => {
    const initial = buildLegacyTranslationMetadata(
      structuredSource,
      structuredTarget,
      undefined,
      undefined,
      { surfaces: [surface] }
    );
    const changedSource = structuredClone(structuredSource);
    const content = changedSource.structuredContent!.surfaces[surface.id];
    changedSource.structuredContent = {
      ...changedSource.structuredContent!,
      surfaces: {
        ...changedSource.structuredContent!.surfaces,
        [surface.id]: {
          ...content,
          values: {
            ...content.values,
            cards: (
              content.values.cards as Array<Record<string, unknown>>
            ).filter((card) => card.id !== 'decisions')
          }
        }
      }
    };

    const next = markTranslationMetadataOutdated(
      changedSource,
      structuredTarget,
      initial.blocks,
      initial.fields,
      [surface]
    );

    expect(next.fields[cardTitlePath]?.status).toBe('outdated');
    expect(
      translationNeedsAttention(
        changedSource,
        structuredTarget,
        next.blocks,
        next.fields,
        [surface]
      )
    ).toBe(true);
    expect(
      evaluateTranslationReview(
        changedSource,
        structuredTarget,
        next.blocks,
        next.fields,
        'required',
        false,
        [surface]
      ).counts.outdated
    ).toBeGreaterThan(0);
  });

  it('ignores submitted structured paths not derived from the schema', () => {
    const initial = buildLegacyTranslationMetadata(
      structuredSource,
      structuredTarget,
      undefined,
      undefined,
      { surfaces: [surface] }
    );
    const injectedPath =
      '/structured/surfaces/northstar.feature-cards/values/cards/items/injected/title';
    const next = reconcileTranslationMetadata({
      source: structuredSource,
      currentTarget: structuredTarget,
      nextTarget: structuredTarget,
      existingBlocks: initial.blocks,
      existingFields: initial.fields,
      submittedFields: {
        ...initial.fields,
        [injectedPath]: {
          status: 'reviewed'
        }
      },
      surfaces: [surface]
    });

    expect(next.fields[injectedPath]).toBeUndefined();
  });
});

describe('translation review decision', () => {
  // The policy arithmetic is shared by page translation and the localized
  // record store, so the whole 3 x 2 x 2 table is pinned with literal values.
  const decisions = [
    {
      policy: 'open',
      hasWarnings: false,
      acknowledged: false,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'open',
      hasWarnings: false,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'open',
      hasWarnings: true,
      acknowledged: false,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'open',
      hasWarnings: true,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'advisory',
      hasWarnings: false,
      acknowledged: false,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'advisory',
      hasWarnings: false,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'advisory',
      hasWarnings: true,
      acknowledged: false,
      requiresAcknowledgement: true,
      canPublish: false
    },
    {
      policy: 'advisory',
      hasWarnings: true,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'required',
      hasWarnings: false,
      acknowledged: false,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'required',
      hasWarnings: false,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: true
    },
    {
      policy: 'required',
      hasWarnings: true,
      acknowledged: false,
      requiresAcknowledgement: false,
      canPublish: false
    },
    {
      policy: 'required',
      hasWarnings: true,
      acknowledged: true,
      requiresAcknowledgement: false,
      canPublish: false
    }
  ] as const;

  it.each(decisions)(
    'decides $policy with warnings=$hasWarnings and acknowledged=$acknowledged',
    ({
      policy,
      hasWarnings,
      acknowledged,
      requiresAcknowledgement,
      canPublish
    }) => {
      expect(
        decideTranslationReview(policy, hasWarnings, acknowledged)
      ).toEqual({
        requiresAcknowledgement,
        canPublish
      });
    }
  );
});

describe('data block kinds in translation links', () => {
  const callToAction = (blockId: string, heading: string) =>
    serializeDataBlock({
      kind: 'call-to-action',
      schemaVersion: 1,
      values: { heading },
      blockId
    });
  const kindSource = {
    ...source,
    bodyHtml: `<p data-block-id="s1">Intro</p>${callToAction('s2', 'Join us')}`
  };
  const targetWith = (second: string) => ({
    ...target,
    bodyHtml: `<p data-block-id="t1">Einleitung</p>${second}`
  });
  const matching = targetWith(callToAction('t2', 'Machen Sie mit'));
  const otherKind = targetWith(
    serializeDataBlock({
      kind: 'feature-card',
      schemaVersion: 1,
      values: { heading: 'Machen Sie mit' },
      blockId: 't2'
    })
  );
  const plainBlock = targetWith('<p data-block-id="t2">Machen Sie mit</p>');

  /** Every unit linked and claimed as reviewed, as a client could submit. */
  function reviewedMetadata(page: typeof matching) {
    const metadata = buildLegacyTranslationMetadata(kindSource, page);
    Object.values(metadata.fields).forEach((unit) => {
      if (unit) unit.status = 'reviewed';
    });
    for (const [targetId, sourceBlockId] of [
      ['t1', 's1'],
      ['t2', 's2']
    ] as const) {
      metadata.blocks[targetId] = {
        ...metadata.blocks[targetId],
        sourceBlockId,
        status: 'reviewed'
      };
    }
    return metadata;
  }

  it('publishes a reviewed link between data blocks of the same kind', () => {
    const metadata = reviewedMetadata(matching);
    expect(
      evaluateTranslationReview(
        kindSource,
        matching,
        metadata.blocks,
        metadata.fields,
        'required'
      )
    ).toMatchObject({ canPublish: true, stale: 0 });
    expect(
      translationNeedsAttention(
        kindSource,
        matching,
        metadata.blocks,
        metadata.fields
      )
    ).toBe(false);
  });

  it.each([
    ['a data block of another kind', otherKind],
    ['a block that is not a data block', plainBlock]
  ])('flags a link from %s as outdated, whatever its status', (_, page) => {
    const metadata = reviewedMetadata(page);
    expect(
      evaluateTranslationReview(
        kindSource,
        page,
        metadata.blocks,
        metadata.fields,
        'required'
      )
    ).toMatchObject({
      canPublish: false,
      counts: { outdated: 1 },
      guidanceCode: 'page.translation_review_required'
    });
    expect(
      translationNeedsAttention(
        kindSource,
        page,
        metadata.blocks,
        metadata.fields
      )
    ).toBe(true);

    // A save cannot store the link as reviewed.
    const saved = reconcileTranslationMetadata({
      source: kindSource,
      currentTarget: page,
      nextTarget: page,
      existingBlocks: metadata.blocks,
      existingFields: metadata.fields,
      submittedBlocks: metadata.blocks
    });
    expect(saved.blocks.t2).toMatchObject({
      sourceBlockId: 's2',
      status: 'outdated'
    });
    expect(saved.blocks.t1?.status).toBe('reviewed');
    expect(
      markTranslationMetadataOutdated(
        kindSource,
        page,
        metadata.blocks,
        metadata.fields
      ).blocks.t2?.status
    ).toBe('outdated');
  });

  it('does not compare blocks that are not data blocks', () => {
    const headingSource = {
      ...source,
      bodyHtml: '<h2 data-block-id="s1">First</h2>'
    };
    const paragraphTarget = {
      ...target,
      bodyHtml: '<p data-block-id="t1">Erste</p>'
    };
    const saved = reconcileTranslationMetadata({
      source: headingSource,
      currentTarget: paragraphTarget,
      nextTarget: paragraphTarget,
      submittedBlocks: { t1: { sourceBlockId: 's1', status: 'reviewed' } }
    });
    expect(saved.blocks.t1?.status).toBe('reviewed');
  });
});
