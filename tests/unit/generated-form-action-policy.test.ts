import { describe, expect, it } from 'vitest';
import { formActionSources as defaultSources } from '../../packages/cms-cli/template/site/src/lib/site/server/form-action-policy';
import { formActionSources as stripeSources } from '../../packages/cms-cli/template/recipes/stripe-checkout/files/src/lib/site/server/form-action-policy';

describe('installation form-action policy', () => {
  it.each([
    '/en/booking/payment',
    '/pl/booking/payment/start',
    '/pt-br/booking/payment'
  ])('allows hosted Checkout only in its Stripe profile at %s', (pathname) => {
    expect(defaultSources(pathname)).toBe("'self'");
    expect(stripeSources(pathname)).toBe("'self' https://checkout.stripe.com");
  });

  it.each([
    '/admin/login',
    '/en/booking',
    '/en/booking/payment/complete',
    '/en/booking/payment/start/extra',
    '/en/booking/payment-attacker',
    '//booking/payment'
  ])('keeps unrelated forms restricted at %s', (pathname) => {
    expect(defaultSources(pathname)).toBe("'self'");
    expect(stripeSources(pathname)).toBe("'self'");
  });
});
