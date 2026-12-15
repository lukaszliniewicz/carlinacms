import { describe, expect, it } from 'vitest';
import {
  evaluateTeamTranslationReview,
  teamTranslationSourceHash,
  teamTranslationSourceSnapshot
} from '@carlinacms/module-people/server/translation';

describe('team translation tracking', () => {
  const source = {
    name: 'Source name',
    summary: 'Source summary',
    biographyHtml: '<p>Source biography</p>',
    portraitAlt: 'Portrait of the source person'
  };

  it('creates a stable source snapshot and changes its hash for linguistic edits', () => {
    expect(teamTranslationSourceSnapshot(source)).toEqual(source);
    expect(teamTranslationSourceHash({ ...source })).toBe(
      teamTranslationSourceHash(source)
    );
    expect(
      teamTranslationSourceHash({ ...source, summary: 'Changed summary' })
    ).not.toBe(teamTranslationSourceHash(source));
  });

  it('applies open, advisory, and required policies consistently', () => {
    expect(
      evaluateTeamTranslationReview('open', 'outdated', true)
    ).toMatchObject({
      hasWarnings: true,
      canPublish: true,
      requiresAcknowledgement: false
    });
    expect(
      evaluateTeamTranslationReview('advisory', 'needs_review', true)
    ).toMatchObject({
      canPublish: false,
      requiresAcknowledgement: true
    });
    expect(
      evaluateTeamTranslationReview('advisory', 'needs_review', true, true)
    ).toMatchObject({
      canPublish: true,
      requiresAcknowledgement: false
    });
    expect(
      evaluateTeamTranslationReview('required', 'outdated', true, true)
    ).toMatchObject({
      canPublish: false,
      requiresAcknowledgement: false
    });
    expect(
      evaluateTeamTranslationReview('required', 'current', false)
    ).toMatchObject({
      hasWarnings: false,
      canPublish: true
    });
  });
});
