// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  publicationReviewDecision,
  requiredTranslationFieldKeys,
  translationReviewPending,
  type PublicationReviewPrompt,
  type TranslationReviewState
} from '@carlinacms/sveltekit/editor/translation-review';
import type { PageEditorFieldId } from '@carlinacms/core/page-editor-profile';
import type {
  TranslationBlockState,
  TranslationFieldState,
  TranslationUnitStatus
} from '@carlinacms/core/content-types';

const allRequiredFields = [
  'h1',
  'introduction',
  'heroVariant',
  'heroAlt',
  'seoTitle',
  'metaDescription',
  'socialTitle',
  'socialDescription',
  'socialImageAlt'
];

function reviewedFieldState(
  keys: readonly string[] = allRequiredFields
): TranslationFieldState {
  return Object.fromEntries(
    keys.map((key) => [key, { status: 'reviewed' as const }])
  );
}

function makeState(
  overrides: Partial<TranslationReviewState> = {}
): TranslationReviewState {
  return {
    isTranslation: true,
    requiredFields: allRequiredFields,
    structuredPaths: [],
    fieldState: reviewedFieldState(),
    checkBlocks: true,
    blockState: {},
    sourceBodyHtml: '',
    ...overrides
  };
}

describe('requiredTranslationFieldKeys', () => {
  const only = (wanted: PageEditorFieldId) => (field: PageEditorFieldId) =>
    field === wanted;

  it('maps heading to h1', () => {
    expect(requiredTranslationFieldKeys(only('heading'))).toEqual(['h1']);
  });

  it('maps introduction to introduction', () => {
    expect(requiredTranslationFieldKeys(only('introduction'))).toEqual([
      'introduction'
    ]);
  });

  it('maps hero to heroVariant and heroAlt', () => {
    expect(requiredTranslationFieldKeys(only('hero'))).toEqual([
      'heroVariant',
      'heroAlt'
    ]);
  });

  it('maps seo to its five keys', () => {
    expect(requiredTranslationFieldKeys(only('seo'))).toEqual([
      'seoTitle',
      'metaDescription',
      'socialTitle',
      'socialDescription',
      'socialImageAlt'
    ]);
  });

  it('keeps the current order when every page field is enabled', () => {
    expect(requiredTranslationFieldKeys(() => true)).toEqual(allRequiredFields);
  });

  it('drops disabled fields', () => {
    expect(requiredTranslationFieldKeys((field) => field !== 'hero')).toEqual([
      'h1',
      'introduction',
      'seoTitle',
      'metaDescription',
      'socialTitle',
      'socialDescription',
      'socialImageAlt'
    ]);
    expect(requiredTranslationFieldKeys(() => false)).toEqual([]);
  });
});

