import { stripeFormActionSources } from '@carlinacms/integration-stripe-checkout/server';

/** Only the hosted payment form may redirect a native submission to Stripe. */
export const formActionSources: (pathname: string) => string =
  stripeFormActionSources();
