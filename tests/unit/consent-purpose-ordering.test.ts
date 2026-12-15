import { describe, expect, it } from 'vitest';
import {
  projectConsentPurposeState,
  type ConsentPurposeEventRecord
} from '@carlinacms/module-consent/server/contracts';

const occurredAt = new Date('2026-08-24T12:00:00.000Z');

function event(
  id: string,
  subjectSequence: number,
  action: ConsentPurposeEventRecord['action']
): ConsentPurposeEventRecord {
  return {
    id,
    subjectId: 'subject-1',
    purposeId: 'purpose-analytics',
    action,
    notice: null,
    channelCode: 'web',
    requestId: `request-${subjectSequence}`,
    subjectSequence,
    occurredAt,
    createdAt: occurredAt
  };
}

describe('Consent purpose projection ordering', () => {
  it('uses subject acceptance sequence, never an opaque event ID, to break timestamp ties', () => {
    const earlierWithLargerId = event('z-opaque-id', 41, 'granted');
    const laterWithSmallerId = event('a-opaque-id', 42, 'withdrawn');

    expect(
      projectConsentPurposeState([laterWithSmallerId, earlierWithLargerId])
    ).toEqual([
      {
        purposeId: 'purpose-analytics',
        active: false,
        latestEventId: 'a-opaque-id',
        latestOccurredAt: occurredAt
      }
    ]);
  });
});