describe('translationReviewPending', () => {
  it('returns false for a page that is not a translation, even with unreviewed state', () => {
    expect(
      translationReviewPending(
        makeState({
          isTranslation: false,
          fieldState: {},
          blockState: {
            block1: { sourceBlockId: 'source1', status: 'translated' }
          },
          sourceBodyHtml: '<p data-block-id="source1">Text</p>'
        })
      )
    ).toBe(false);
  });

  it.each(allRequiredFields)(
    'returns true when required field %s has no state',
    (key) => {
      const fieldState = reviewedFieldState();
      delete fieldState[key];
      expect(translationReviewPending(makeState({ fieldState }))).toBe(true);
    }
  );

  it.each(['copied', 'translated', 'outdated', 'missing'] as const)(
    'returns true when a required field status is %s',
    (status: TranslationUnitStatus) => {
      expect(
        translationReviewPending(
          makeState({
            fieldState: {
              ...reviewedFieldState(),
              h1: { status }
            }
          })
        )
      ).toBe(true);
    }
  );

  it('returns true for an unreviewed structured path', () => {
    expect(
      translationReviewPending(
        makeState({ structuredPaths: ['faq.items.0.answer'] })
      )
    ).toBe(true);
    expect(
      translationReviewPending(
        makeState({
          structuredPaths: ['faq.items.0.answer'],
          fieldState: {
            ...reviewedFieldState(),
            'faq.items.0.answer': { status: 'translated' }
          }
        })
      )
    ).toBe(true);
    expect(
      translationReviewPending(
        makeState({
          structuredPaths: ['faq.items.0.answer'],
          fieldState: {
            ...reviewedFieldState(),
            'faq.items.0.answer': { status: 'reviewed' }
          }
        })
      )
    ).toBe(false);
  });

  it('returns true when a block state is not reviewed', () => {
    const blockState: TranslationBlockState = {
      block1: { sourceBlockId: 'source1', status: 'translated' }
    };
    expect(translationReviewPending(makeState({ blockState }))).toBe(true);
  });

  it('returns true when a double-quoted source block id has no matching state', () => {
    expect(
      translationReviewPending(
        makeState({
          blockState: {
            block1: { sourceBlockId: 'other', status: 'reviewed' }
          },
          sourceBodyHtml: '<p data-block-id="source1">Text</p>'
        })
      )
    ).toBe(true);
  });

  it('returns true when a single-quoted source block id has no matching state', () => {
    expect(
      translationReviewPending(
        makeState({
          blockState: {
            block1: { sourceBlockId: 'other', status: 'reviewed' }
          },
          sourceBodyHtml: "<p data-block-id='source1'>Text</p>"
        })
      )
    ).toBe(true);
  });

  it('ignores blocks when checkBlocks is false', () => {
    expect(
      translationReviewPending(
        makeState({
          checkBlocks: false,
          blockState: {
            block1: { sourceBlockId: 'other', status: 'translated' }
          },
          sourceBodyHtml: '<p data-block-id="source1">Text</p>'
        })
      )
    ).toBe(false);
  });

  it('returns false when everything is reviewed', () => {
    expect(
      translationReviewPending(
        makeState({
          structuredPaths: ['faq.items.0.answer'],
          fieldState: {
            ...reviewedFieldState(),
            'faq.items.0.answer': { status: 'reviewed' }
          },
          blockState: {
            block1: { sourceBlockId: 'source1', status: 'reviewed' },
            block2: { sourceBlockId: 'source2', status: 'reviewed' }
          },
          sourceBodyHtml:
            '<p data-block-id="source1">One</p><p data-block-id=\'source2\'>Two</p>'
        })
      )
    ).toBe(false);
  });
});

describe('publicationReviewDecision', () => {
  function makePrompt(confirmResult = true): PublicationReviewPrompt & {
    alert: ReturnType<typeof vi.fn>;
    confirm: ReturnType<typeof vi.fn>;
  } {
    return {
      alert: vi.fn(() => undefined),
      confirm: vi.fn(() => confirmResult)
    };
  }

  it('returns an empty string when nothing is pending', () => {
    const prompt = makePrompt();
    expect(publicationReviewDecision(false, 'required', prompt)).toBe('');
    expect(publicationReviewDecision(false, 'advisory', prompt)).toBe('');
    expect(prompt.alert).not.toHaveBeenCalled();
    expect(prompt.confirm).not.toHaveBeenCalled();
  });

  it('returns an empty string under the open policy even when pending', () => {
    const prompt = makePrompt();
    expect(publicationReviewDecision(true, 'open', prompt)).toBe('');
    expect(prompt.alert).not.toHaveBeenCalled();
    expect(prompt.confirm).not.toHaveBeenCalled();
  });

  it('alerts with the exact message and returns null under the required policy', () => {
    const prompt = makePrompt();
    expect(publicationReviewDecision(true, 'required', prompt)).toBeNull();
    expect(prompt.alert).toHaveBeenCalledTimes(1);
    expect(prompt.alert).toHaveBeenCalledWith(
      'This site requires translation review before publication. Mark the remaining fields and blocks as reviewed first.'
    );
    expect(prompt.confirm).not.toHaveBeenCalled();
  });

  it('returns publish_anyway when the editor confirms under the advisory policy', () => {
    const prompt = makePrompt(true);
    expect(publicationReviewDecision(true, 'advisory', prompt)).toBe(
      'publish_anyway'
    );
    expect(prompt.confirm).toHaveBeenCalledTimes(1);
    expect(prompt.confirm).toHaveBeenCalledWith(
      'Some translated items are not marked reviewed. Publish this version anyway?'
    );
    expect(prompt.alert).not.toHaveBeenCalled();
  });

  it('returns null when the editor declines under the advisory policy', () => {
    const prompt = makePrompt(false);
    expect(publicationReviewDecision(true, 'advisory', prompt)).toBeNull();
    expect(prompt.confirm).toHaveBeenCalledTimes(1);
    expect(prompt.confirm).toHaveBeenCalledWith(
      'Some translated items are not marked reviewed. Publish this version anyway?'
    );
    expect(prompt.alert).not.toHaveBeenCalled();
  });
});
