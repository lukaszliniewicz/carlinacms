import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';
import { CONSENT_PREFERENCE_BROWSER_FORM_FIELDS } from './public/contracts';
import {
  consentLocaleMessageKeys,
  defaultConsentLocaleMessages
} from './messages';

const restOmission =
  'Consent reaches agents through its MCP tools, which an installation mounts explicitly; the module mounts no REST operation routes.';
const attestedRestOmission = `${restOmission} This operation also requires an explicit operator attestation, which its MCP tool carries.`;

export const consentPreferenceReplaceOperation = {
  id: 'consent.preference.replace',
  moduleId: 'consent',
  kind: 'command',
  description: 'Replace the complete set of optional consent preferences.',
  policy: {
    audiences: ['public-protocol'],
    scopes: [],
    sideEffect: 'immediate-live',
    idempotency: 'required',
    optimisticLock: false,
    dataClassification: 'personal',
    automation: 'automatic',
    audit: {
      action: 'consent.preference.replace',
      entityType: 'consent_preference'
    },
    publicProtocol: {
      id: 'consent.preference.replace',
      transport: 'browser-form',
      origin: 'same-origin-required',
      csrf: 'required',
      abuseProtection: 'required',
      errorDisclosure: 'field-validation-only',
      externalEffects: 'durable-required',
      browserForm: {
        csrfField: CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.csrf,
        idempotencyKeyField:
          CONSENT_PREFERENCE_BROWSER_FORM_FIELDS.idempotencyKey
      }
    }
  }
} as const satisfies OperationDefinition;

const consentAdminOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly action: string;
    readonly entityType: string;
    readonly scope: string;
    readonly optimisticLock?: boolean;
    readonly sideEffect?: 'draft' | 'immediate-live';
    readonly automation?: 'automatic' | 'human-confirmed';
    /** The MCP tool requires `operatorAttested: true`. */
    readonly attested?: boolean;
  }
): OperationDefinition => ({
  id,
  moduleId: 'consent',
  kind,
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: 'admin',
    scopes: [options.scope],
    sideEffect: kind === 'command' ? (options.sideEffect ?? 'draft') : 'none',
    idempotency: kind === 'command' ? 'required' : 'none',
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'restricted',
    automation: options.automation ?? 'automatic',
    ...(options.automation === 'human-confirmed'
      ? {
          automationReason:
            'Publishing or retiring legal notices changes the immediately live consent surface.'
        }
      : {}),
    ...(options.attested ? { attestation: 'operator' as const } : {}),
    ...(kind === 'command'
      ? { audit: { action: options.action, entityType: options.entityType } }
      : {})
  },
  adapters: {
    ui: { actions: [options.action] },
    mcp: { name: id.replace(/[.-]/gu, '_'), title: description },
    omitted: {
      rest: options.attested ? attestedRestOmission : restOmission
    }
  }
});

/**
 * Consent owns the neutral preference contract and guarded operation. An
 * installation supplies its policy, purpose messages, and document catalogue,
 * and explicitly mounts any route; this module never auto-mounts a route.
 */
export const consentCmsModule = {
  id: 'consent',
  label: 'Consent evidence',
  version: '1.0.0',
  engineVersion: '^0.14.1',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  messageNamespaces: [
    {
      id: 'consent.ui',
      moduleId: 'consent',
      keys: consentLocaleMessageKeys,
      defaultMessages: defaultConsentLocaleMessages
    }
  ],
  contributions: [
    {
      id: 'consent.preference.locale-readiness',
      moduleId: 'consent',
      kind: 'locale-readiness',
      description:
        'Neutral localized preference controls and status copy; installations supply policy and explicitly mount any route.'
    },
    {
      id: 'consent.admin.navigation',
      moduleId: 'consent',
      kind: 'admin-navigation',
      description:
        'Private legal-document and consent-purpose catalogue administration.',
      path: '/admin/consent',
      label: 'Consent',
      labels: { pl: 'Zgody', de: 'Einwilligungen' },
      icon: 'shield-check',
      role: 'admin'
    },
    {
      id: 'consent.admin.screen',
      moduleId: 'consent',
      kind: 'admin-screen',
      description:
        'Private consent catalogue screen mounted by the installation.',
      path: '/admin/consent',
      methods: ['GET', 'POST']
    }
  ],
  operations: [
    consentPreferenceReplaceOperation,
    consentAdminOperation(
      'consent.catalogue.read',
      'query',
      'Read the private consent catalogue.',
      {
        action: 'admin.consent.load',
        entityType: 'consent_catalogue',
        scope: 'consent:read'
      }
    ),
    consentAdminOperation(
      'consent.document.create',
      'command',
      'Create a consent legal-document catalogue entry.',
      {
        action: 'admin.consent.document-create',
        entityType: 'consent_document',
        scope: 'consent:write'
      }
    ),
    consentAdminOperation(
      'consent.document.update',
      'command',
      // Only the kind and the enabled flag change, and disabling a document
      // takes its published version offline, so this ranks with publishing.
      "Change a consent legal document's kind or enable or disable it; disabling takes a published version offline.",
      {
        action: 'admin.consent.document-update',
        entityType: 'consent_document',
        scope: 'consent:publish',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        automation: 'human-confirmed',
        attested: true
      }
    ),
    consentAdminOperation(
      'consent.document-version.create',
      'command',
      'Create a draft consent document version.',
      {
        action: 'admin.consent.version-create',
        entityType: 'consent_document_version',
        scope: 'consent:write',
        optimisticLock: true
      }
    ),
    consentAdminOperation(
      'consent.document-localization.save',
      'command',
      'Save a sanitized localized legal-document draft.',
      {
        action: 'admin.consent.localization-save',
        entityType: 'consent_document_localization',
        scope: 'consent:write',
        optimisticLock: true
      }
    ),
    consentAdminOperation(
      'consent.document-version.publish',
      'command',
      'Publish a complete localized consent document version.',
      {
        action: 'admin.consent.version-publish',
        entityType: 'consent_document_version',
        scope: 'consent:publish',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        automation: 'human-confirmed',
        attested: true
      }
    ),
    consentAdminOperation(
      'consent.document-version.retire',
      'command',
      'Retire a published consent document version.',
      {
        action: 'admin.consent.version-retire',
        entityType: 'consent_document_version',
        scope: 'consent:publish',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        automation: 'human-confirmed',
        attested: true
      }
    )
  ]
} as const satisfies CmsModule;
