import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

type CrmScope = 'crm:read' | 'crm:write' | 'crm:privacy';

const crmReadReason =
  'CRM party records contain personal data; an administrator credential holding the CRM scope may read them through the admin surface or MCP.';
const crmWriteReason =
  'CRM party records contain personal data; an administrator credential holding the CRM write scope may create and update them through the admin surface or MCP.';
const crmMergeReason =
  'Applying a merge irreversibly folds one party into another, so a person must explicitly authorise this exact merge before an agent may run it.';
const restOmission =
  'CRM reaches agents through its MCP tools, which an installation mounts explicitly; the module mounts no REST operation routes.';
const attestedRestOmission = `${restOmission} This operation also requires an explicit operator attestation, which its MCP tool carries.`;

const crmOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly scopes: readonly CrmScope[];
    readonly automation: 'automatic' | 'human-confirmed';
    readonly automationReason: string;
    /** The MCP tool requires `operatorAttested: true`. */
    readonly attestation?: 'operator';
    readonly optimisticLock?: boolean;
    readonly idempotency?: 'none' | 'required';
    readonly sideEffect?: 'none' | 'immediate-live' | 'destructive';
    readonly auditAction?: string;
    readonly auditEntityType?: string;
    readonly dataClassification?: 'personal' | 'restricted';
    readonly action: string;
  }
): OperationDefinition => {
  const adapters: OperationAdapterDefinition = {
    ui: { actions: [options.action] },
    mcp: { name: id.replace(/[.-]/gu, '_'), title: description },
    omitted: {
      rest:
        options.attestation === 'operator' ? attestedRestOmission : restOmission
    }
  };
  return {
    id,
    moduleId: 'crm',
    kind,
    description,
    policy: {
      audiences: ['staff', 'api'],
      role: 'admin',
      scopes: options.scopes,
      sideEffect: options.sideEffect ?? 'none',
      idempotency: options.idempotency ?? 'none',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: options.dataClassification ?? 'personal',
      automation: options.automation,
      automationReason: options.automationReason,
      ...(options.attestation ? { attestation: options.attestation } : {}),
      ...(options.auditAction
        ? {
            audit: {
              action: options.auditAction,
              entityType: options.auditEntityType ?? 'crm_party'
            }
          }
        : {})
    },
    adapters
  };
};

/**
 * CRM is intentionally private. Installations mount the screen and its
 * server-side operations explicitly; this definition contributes neither a
 * public route nor a public data, SEO, or sitemap projection. Agents reach
 * the same operations through MCP tools an installation mounts explicitly
 * with `registerCrmMcpOperations`; the module mounts no REST operation routes.
 */
export const crmCmsModule = {
  id: 'crm',
  label: 'CRM',
  version: '1.0.0',
  engineVersion: '^0.14.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    crmOperation('crm.party.list', 'query', 'List CRM party summaries.', {
      scopes: ['crm:read'],
      automation: 'automatic',
      automationReason: crmReadReason,
      action: 'admin.crm.load'
    }),
    crmOperation('crm.party.read', 'query', 'Read one CRM party record.', {
      scopes: ['crm:read'],
      automation: 'automatic',
      automationReason: crmReadReason,
      action: 'admin.crm.read'
    }),
    crmOperation(
      'crm.party.find-candidates',
      'query',
      'Find exact protected contact candidates.',
      {
        scopes: ['crm:read'],
        automation: 'automatic',
        automationReason: crmReadReason,
        action: 'admin.crm.find-candidates'
      }
    ),
    crmOperation(
      'crm.party.create',
      'command',
      'Create a manually managed CRM party record.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.create',
        action: 'admin.crm.create'
      }
    ),
    crmOperation(
      'crm.party.update',
      'command',
      'Update an eligible manually managed CRM party record.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.update',
        action: 'admin.crm.update'
      }
    ),
    crmOperation(
      'crm.interaction.list',
      'query',
      'List the CRM interaction timeline for an active party.',
      {
        scopes: ['crm:read'],
        automation: 'automatic',
        automationReason: crmReadReason,
        action: 'admin.crm.interactions'
      }
    ),
    crmOperation(
      'crm.interaction.create',
      'command',
      'Append a plain-text staff note to an active CRM party timeline.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        sideEffect: 'immediate-live',
        auditAction: 'crm.interaction.create',
        auditEntityType: 'crm_interaction',
        action: 'admin.crm.interaction-create'
      }
    ),
    crmOperation(
      'crm.party.associations.read',
      'query',
      'Read localized private tags and directed relationships for an active party.',
      {
        scopes: ['crm:read'],
        automation: 'automatic',
        automationReason: crmReadReason,
        action: 'admin.crm.associations'
      }
    ),
    crmOperation(
      'crm.party.tags.replace',
      'command',
      'Replace the complete catalogue-defined tag set for an active party.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.tags.replace',
        action: 'admin.crm.tags-replace'
      }
    ),
    crmOperation(
      'crm.party.relationships.replace',
      'command',
      'Replace the complete directed relationship set for an active party.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        auditAction: 'crm.party.relationships.replace',
        action: 'admin.crm.relationships-replace'
      }
    ),
    crmOperation(
      'crm.party.merge.prepare',
      'command',
      'Create a short-lived, administrator-bound review receipt for an irreversible CRM party merge.',
      {
        scopes: ['crm:write'],
        automation: 'automatic',
        automationReason: crmWriteReason,
        idempotency: 'required',
        sideEffect: 'immediate-live',
        dataClassification: 'restricted',
        auditAction: 'crm.party.merge.prepare',
        action: 'admin.crm.merge-prepare'
      }
    ),
    // No `optimisticLock`: this operation carries two expected-version
    // fields, which the registry's single-`lockVersion` check cannot
    // represent and would reject before the handler ran. The merge service
    // still enforces both versions.
    crmOperation(
      'crm.party.merge.apply',
      'command',
      'Apply a human-reviewed, irreversible CRM party merge.',
      {
        scopes: ['crm:write', 'crm:privacy'],
        automation: 'human-confirmed',
        automationReason: crmMergeReason,
        attestation: 'operator',
        idempotency: 'required',
        sideEffect: 'destructive',
        dataClassification: 'restricted',
        auditAction: 'crm.party.merge',
        action: 'admin.crm.merge-apply'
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
