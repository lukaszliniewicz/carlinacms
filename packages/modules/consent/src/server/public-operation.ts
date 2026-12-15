import {
  isGuardedPublicProtocolContext,
  type OperationContext
} from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type { PublicProtocolFormEntry } from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  CONSENT_PREFERENCE_FORM_FIELDS,
  CONSENT_PREFERENCE_NOTICE_FIELD_PARTS
} from '../public/contracts';
import { consentPreferenceReplaceOperation } from '../definition';
import type {
  ConsentPreferenceDecision,
  ConsentPreferencePolicy,
  ConsentPreferenceService,
  ConsentPreferenceServiceOptions,
  ConsentProtectedSubjectToken,
  ConsentReplaceOptionalPreferencesRequest
} from './contracts';
import {
  createConsentPreferenceService,
  validateConsentPreferencePolicy
} from './preference-service';

export interface ConsentPreferenceFormIntent {
  readonly policyVersion: string;
  readonly locale: string;
  readonly decisions: readonly ConsentPreferenceDecision[];
}

export type ConsentPreferenceFormIntentResult =
  | { readonly ok: true; readonly value: ConsentPreferenceFormIntent }
  | { readonly ok: false; readonly fields: Readonly<Record<string, string>> };

const invalid = (
  field: string,
  code: string
): ConsentPreferenceFormIntentResult => ({
  ok: false,
  fields: { [field]: code }
});

