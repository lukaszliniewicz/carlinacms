import { describe, expect, it } from 'vitest';
import {
  decodeDateIdCursor,
  decodeFeaturedDateIdCursor,
  encodeDateIdCursor,
  encodeFeaturedDateIdCursor
} from '@carlinacms/sveltekit/server/keyset-cursor';

describe('date/id keyset cursors', () => {
  it('round trips without exposing mutable offsets', () => {
    const at = new Date('2026-07-17T09:30:00.000Z');
    expect(
      decodeDateIdCursor(encodeDateIdCursor({ at, id: 'entry-42' }))
    ).toEqual({ at, id: 'entry-42' });
  });

  it.each(['', 'not-json', Buffer.from('{}').toString('base64url')])(
    'rejects malformed cursor %j',
    (value) => {
      expect(decodeDateIdCursor(value)).toBeUndefined();
    }
  );

  it('preserves featured ordering state for article pagination', () => {
    const cursor = {
      featured: true,
      at: new Date('2026-07-17T09:30:00.000Z'),
      id: 'featured-1'
    };
    expect(
      decodeFeaturedDateIdCursor(encodeFeaturedDateIdCursor(cursor))
    ).toEqual(cursor);
  });
});
