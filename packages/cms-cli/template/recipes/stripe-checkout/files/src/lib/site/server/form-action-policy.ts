/** Only the hosted payment form may redirect a native submission to Stripe. */
export function formActionSources(pathname: string): string {
  return /^\/[a-z][a-z0-9-]{0,34}\/booking\/payment(?:\/start)?$/u.test(
    pathname
  )
    ? "'self' https://checkout.stripe.com"
    : "'self'";
}
