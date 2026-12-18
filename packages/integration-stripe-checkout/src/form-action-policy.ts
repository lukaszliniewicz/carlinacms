import { STRIPE_CHECKOUT_ORIGINS } from './configuration';

export interface StripeFormActionPolicyOptions {
  /**
   * Further locale-relative paths whose forms may submit to the hosted
   * payment page, such as `/booking/balance`. The payment page and its start
   * route are always included.
   */
  readonly formActionPaths?: readonly string[];
}

const PATH = /^(?:\/[a-z][a-z0-9-]{0,34})+$/u;
const ESCAPE = /[.*+?^${}()|[\]\\]/gu;

/**
 * The CSP `form-action` rule for a site that redirects a native form
 * submission to Stripe Checkout. Only the hosted payment form (and the
 * installation's own `formActionPaths`) may; every other page keeps `'self'`.
 * Pass the result to `createSiteHandle` as `formActionSources`.
 */
export function stripeFormActionSources(
  options: StripeFormActionPolicyOptions = {}
): (pathname: string) => string {
  const extra = (options.formActionPaths ?? []).map((path) => {
    if (!PATH.test(path)) {
      throw new Error(`Invalid form action path: ${path}`);
    }
    return path.replace(ESCAPE, '\\$&');
  });
  const paths = ['/booking/payment(?:/start)?', ...extra].join('|');
  const pattern = new RegExp(`^/[a-z][a-z0-9-]{0,34}(?:${paths})$`, 'u');
  const hosted = `'self' ${STRIPE_CHECKOUT_ORIGINS.join(' ')}`;
  return (pathname) => (pattern.test(pathname) ? hosted : "'self'");
}
