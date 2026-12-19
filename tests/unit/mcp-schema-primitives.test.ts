import { describe, expect, it } from 'vitest';
import {
  containsControlCharacters,
  opaqueString,
  tokenPattern,
  utcTimestampPattern,
  uuidV4,
  uuidV4CaseInsensitive
} from '@carlinacms/agent/mcp/schemas';

describe('MCP schema primitives', () => {
  it('accepts a bounded, trimmed string without control characters', () => {
    const schema = opaqueString(5);
    expect(schema.safeParse('abc').success).toBe(true);
    for (const value of [
      '',
      ' abc',
      'abc ',
      'abcdef',
      'a\u0000b',
      'a\u007fb'
    ]) {
      expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(
        false
      );
    }
    expect(containsControlCharacters('plain')).toBe(false);
    expect(containsControlCharacters('a\nb')).toBe(true);
    expect(containsControlCharacters('a\u007fb')).toBe(true);
  });

  it('keeps the token grammar shared by the modules', () => {
    for (const value of ['a', 'A1', 'a.b_c:d-e']) {
      expect(tokenPattern.test(value), value).toBe(true);
    }
    for (const value of ['', '.a', '-a', 'a b', 'a/b']) {
      expect(tokenPattern.test(value), value).toBe(false);
    }
  });

  it('matches only a lexical UTC timestamp', () => {
    expect(utcTimestampPattern.test('2026-12-31T23:59:59Z')).toBe(true);
    expect(utcTimestampPattern.test('2026-12-31T23:59:59.123Z')).toBe(true);
    // Existence of the date is a caller's refinement, not the shared grammar.
    expect(utcTimestampPattern.test('2026-02-30T10:00:00Z')).toBe(true);
    for (const value of [
      '2026-12-31T23:59:59.1234Z',
      '2026-12-31 23:59:59Z',
      '2026-12-31T23:59:59+01:00'
    ]) {
      expect(utcTimestampPattern.test(value), value).toBe(false);
    }
  });

  it('offers the lower-case and case-insensitive UUIDv4 forms separately', () => {
    const lower = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const upper = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    expect(uuidV4.test(lower)).toBe(true);
    expect(uuidV4.test(upper)).toBe(false);
    expect(uuidV4CaseInsensitive.test(lower)).toBe(true);
    expect(uuidV4CaseInsensitive.test(upper)).toBe(true);
    expect(uuidV4.test('aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaaaa')).toBe(false);
  });
});
