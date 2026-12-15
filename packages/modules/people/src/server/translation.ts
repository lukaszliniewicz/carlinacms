import { createHash } from 'node:crypto';
import type {
  TranslationReviewPolicy,
  TranslationStatus
} from '@carlinacms/core/content-types';
import { decideTranslationReview } from '@carlinacms/sveltekit/server/content/translation-metadata';

export type TeamTranslationSourceSnapshot = {
  name: string;
  summary: string;
  biographyHtml: string;
  portraitAlt: string;
};

type TeamLike = Partial<TeamTranslationSourceSnapshot>;

export function teamTranslationSourceSnapshot(
  member: TeamLike
): TeamTranslationSourceSnapshot {
  return {
    name: String(member.name ?? ''),
    summary: String(member.summary ?? ''),
    biographyHtml: String(member.biographyHtml ?? ''),
    portraitAlt: String(member.portraitAlt ?? '')
  };
}

export function teamTranslationSourceHash(member: TeamLike) {
  const snapshot = teamTranslationSourceSnapshot(member);
  return createHash('sha256')
    .update(
      JSON.stringify(snapshot).normalize('NFC').replace(/\s+/g, ' ').trim()
    )
    .digest('hex');
}

export type TeamTranslationReviewSummary = {
  policy: TranslationReviewPolicy;
  status: TranslationStatus;
  hasWarnings: boolean;
  requiresAcknowledgement: boolean;
  canPublish: boolean;
  guidance: string;
};

/**
 * Guidance copy for one review decision.
 *
 * The policy arithmetic belongs to the engine's `decideTranslationReview`; this
 * function only names the units People reviews.
 */
export function teamTranslationReviewGuidance(
  policy: TranslationReviewPolicy,
  hasWarnings: boolean,
  acknowledged: boolean
): string {
  return !hasWarnings
    ? 'This team translation is current and reviewed.'
    : policy === 'open'
      ? 'Review is optional. This team translation can be published now.'
      : policy === 'advisory'
        ? acknowledged
          ? 'Review suggestions were acknowledged for this publication.'
          : 'Review is recommended. Confirm “publish anyway” to continue.'
        : 'Review is required. Mark this team translation reviewed before publishing.';
}

export function evaluateTeamTranslationReview(
  policy: TranslationReviewPolicy,
  status: TranslationStatus,
  needsReview: boolean,
  acknowledged = false
): TeamTranslationReviewSummary {
  const hasWarnings = needsReview || status !== 'current';
  return {
    policy,
    status,
    hasWarnings,
    ...decideTranslationReview(policy, hasWarnings, acknowledged),
    guidance: teamTranslationReviewGuidance(policy, hasWarnings, acknowledged)
  };
}
