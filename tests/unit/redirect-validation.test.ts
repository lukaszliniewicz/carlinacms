import { describe, expect, it } from 'vitest';
import {
  createsRedirectLoop,
  internalRedirectPath
} from '@carlinacms/sveltekit/server/redirect-validation';

describe('redirect validation', () => {
  it('accepts internal paths and rejects external, header-injection and ambiguous URL inputs', () => {
    expect(internalRedirectPath('/en/old-page')).toBe('/en/old-page');
    for (const value of [
      'https://example.com',
      '//example.com',
      '/path?next=/admin',
      '/path#fragment',
      '/path\r\nLocation: https://example.com'
    ]) {
      expect(internalRedirectPath(value)).toBeNull();
    }
  });

  it('detects direct and multi-hop loops while ignoring inactive redirects', () => {
    const existing = [
      { id: 'one', fromPath: '/one', toPath: '/two', active: true },
      { id: 'two', fromPath: '/two', toPath: '/three', active: true },
      { id: 'off', fromPath: '/off', toPath: '/new', active: false }
    ];
    expect(
      createsRedirectLoop(existing, {
        fromPath: '/three',
        toPath: '/one',
        active: true
      })
    ).toBe(true);
    expect(
      createsRedirectLoop(existing, {
        fromPath: '/three',
        toPath: '/done',
        active: true
      })
    ).toBe(false);
    expect(
      createsRedirectLoop(existing, {
        fromPath: '/new',
        toPath: '/off',
        active: true
      })
    ).toBe(false);
  });

  it('replaces the edited edge before checking the graph', () => {
    const existing = [
      { id: 'one', fromPath: '/one', toPath: '/two', active: true }
    ];
    expect(
      createsRedirectLoop(existing, {
        id: 'one',
        fromPath: '/one',
        toPath: '/done',
        active: true
      })
    ).toBe(false);
  });
});
