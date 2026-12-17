import { describe, expect, it } from 'vitest';
import {
  createsRedirectLoop,
  internalRedirectPath,
  routedRedirectSource,
  sameRoutedAddress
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

  it('reads a source as routing reads it: escapes decoded, trailing slashes dropped', () => {
    expect(routedRedirectSource('/en/about')).toBe('/en/about');
    expect(routedRedirectSource('/en/about/')).toBe('/en/about');
    expect(routedRedirectSource('/en/about//')).toBe('/en/about');
    expect(routedRedirectSource('/en/')).toBe('/en');
    expect(routedRedirectSource('/')).toBe('/');
    expect(routedRedirectSource('/en/%61bout')).toBe('/en/about');
    expect(routedRedirectSource('/%65n/about/')).toBe('/en/about');
    expect(routedRedirectSource('/pl/za%C5%BC%C3%B3%C5%82%C4%87')).toBe(
      '/pl/zażółć'
    );
    // An escaped percent stays escaped, and an escaped slash is not a
    // separator, as SvelteKit decodes a path.
    expect(routedRedirectSource('/en/100%25')).toBe('/en/100%25');
    expect(routedRedirectSource('/en%2Fabout')).toBe('/en%2Fabout');
    // A malformed escape is kept: routing refuses the request.
    expect(routedRedirectSource('/en/%E0%A4%A')).toBe('/en/%E0%A4%A');
  });

  it('compares addresses as the case- and accent-insensitive columns do', () => {
    expect(sameRoutedAddress('/EN/About', '/en/about')).toBe(true);
    expect(sameRoutedAddress('/en/abóut', '/en/about')).toBe(true);
    expect(sameRoutedAddress('/en/about-us', '/en/about')).toBe(false);
  });
});
