import { describe, expect, it } from 'vitest';

import {
  isLatestBookingRefundReport,
  outstandingBookingRefundReports
} from '../../packages/modules/booking/src/server/refund-reports';

const failure = { outcome: 'refund-failed' };
const find = { outcome: 'refund-found' };

describe('reports about a refund', () => {
  it.each([
    ['a first failure', undefined, 'failed', [{ ...failure, occurrence: 1 }]],
    ['a known failure', [1, 0], 'failed', []],
    ['a find', [1, 0], 'accepted', [{ ...find, occurrence: 1 }]],
    ['a known find', [1, 1], 'accepted', []],
    ['a new failure', [1, 1], 'failed', [{ ...failure, occurrence: 2 }]],
    ['a new find', [2, 1], 'accepted', [{ ...find, occurrence: 2 }]],
    ['a refund like any other', undefined, 'accepted', []],
    [
      'a find that came before the first report',
      undefined,
      'attested before',
      [
        { ...failure, occurrence: 1, superseded: true },
        { ...find, occurrence: 1 }
      ]
    ],
    ['the same once it is known', [1, 1], 'attested before', []]
  ] as const)(
    'says what is left to say about %s',
    (_, counts, now, expected) => {
      expect(
        outstandingBookingRefundReports(
          counts && { failed: counts[0], found: counts[1] },
          {
            failed: now === 'failed',
            attestedAbsentBefore: now === 'attested before'
          }
        )
      ).toEqual(expected);
    }
  );

  it('knows which report is the latest', () => {
    const latest = (failed: number, found: number) =>
      (['failure', 'found'] as const).flatMap((about) =>
        [1, 2]
          .filter((occurrence) =>
            isLatestBookingRefundReport({ failed, found }, about, occurrence)
          )
          .map((occurrence) => `${about} ${occurrence}`)
      );
    expect(latest(1, 0)).toEqual(['failure 1']);
    expect(latest(1, 1)).toEqual(['found 1']);
    expect(latest(2, 1)).toEqual(['failure 2']);
    expect(latest(2, 2)).toEqual(['found 2']);
  });
});