function validOpaque(value: string, max: number): boolean {
  return (
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

/**
 * Parse only the domain fields returned by the public-protocol guard. The
 * protected token is intentionally not a form field and is injected by the
 * installation from its server-side subject binding.
 */
export function parseConsentPreferenceFormIntent(
  entries: readonly PublicProtocolFormEntry[],
  policy: ConsentPreferencePolicy,
  expectedPolicyVersion?: string
): ConsentPreferenceFormIntentResult {
  const knownPurposes = new Map<
    string,
    ConsentPreferencePolicy['optionalPurposes'][number]
  >();
  for (const purpose of policy.optionalPurposes)
    knownPurposes.set(purpose.purposeCode, purpose);
  const values = new Map<string, string>();
  const granted = new Set<string>();
  const notices = new Map<
    string,
    Map<(typeof CONSENT_PREFERENCE_NOTICE_FIELD_PARTS)[number], string>
  >();
  let submitIntent: string | undefined;

  for (const entry of entries) {
    if (!validOpaque(entry.name, 128) || !validOpaque(entry.value, 256)) {
      return invalid('form', 'invalid');
    }
    if (
      entry.name === CONSENT_PREFERENCE_FORM_FIELDS.policyVersion ||
      entry.name === CONSENT_PREFERENCE_FORM_FIELDS.locale
    ) {
      if (values.has(entry.name)) return invalid(entry.name, 'duplicate');
      values.set(entry.name, entry.value);
      continue;
    }
    if (entry.name === CONSENT_PREFERENCE_FORM_FIELDS.submitIntent) {
      if (
        submitIntent !== undefined ||
        (entry.value !== 'save' && entry.value !== 'necessary-only')
      ) {
        return invalid(entry.name, 'invalid');
      }
      submitIntent = entry.value;
      continue;
    }
    if (entry.name.startsWith(CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix)) {
      const purposeCode = entry.name.slice(
        CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix.length
      );
      if (!knownPurposes.has(purposeCode))
        return invalid('form', 'unknown-field');
      if (granted.has(purposeCode) || entry.value !== 'granted') {
        return invalid(
          `${CONSENT_PREFERENCE_FORM_FIELDS.purposePrefix}${purposeCode}`,
          'invalid'
        );
      }
      granted.add(purposeCode);
      continue;
    }
    if (!entry.name.startsWith(CONSENT_PREFERENCE_FORM_FIELDS.noticePrefix)) {
      return invalid('form', 'unknown-field');
    }
    const name = entry.name.slice(
      CONSENT_PREFERENCE_FORM_FIELDS.noticePrefix.length
    );
    const separator = name.lastIndexOf('.');
    const purposeCode = separator > 0 ? name.slice(0, separator) : '';
    const part = separator > 0 ? name.slice(separator + 1) : '';
    if (
      !knownPurposes.has(purposeCode) ||
      !CONSENT_PREFERENCE_NOTICE_FIELD_PARTS.includes(part as never)
    ) {
      return invalid('form', 'unknown-field');
    }
    const typedPart =
      part as (typeof CONSENT_PREFERENCE_NOTICE_FIELD_PARTS)[number];
    const fields = notices.get(purposeCode) ?? new Map();
    if (fields.has(typedPart)) return invalid(entry.name, 'duplicate');
    fields.set(typedPart, entry.value);
    notices.set(purposeCode, fields);
  }

  const policyVersion = values.get(
    CONSENT_PREFERENCE_FORM_FIELDS.policyVersion
  );
  const locale = values.get(CONSENT_PREFERENCE_FORM_FIELDS.locale);
  if (
    !policyVersion ||
    !locale ||
    !validOpaque(locale, 35) ||
    (expectedPolicyVersion !== undefined &&
      policyVersion !== expectedPolicyVersion)
  ) {
    return invalid(CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, 'invalid');
  }
  if (!submitIntent)
    return invalid(CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'required');

  const decisions: ConsentPreferenceDecision[] = [];
  for (const entry of policy.optionalPurposes) {
    const fields = notices.get(entry.purposeCode);
    const documentCode = fields?.get('document_code');
    const versionLabel = fields?.get('version_label');
    const noticeLocale = fields?.get('locale');
    if (
      !documentCode ||
      !versionLabel ||
      !noticeLocale ||
      documentCode !== entry.noticeDocumentCode ||
      noticeLocale !== locale
    ) {
      return invalid(`notice.${entry.purposeCode}`, 'invalid');
    }
    decisions.push({
      purposeCode: entry.purposeCode,
      granted:
        submitIntent === 'necessary-only'
          ? false
          : granted.has(entry.purposeCode),
      presentedNotice: Object.freeze({
        documentCode:
          documentCode as ConsentPreferenceDecision['presentedNotice']['documentCode'],
        versionLabel,
        locale: noticeLocale
      })
    });
  }
  return {
    ok: true,
    value: Object.freeze({
      policyVersion,
      locale,
      decisions: Object.freeze(decisions)
    })
  };
}

export interface ConsentPreferenceOperationInput {
  /** Installation-owned server subject binding; never read from form entries. */
  readonly protectedToken: ConsentProtectedSubjectToken;
  /** Active-first server keyring candidates; never accepted from form entries. */
  readonly protectedTokenCandidates?: readonly ConsentProtectedSubjectToken[];
  readonly entries: readonly PublicProtocolFormEntry[];
}

export interface ConsentPreferenceOperationContract {
  'consent.preference.replace': {
    input: ConsentPreferenceOperationInput;
    result: Awaited<
      ReturnType<ConsentPreferenceService['replaceOptionalPreferences']>
    >;
  };
}

function trustedContext(context: OperationContext) {
  if (
    context.surface !== 'public-protocol' ||
    context.principal.kind !== 'public-protocol' ||
    context.principal.protocolId !== consentPreferenceReplaceOperation.id ||
    !isGuardedPublicProtocolContext(context)
  ) {
    throw new Error(
      'Consent preference replacement requires a guarded public-protocol context.'
    );
  }
  return {
    correlationId: context.principal.correlationId,
    channelCode: 'web' as const
  };
}

function createConsentPreferenceOperationRegistrations(
  service: ConsentPreferenceService,
  policy: ConsentPreferencePolicy
): readonly OperationRegistration[] {
  return [
    {
      id: consentPreferenceReplaceOperation.id,
      handler: async (
        input: ConsentPreferenceOperationInput,
        context: OperationContext
      ) => {
        if (
          !input ||
          typeof input !== 'object' ||
          !input.protectedToken ||
          !Array.isArray(input.entries)
        ) {
          return {
            ok: false,
            status: 422,
            code: 'invalid-input',
            message: 'Some fields need attention.'
          } as const;
        }
        const intent = parseConsentPreferenceFormIntent(
          input.entries,
          policy,
          policy.policyVersion
        );
        if (!intent.ok) {
          return {
            ok: false,
            status: 422,
            code: 'invalid-input',
            message: 'Some fields need attention.'
          } as const;
        }
        const request: ConsentReplaceOptionalPreferencesRequest = {
          protectedToken: input.protectedToken,
          ...(input.protectedTokenCandidates
            ? { protectedTokenCandidates: input.protectedTokenCandidates }
            : {}),
          policyVersion: intent.value.policyVersion,
          locale: intent.value.locale,
          decisions: intent.value.decisions
        };
        return service.replaceOptionalPreferences(
          request,
          trustedContext(context)
        );
      }
    }
  ] as const satisfies readonly OperationRegistration[];
}

function snapshotConsentPreferencePolicy(
  value: unknown
): ConsentPreferencePolicy {
  if (
    !validateConsentPreferencePolicy(value) ||
    value.publicProtocolId !== consentPreferenceReplaceOperation.id
  ) {
    throw new TypeError(
      'Consent preference policy does not match the registered public protocol.'
    );
  }
  return Object.freeze({
    policyVersion: value.policyVersion,
    publicProtocolId: value.publicProtocolId,
    optionalPurposes: Object.freeze(
      value.optionalPurposes.map((entry) =>
        Object.freeze({
          ...entry,
          providerGateIds: Object.freeze([...entry.providerGateIds])
        })
      )
    )
  });
}

export interface ConsentPreferencePublicRuntime {
  readonly policy: ConsentPreferencePolicy;
  readonly service: ConsentPreferenceService;
  readonly operationRegistrations: readonly OperationRegistration[];
}

/**
 * One composition boundary owns the validated policy, service, and operation
 * parser so their protocol identity, purpose set, and policy version cannot
 * drift independently.
 */
export function createConsentPreferencePublicRuntime(
  options: ConsentPreferenceServiceOptions
): ConsentPreferencePublicRuntime {
  const policy = snapshotConsentPreferencePolicy(options.policy);
  const service = createConsentPreferenceService({ ...options, policy });
  return Object.freeze({
    policy,
    service,
    operationRegistrations: createConsentPreferenceOperationRegistrations(
      service,
      policy
    )
  });
}
