import { describe, expect, it } from 'vitest';
import {
  anonymousEditorialKeys,
  projectAnonymousPublicData
} from '@carlinacms/sveltekit/server/public-data';

describe('anonymous public route projection', () => {
  it('removes editorial, translation, and concurrency state recursively', () => {
    const input = {
      page: {
        id: 'page-1',
        h1: 'Public heading',
        needsReview: true,
        translationStatus: 'needs_review',
        translationBlockState: {
          block: { status: 'outdated' }
        },
        sourcePageId: 'source-page',
        lockVersion: 7
      },
      modules: {
        people: {
          members: [
            {
              id: 'person-1',
              name: 'Public person',
              creditPending: true,
              needsReview: true,
              sourceContentHash: 'private-hash',
              sourceSnapshot: { name: 'Old name' },
              lockVersion: 3
            }
          ]
        }
      },
      translationReviewPolicy: 'required',
      editableSurfaces: [{ id: 'page.cards' }],
      publicValue: 'preserved'
    };

    expect(projectAnonymousPublicData(input)).toEqual({
      page: {
        id: 'page-1',
        h1: 'Public heading'
      },
      modules: {
        people: {
          members: [
            {
              id: 'person-1',
              name: 'Public person'
            }
          ]
        }
      },
      publicValue: 'preserved'
    });
  });

  it('keeps the protected key contract explicit and immutable', () => {
    expect(anonymousEditorialKeys).toContain('needsReview');
    expect(anonymousEditorialKeys).toContain('translationStatus');
    expect(anonymousEditorialKeys).toContain('lockVersion');
    expect(Object.isFrozen(anonymousEditorialKeys)).toBe(true);
  });
});
