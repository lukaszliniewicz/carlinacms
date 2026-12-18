import { describe, expect, it } from 'vitest';
import { stripeFormActionSources } from '@carlinacms/integration-stripe-checkout/server';

const HOSTED = "'self' https://checkout.stripe.com";

describe('stripeFormActionSources', () => {
  it('allows hosted Checkout for the payment page and its start route only', () => {
    const sources = stripeFormActionSources();
    for (const pathname of ['/en/booking/payment', '/pl/booking/payment/start'])
      expect(sources(pathname)).toBe(HOSTED);
    for (const pathname of [
      '/en/booking/balance',
      '/en/booking',
      '/en/booking/payment/complete',
      '/en/booking/payment-attacker',
      '//booking/payment'
    ])
      expect(sources(pathname), pathname).toBe("'self'");
  });

  it('adds the installation paths it is given, under a locale, and nothing else', () => {
    const sources = stripeFormActionSources({
      formActionPaths: ['/booking/balance']
    });
    expect(sources('/en/booking/balance')).toBe(HOSTED);
    expect(sources('/en/booking/payment')).toBe(HOSTED);
    expect(sources('/en/booking/balance/extra')).toBe("'self'");
    expect(sources('/booking/balance')).toBe("'self'");
    expect(sources('/en/booking/balanceX')).toBe("'self'");
  });

  it.each(['booking/balance', '/booking/a.b', '/Booking', '/booking/(x)', ''])(
    'refuses the path %j when the site is composed',
    (path) => {
      expect(() =>
        stripeFormActionSources({ formActionPaths: [path] })
      ).toThrow('Invalid form action path');
    }
  );
});
