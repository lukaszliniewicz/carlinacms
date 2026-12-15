import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition
} from '@carlinacms/core/cms-registry';
import { CONSENT_PREFERENCE_BROWSER_FORM_FIELDS } from './public/contracts';
import {
  consentLocaleMessageKeys,
  defaultConsentLocaleMessages
} from './messages';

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
    readonly optimisticLock?: boolean;
    readonly sideEffect?: 'draft' | 'immediate-live';
    readonly automation?: 'human-confirmed' | 'human-only';
    readonly adapters: OperationAdapterDefinition;
  }
): OperationDefinition => ({
  id,
  moduleId: 'consent',
  kind,
  description,
  policy: {
    audiences: ['staff'],
    role: 'admin',
    scopes: [],
    sideEffect: kind === 'command' ? (options.sideEffect ?? 'draft') : 'none',
    idempotency: kind === 'command' ? 'required' : 'none',
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'restricted',
    automation: options.automation ?? 'human-only',
    automationReason:
      options.automation === 'human-confirmed'
        ? 'Publishing or retiring legal notices changes the immediately live consent surface.'
        : 'Legal catalogue changes require an authenticated administrator decision.',
    ...(kind === 'command'
      ? { audit: { action: options.action, entityType: options.entityType } }
      : {})
  },
  adapters: options.adapters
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
  engineVersion: '^0.8.2',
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
        action: 'consent.catalogue.read',
        entityType: 'consent_catalogue',
        adapters: { ui: { actions: ['admin.consent.load'] } }
      }
    ),
    consentAdminOperation(
      'consent.document.create',
      'command',
      'Create a consent legal-document catalogue entry.',
      {
        action: 'consent.document.create',
        entityType: 'consent_document',
        adapters: { ui: { actions: ['admin.consent.document-create'] } }
      }
    ),
    consentAdminOperation(
      'consent.document.update',
      'command',
      'Update a consent legal-document catalogue entry.',
      {
        action: 'consent.document.update',
        entityType: 'consent_document',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        adapters: { ui: { actions: ['admin.consent.document-update'] } }
      }
    ),
    consentAdminOperation(
      'consent.document-version.create',
      'command',
      'Create a draft consent document version.',
      {
        action: 'consent.document-version.create',
        entityType: 'consent_document_version',
        optimisticLock: true,
        adapters: { ui: { actions: ['admin.consent.version-create'] } }
      }
    ),
    consentAdminOperation(
      'consent.document-localization.save',
      'command',
      'Save a sanitized localized legal-document draft.',
      {
        action: 'consent.document-localization.save',
        entityType: 'consent_document_localization',
        optimisticLock: true,
        adapters: { ui: { actions: ['admin.consent.localization-save'] } }
      }
    ),
    consentAdminOperation(
      'consent.document-version.publish',
      'command',
      'Publish a complete localized consent document version.',
      {
        action: 'consent.document-version.publish',
        entityType: 'consent_document_version',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        automation: 'human-confirmed',
        adapters: { ui: { actions: ['admin.consent.version-publish'] } }
      }
    ),
    consentAdminOperation(
      'consent.document-version.retire',
      'command',
      'Retire a published consent document version.',
      {
        action: 'consent.document-version.retire',
        entityType: 'consent_document_version',
        optimisticLock: true,
        sideEffect: 'immediate-live',
        automation: 'human-confirmed',
        adapters: { ui: { actions: ['admin.consent.version-retire'] } }
      }
    )
  ]
} as const satisfies CmsModule;
