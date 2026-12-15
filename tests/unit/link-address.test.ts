import { page } from '$app/state';
import { afterEach, describe, expect, it } from 'vitest';
import {
  linkAddressProblem,
  normaliseLinkAddress
} from '@carlinacms/sveltekit/editor/link-address';

describe('link addresses an editor types', () => {
  afterEach(() => {
    page.data = {};
  });
  it('adds the scheme a bare address implies', () => {
    expect(normaliseLinkAddress(' name@example.org ')).toBe(
      'mailto:name@example.org'
    );
    expect(normaliseLinkAddress('+44 20 7946 0000')).toBe('tel:+442079460000');
    expect(normaliseLinkAddress('example.org/visit?day=1')).toBe(
      'https://example.org/visit?day=1'
    );
    expect(normaliseLinkAddress('www.example.org')).toBe(
      'https://www.example.org'
    );
    expect(normaliseLinkAddress('münchen.de/rathaus')).toBe(
      'https://münchen.de/rathaus'
    );
  });

  it('dials a number written with a trunk zero, and leaves dates alone', () => {
    expect(normaliseLinkAddress('+44 (0)20 7946 0958')).toBe(
      'tel:+442079460958'
    );
    expect(normaliseLinkAddress('020 7946 0958')).toBe('tel:02079460958');
    expect(normaliseLinkAddress('12.12.2024')).toBe('12.12.2024');
  });

  it('keeps addresses that are already complete or not recognised', () => {
    for (const address of [
      '/en/contact',
      'https://example.org',
      'mailto:name@example.org',
      'tel:+48123456789',
      'en/contact',
      'javascript:alert(1)',
      '12345'
    ])
      expect(normaliseLinkAddress(address)).toBe(address);
  });

  it('refuses what a link may not store, in plain words', () => {
    expect(linkAddressProblem('')).toBe('Type an address.');
    expect(linkAddressProblem('javascript:alert(1)')).toMatch(
      /page on this site, or a full web/
    );
    expect(linkAddressProblem('//example.org')).toBeDefined();
    expect(linkAddressProblem('/en/contact')).toBeUndefined();
    expect(linkAddressProblem('https://example.org')).toBeUndefined();
    expect(linkAddressProblem(`https://example.org/${'a'.repeat(1000)}`)).toBe(
      'Use an address of at most 1,000 characters.'
    );
  });

  it('names the kinds of address a field allows', () => {
    expect(
      linkAddressProblem('https://example.org', ['internal', 'mailto'])
    ).toBe('This link can only go to a page on this site or an email address.');
    expect(
      linkAddressProblem('mailto:a@example.org', ['internal', 'mailto'])
    ).toBeUndefined();
    expect(
      linkAddressProblem('tel:+48123456789', ['internal', 'https', 'mailto'])
    ).toBe(
      'This link can only go to a page on this site, a web address, or an email address.'
    );
  });

  it('answers in Polish when the interface language is Polish', () => {
    page.data.interfaceLanguage = 'pl';

    expect(linkAddressProblem('')).toBe('Wpisz adres.');
    expect(linkAddressProblem('javascript:alert(1)')).toContain(
      'pełnego adresu internetowego'
    );
    expect(linkAddressProblem(`https://example.org/${'a'.repeat(1000)}`)).toBe(
      'Adres jest za długi. Limit znaków: 1000.'
    );
    expect(
      linkAddressProblem('https://example.org', ['internal', 'mailto'])
    ).toBe(
      'Dozwolone cele tego linku: strona w tej witrynie lub adres e-mail.'
    );
    expect(linkAddressProblem('/en/contact')).toBeUndefined();
  });
});
