import { randomBytes } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { createCalendarProtectedValueCodec } from '@carlinacms/module-calendar/server/protected-value-codec';
import type { CalendarProtectedValuePurpose } from '@carlinacms/module-calendar/server/protected-values';

const PURPOSES: readonly CalendarProtectedValuePurpose[] = [
  'sync-cursor',
  'provider-event-reference',
  'ical-uid',
  'provider-etag'
];

interface RingKey {
  readonly id: string;
  readonly key: string;
  readonly secret: Buffer;
}

function ringKey(id: string): RingKey {
  const secret = randomBytes(32);
  return { id, key: secret.toString('base64url'), secret };
}

function environment(
  keys: readonly RingKey[],
  activeKeyId = keys[0]!.id
): Record<string, string | undefined> {
  return {
    CALENDAR_PROTECTED_ACTIVE_KEY_ID: activeKeyId,
    CALENDAR_PROTECTED_KEYS_JSON: JSON.stringify(
      keys.map(({ id, key }) => ({ id, key }))
    )
  };
}

describe('Calendar protected-value codec', () => {
  it('encrypts purpose-separated values', async () => {
    const codec = createCalendarProtectedValueCodec(
      environment([ringKey('current')])
    );
    const protectedValue = await codec.protect('sync-cursor', 'cursor-one');
    expect(protectedValue.ciphertext).not.toContain('cursor-one');
    await expect(codec.unprotect('sync-cursor', protectedValue)).resolves.toBe(
      'cursor-one'
    );
    await expect(
      codec.unprotect('provider-etag', protectedValue)
    ).rejects.toThrow(/protected value is invalid/u);
  });

  it.each(PURPOSES)('round trips a %s value', async (purpose) => {
    const codec = createCalendarProtectedValueCodec(
      environment([ringKey('current')])
    );
    const protectedValue = await codec.protect(purpose, `value:${purpose}`);
    expect(protectedValue.keyId).toBe('current');
    await expect(codec.unprotect(purpose, protectedValue)).resolves.toBe(
      `value:${purpose}`
    );
  });

  it('unprotects a value protected under a rotated key while that key stays in the ring', async () => {
    const current = ringKey('current');
    const retiring = ringKey('retiring');
    const before = createCalendarProtectedValueCodec(
      environment([retiring, current], 'retiring')
    );
    const protectedValue = await before.protect('ical-uid', 'uid-one');
    expect(protectedValue.keyId).toBe('retiring');

    const after = createCalendarProtectedValueCodec(
      environment([current, retiring], 'current')
    );
    await expect(after.unprotect('ical-uid', protectedValue)).resolves.toBe(
      'uid-one'
    );

    const withoutRetiring = createCalendarProtectedValueCodec(
      environment([current], 'current')
    );
    await expect(
      withoutRetiring.unprotect('ical-uid', protectedValue)
    ).rejects.toThrow(/protected value key is unavailable/u);
  });

  it('claims every key in ring order under calendar.protected-values', () => {
    const first = ringKey('first');
    const second = ringKey('second');
    const claimKeys = vi.fn();
    createCalendarProtectedValueCodec(
      environment([first, second], 'first'),
      claimKeys
    );
    expect(claimKeys).toHaveBeenCalledTimes(1);
    expect(claimKeys).toHaveBeenCalledWith('calendar.protected-values', [
      first.secret,
      second.secret
    ]);
  });

  it('claims nothing when the active key is missing from the ring', () => {
    const claimKeys = vi.fn();
    expect(() =>
      createCalendarProtectedValueCodec(
        environment([ringKey('current')], 'missing'),
        claimKeys
      )
    ).toThrow(/CALENDAR_PROTECTED_ACTIVE_KEY_ID is not in the key ring\./u);
    expect(claimKeys).not.toHaveBeenCalled();
  });

  it('claims nothing when a key is invalid', () => {
    const claimKeys = vi.fn();
    expect(() =>
      createCalendarProtectedValueCodec(
        {
          CALENDAR_PROTECTED_ACTIVE_KEY_ID: 'current',
          CALENDAR_PROTECTED_KEYS_JSON: JSON.stringify([
            { id: 'current', key: 'weak' }
          ])
        },
        claimKeys
      )
    ).toThrow(/Calendar protected-value configuration is invalid/u);
    expect(claimKeys).not.toHaveBeenCalled();
  });
});
