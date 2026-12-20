import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

export const STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID =
  'stripe.checkout.webhook.receive' as const;

export const stripeCheckoutWebhookOperation = {
  id: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
  moduleId: 'stripe-checkout',
  kind: 'command',
  description:
    'Receive one signature-verified Stripe Checkout webhook into durable reconciliation.',
  policy: {
    audiences: ['public-protocol'],
    scopes: [],
    sideEffect: 'immediate-live',
    idempotency: 'required',
    optimisticLock: false,
    dataClassification: 'restricted',
    automation: 'automatic',
    audit: {
      action: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      entityType: 'stripe_checkout_webhook'
    },
    publicProtocol: {
      id: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      transport: 'signed-webhook',
      origin: 'signature-verified',
      csrf: 'not-applicable',
      abuseProtection: 'required',
      errorDisclosure: 'generic',
      externalEffects: 'durable-required'
    }
  }
} as const satisfies OperationDefinition;

/**
 * Schema-free integration contribution. Installing this module neither creates
 * a route nor a database table; installation composition selects both.
 */
export const stripeCheckoutCmsModule = {
  id: 'stripe-checkout',
  label: 'Stripe Checkout',
  version: '1.0.0',
  engineVersion: '^0.13.0',
  dependencies: [
    { id: 'core', version: '^1.0.0' },
    { id: 'payments', version: '^1.0.0' }
  ],
  operations: [stripeCheckoutWebhookOperation]
} as const satisfies CmsModule;
