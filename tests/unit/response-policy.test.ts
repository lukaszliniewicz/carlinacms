import { describe, expect, it } from 'vitest';
import { applyResponsePrivacyPolicy } from '@carlinacms/sveltekit/server/response-policy';

describe('site response privacy policy', () => {
  it('preserves calendar privacy and archive restrictions on success and 304', () => {
    for (const status of [200, 304]) {
      const response = new Response(null, {
        status,
        headers: {
          'Referrer-Policy': 'no-referrer',
          'X-Robots-Tag': 'noindex, nofollow, noarchive'
        }
      });
      applyResponsePrivacyPolicy(response, true);
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(response.headers.get('X-Robots-Tag')).toBe(
        'noindex, nofollow, noarchive'
      );
    }
  });

  it('provides the normal defaults without adding production noindex', () => {
    const response = new Response(null);
    applyResponsePrivacyPolicy(response, false);
    expect(response.headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(response.headers.has('X-Robots-Tag')).toBe(false);
  });

  it('keeps the normal minimum policy when a route has a weaker referrer policy', () => {
    const response = new Response(null, {
      headers: { 'Referrer-Policy': 'unsafe-url' }
    });
    applyResponsePrivacyPolicy(response, false);
    expect(response.headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin'
    );
  });

  it('forces staging indexing restrictions while retaining archive restrictions', () => {
    const response = new Response(null, {
      headers: { 'X-Robots-Tag': 'index, follow, noarchive' }
    });
    applyResponsePrivacyPolicy(response, true);
    expect(response.headers.get('X-Robots-Tag')).toBe(
      'noarchive, noindex, nofollow'
    );
  });
});
