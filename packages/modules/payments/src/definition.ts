import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

const operation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly optimisticLock?: boolean;
    readonly entityType?: string;
  } = {}
): OperationDefinition => ({
  id,
  moduleId: 'payments',
  kind,
  description,
  policy: {
    audiences: ['staff'],
    role: 'admin',
    scopes: [],
    sideEffect: kind === 'command' ? 'immediate-live' : 'none',
    idempotency: kind === 'command' ? 'required' : 'none',
    // Cancellation additionally binds the caller to an observed obligation version.
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'restricted',
    automation: 'human-only',
    automationReason:
      'Payment state changes require a trusted installation adapter and administrator review.',
    ...(kind === 'command'
      ? {
          audit: {
            action: id,
            entityType: options.entityType ?? 'payment_record'
          }
        }
      : {})
  },
  adapters: { ui: { actions: [`admin.${id}`] } }
});

/** No provider, public route, or browser return flow is registered by this module. */
export const paymentsCmsModule = {
  id: 'payments',
  label: 'Payments',
  version: '1.0.0',
  engineVersion: '^0.8.2',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    operation(
      'payments.obligation.read',
      'query',
      'Read a private payment obligation summary.'
    ),
    operation(
      'payments.obligation.create',
      'command',
      'Create an opaque provider-neutral payment obligation.'
    ),
    operation(
      'payments.collection-attempt.begin',
      'command',
      'Create an idempotent collection attempt before provider handoff.'
    ),
    operation(
      'payments.refund.request',
      'command',
      'Record a requested provider-neutral refund.'
    ),
    operation(
      'payments.dispute.record',
      'command',
      'Record a provider dispute state from trusted evidence.'
    ),
    operation(
      'payments.obligation.cancel',
      'command',
      'Stop collection on an open obligation after all attempts are terminal; this does not refund money or cancel a reservation.',
      { optimisticLock: true, entityType: 'payments_obligation' }
    )
  ]
} as const satisfies CmsModule;
