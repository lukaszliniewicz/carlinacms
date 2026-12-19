import { describe, expect, it } from 'vitest';
import {
  MAXIMUM_ENVIRONMENT_VALUE_LENGTH,
  createConfigurationReader
} from '@carlinacms/sveltekit/server/configuration';

const reader = createConfigurationReader('Example');

describe('configuration reader', () => {
  it('names its owner in every error', () => {
    expect(() => reader.fail('a reason')).toThrow(
      'Example configuration is invalid: a reason'
    );
  });

  it('requires a bounded, trimmed, non-empty environment value', () => {
    expect(reader.required({ NAME: 'value' }, 'NAME')).toBe('value');
    for (const source of [
      {},
      { NAME: '' },
      { NAME: ' ' },
      { NAME: ' padded ' },
      { NAME: 'x'.repeat(MAXIMUM_ENVIRONMENT_VALUE_LENGTH + 1) }
    ]) {
      expect(() => reader.required(source, 'NAME')).toThrow(
        'NAME must be configured.'
      );
    }
  });

  it('decodes canonical unpadded base64url keys within the byte bounds', () => {
    const key = Buffer.alloc(32, 7).toString('base64url');
    expect(reader.decodeKey(key, 'KEY')).toEqual(Buffer.alloc(32, 7));
    expect(() => reader.decodeKey(`${key}=`, 'KEY')).toThrow(
      'KEY must be unpadded base64url.'
    );
    expect(() => reader.decodeKey(42, 'KEY')).toThrow(
      'KEY must be unpadded base64url.'
    );
    expect(() =>
      reader.decodeKey(Buffer.alloc(31, 7).toString('base64url'), 'KEY')
    ).toThrow('KEY must encode 32-64 random bytes.');
    expect(() =>
      reader.decodeKey(Buffer.alloc(65, 7).toString('base64url'), 'KEY')
    ).toThrow('KEY must encode 32-64 random bytes.');
  });

  it('takes caller byte bounds for keys that are not 32-64 bytes', () => {
    const key = Buffer.alloc(128, 3).toString('base64url');
    expect(
      reader.decodeKey(key, 'TOKEN', { minimumBytes: 32, maximumBytes: 128 })
    ).toEqual(Buffer.alloc(128, 3));
    expect(() => reader.decodeKey(key, 'TOKEN', { maximumBytes: 64 })).toThrow(
      'TOKEN must encode 32-64 random bytes.'
    );
  });

  it('recognises plain objects only', () => {
    expect(reader.isPlainObject({})).toBe(true);
    expect(reader.isPlainObject([])).toBe(false);
    expect(reader.isPlainObject(null)).toBe(false);
    expect(reader.isPlainObject('value')).toBe(false);
  });
});
