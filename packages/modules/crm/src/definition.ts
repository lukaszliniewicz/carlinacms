import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

const crmOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly optimisticLock?: boolean;
    readonly idempotency?: 'none' | 'required';
    readonly sideEffect?: 'none' | 'immediate-live' | 'destructive';
    readonly auditAction?: string;
    readonly auditEntityType?: string;
    readonly dataClassification?: 'personal' | 'restricted';
    readonly adapters: OperationAdapterDefinition;
  }
): OperationDefinition => ({
  id,
  moduleId: 'crm',
  kind,
  description,
  policy: {
    audiences: ['staff'],
    role: 'admin',
    scopes: [],
    sideEffect: options.sideEffect ?? 'none',
    idempotency: options.idempotency ?? 'none',
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: options.dataClassification ?? 'personal',
    automation: 'human-only',
    automationReason:
      'CRM party records contain personal data and require an authenticated administrator decision.',
    ...(options.auditAction
      ? {
          audit: {
            action: options.auditAction,
            entityType: options.auditEntityType ?? 'crm_party'
          }
        }
      : {})
  },
  adapters: options.adapters
});

/**
 * CRM is intentionally private. Installations mount the screen and its
 * server-side operations explicitly; this definition contributes neither a
 * public route nor a public data, SEO, or sitemap projection.
 */
export const crmCmsModule = {
  id: 'crm',
  label: 'CRM',
  version: '1.0.0',
  engineVersion: '^0.8.2',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    crmOperation(
      'crm.party.list',
      'query',
      'List CRM party summaries through the private administrator surface.',
      { adapters: { ui: { actions: ['admin.crm.load'] } } }
    ),
    crmOperation(
      'crm.party.read',
      'query',
      'Read one private CRM party record through the administrator surface.',
      { adapters: { ui: { actions: ['admin.crm.read'] } } }
    ),
    crmOperation(
      'crm.party.find-candidates',
      'query',
      'Find exact protected contact candidates for an administrator.',
      { adapters: { ui: { actions: ['admin.crm.find-candidates'] } } }
    ),
    crmOperation(
      'crm.party.create',
      'command',
      'Create a manually managed CRM party record.',
      {
        idempotency: 'required',
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.create',
        adapters: { ui: { actions: ['admin.crm.create'] } }
      }
    ),
    crmOperation(
      'crm.party.update',
      'command',
      'Update an eligible manually managed CRM party record.',
      {
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.update',
        adapters: { ui: { actions: ['admin.crm.update'] } }
      }
    ),
    crmOperation(
      'crm.interaction.list',
      'query',
      'List the private CRM interaction timeline for an active party.',
      { adapters: { ui: { actions: ['admin.crm.interactions'] } } }
    ),
    crmOperation(
      'crm.interaction.create',
      'command',
      'Append a plain-text staff note to an active CRM party timeline.',
      {
        idempotency: 'required',
        sideEffect: 'immediate-live',
        auditAction: 'crm.interaction.create',
        auditEntityType: 'crm_interaction',
        adapters: { ui: { actions: ['admin.crm.interaction-create'] } }
      }
    ),
    crmOperation(
      'crm.party.associations.read',
      'query',
      'Read localized private tags and directed relationships for an active party.',
      { adapters: { ui: { actions: ['admin.crm.associations'] } } }
    ),
    crmOperation(
      'crm.party.tags.replace',
      'command',
      'Replace the complete catalogue-defined tag set for an active party.',
      {
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.tags.replace',
        adapters: { ui: { actions: ['admin.crm.tags-replace'] } }
      }
    ),
    crmOperation(
      'crm.party.relationships.replace',
      'command',
      'Replace the complete directed relationship set for an active party.',
      {
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.relationships.replace',
        adapters: { ui: { actions: ['admin.crm.relationships-replace'] } }
      }
    ),
    crmOperation(
      'crm.party.merge.prepare',
      'command',
      'Create a short-lived, administrator-bound review receipt for an irreversible CRM party merge.',
      {
        idempotency: 'required',
        sideEffect: 'immediate-live',
        dataClassification: 'restricted',
        auditAction: 'crm.party.merge.prepare',
        adapters: { ui: { actions: ['admin.crm.merge-prepare'] } }
      }
    ),
    crmOperation(
      'crm.party.merge.apply',
      'command',
      'Apply a human-reviewed, irreversible CRM party merge.',
      {
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'destructive',
        dataClassification: 'restricted',
        auditAction: 'crm.party.merge',
        adapters: { ui: { actions: ['admin.crm.merge-apply'] } }
      }
    )
  ],
  contributions: [
    {
      id: 'crm.admin.navigation',
      moduleId: 'crm',
      kind: 'admin-navigation',
      description: 'Private party-directory administration.',
      path: '/admin/crm',
      label: 'CRM',
      labels: { pl: 'CRM', de: 'CRM' },
      icon: 'contact-round',
      role: 'admin'
    },
    {
      id: 'crm.admin.screen',
      moduleId: 'crm',
      kind: 'admin-screen',
      description:
        'Private CRM party-directory screen mounted by the installation.',
      path: '/admin/crm',
      methods: ['GET', 'POST']
    }
  ]
} as const satisfies CmsModule;
