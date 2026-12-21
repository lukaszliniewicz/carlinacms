import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

const restOmission =
  'Payments reaches agents through its MCP tools, which an installation mounts explicitly; the module mounts no REST operation routes.';
const attestedRestOmission = `${restOmission} This operation also requires an explicit operator attestation, which its MCP tool carries.`;

const operation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly optimisticLock?: boolean;
    readonly entityType?: string;
    readonly scopes: readonly string[];
    readonly automation: 'automatic' | 'human-confirmed';
    readonly automationReason?: string;
    /** The MCP tool requires `operatorAttested: true`. */
    readonly attested?: boolean;
  }
): OperationDefinition => ({
  id,
  moduleId: 'payments',
  kind,
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: 'admin',
    scopes: options.scopes,
    sideEffect: kind === 'command' ? 'immediate-live' : 'none',
    idempotency: kind === 'command' ? 'required' : 'none',
    // Cancellation additionally binds the caller to an observed obligation version.
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'restricted',
    automation: options.automation,
    ...(options.automationReason
      ? { automationReason: options.automationReason }
      : {}),
    ...(options.attested ? { attestation: 'operator' as const } : {}),
    ...(kind === 'command'
      ? {
          audit: {
            action: id,
            entityType: options.entityType ?? 'payment_record'
          }
        }
      : {})
  },
  adapters: {
    ui: { actions: [`admin.${id}`] },
    mcp: { name: id.replace(/[.-]/gu, '_'), title: description },
    omitted: {
      rest: options.attested ? attestedRestOmission : restOmission
    }
  }
});

/** No provider, public route, or browser return flow is registered by this module. */
export const paymentsCmsModule = {
  id: 'payments',
  label: 'Payments',
  version: '1.0.0',
  engineVersion: '^0.14.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    operation(
      'payments.obligation.read',
      'query',
      'Read a private payment obligation summary.',
      { scopes: ['payments:read'], automation: 'automatic' }
    ),
    operation(
      'payments.obligation.create',
      'command',
      'Create an opaque provider-neutral payment obligation.',
      { scopes: ['payments:write'], automation: 'automatic' }
    ),
    operation(
      'payments.collection-attempt.begin',
      'command',
      'Create an idempotent collection attempt before provider handoff; it does not call the payment provider.',
      { scopes: ['payments:write'], automation: 'automatic' }
    ),
    operation(
      'payments.refund.request',
      'command',
      'Record a requested provider-neutral refund for later provider dispatch; this records the request only and does not move money.',
      {
        scopes: ['payments:refund'],
        automation: 'human-confirmed',
        attested: true,
        automationReason:
          'Returning settled money needs an explicit operator decision for this exact request; recording it does not move money, and the installation refund dispatcher executes it with the provider afterwards.'
      }
    ),
    operation(
      'payments.dispute.record',
      'command',
      'Record a provider dispute state from trusted evidence.',
      { scopes: ['payments:write'], automation: 'automatic' }
    ),
    operation(
      'payments.obligation.cancel',
      'command',
      'Stop collection on an open obligation after all attempts are terminal; this does not refund money or cancel a reservation.',
      {
        scopes: ['payments:write'],
        automation: 'automatic',
        optimisticLock: true,
        entityType: 'payments_obligation'
      }
    )
  ]
} as const satisfies CmsModule;
