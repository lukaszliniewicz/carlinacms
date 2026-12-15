import { createHash } from 'node:crypto';
import {
  canonicalizeConsentPreferenceRequest,
  type ConsentEvidenceResult,
  type ConsentOptionalPurposePolicyEntry,
  type ConsentPreferenceCommandContext,
  type ConsentPreferenceConfirmation,
  type ConsentPreferenceHandoffProof,
  type ConsentPreferencePolicy,
  type ConsentRecordOptionalPreferencesRequest,
  type ConsentPreferenceService,
  type ConsentPreferenceServiceOptions,
  type ConsentReplaceOptionalPreferencesRequest
} from './contracts';

const INVALID = 'Consent preference request is invalid.';
const CONFLICT = 'Consent preference request conflicts with current state.';
const UNAVAILABLE = 'Consent preference storage is unavailable.';

function opaque(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function code(value: unknown, max = 128): value is string {
  return opaque(value, max) && /^[a-z][a-z0-9-]*$/u.test(value);
}

function protocolIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 120 &&
    /^[A-Za-z][A-Za-z0-9._:-]*$/u.test(value)
  );
}

function correlationIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 120 &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value)
  );
}

function channel(
  value: unknown
): value is ConsentPreferenceCommandContext['channelCode'] {
  return (
    value === 'web' ||
    value === 'admin' ||
    value === 'api' ||
    value === 'email' ||
    value === 'sms' ||
    value === 'system' ||
    value === 'import'
  );
}

function hash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function compareCodePoints(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function protectedToken(
  value: unknown
): value is ConsentReplaceOptionalPreferencesRequest['protectedToken'] {
  return (
    !!value &&
    typeof value === 'object' &&
    exactKeys(value, ['tokenHash', 'tokenKeyId']) &&
    hash((value as { readonly tokenHash?: unknown }).tokenHash) &&
    opaque((value as { readonly tokenKeyId?: unknown }).tokenKeyId, 64)
  );
}

function protectedTokenCandidates(
  active: ConsentReplaceOptionalPreferencesRequest['protectedToken'],
  value: unknown
):
  readonly ConsentReplaceOptionalPreferencesRequest['protectedToken'][] | null {
  const candidates = value === undefined ? [active] : value;
  if (
    !Array.isArray(candidates) ||
    candidates.length < 1 ||
    candidates.length > 4 ||
    candidates.some((candidate) => !protectedToken(candidate))
  )
    return null;
  const first = candidates[0]!;
  if (
    first.tokenHash !== active.tokenHash ||
    first.tokenKeyId !== active.tokenKeyId
  )
    return null;
  const hashes = new Set<string>();
  const keyIds = new Set<string>();
  for (const candidate of candidates) {
    if (hashes.has(candidate.tokenHash) || keyIds.has(candidate.tokenKeyId))
      return null;
    hashes.add(candidate.tokenHash);
    keyIds.add(candidate.tokenKeyId);
  }
  return Object.freeze(
    candidates.map((candidate) => Object.freeze({ ...candidate }))
  );
}

function exactKeys(value: object, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === expected.length &&
    expected.every((key) => keys.includes(key))
  );
}

function presentedNotice(
  value: unknown,
  locale: string,
  documentCode: string
): value is {
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
} {
  return (
    !!value &&
    typeof value === 'object' &&
    exactKeys(value, ['documentCode', 'versionLabel', 'locale']) &&
    code((value as { readonly documentCode?: unknown }).documentCode) &&
    (value as { readonly documentCode?: unknown }).documentCode ===
      documentCode &&
    opaque((value as { readonly versionLabel?: unknown }).versionLabel, 128) &&
    opaque((value as { readonly locale?: unknown }).locale, 35) &&
    (value as { readonly locale?: unknown }).locale === locale
  );
}

function validEntry(
  entry: unknown
): entry is ConsentOptionalPurposePolicyEntry {
  if (!entry || typeof entry !== 'object') return false;
  const item = entry as ConsentOptionalPurposePolicyEntry;
  return (
    code(item.purposeCode) &&
    code(item.expectedPolicyCode, 64) &&
    item.legalBasis === 'consent' &&
    code(item.noticeDocumentCode) &&
    code(item.retentionPolicyCode, 64) &&
    Array.isArray(item.providerGateIds) &&
    item.providerGateIds.length > 0 &&
    item.providerGateIds.every((gate) => code(gate, 128))
  );
}

/**
 * Validates installation-owned policy data once, before any preference read or
 * write. A zero-entry policy is the explicit necessary-only configuration.
 */
export function validateConsentPreferencePolicy(
  value: unknown
): value is ConsentPreferencePolicy {
  if (!value || typeof value !== 'object') return false;
  const policy = value as ConsentPreferencePolicy;
  if (
    !opaque(policy.policyVersion, 64) ||
    !protocolIdentifier(policy.publicProtocolId) ||
    !Array.isArray(policy.optionalPurposes) ||
    !policy.optionalPurposes.every(validEntry)
  )
    return false;
  const purposes = new Set<string>();
  const gates = new Set<string>();
  for (const entry of policy.optionalPurposes) {
    if (purposes.has(entry.purposeCode)) return false;
    purposes.add(entry.purposeCode);
    for (const gate of entry.providerGateIds) {
      if (gates.has(gate)) return false;
      gates.add(gate);
    }
  }
  return true;
}

function validRequest(
  request: unknown,
  policy: ConsentPreferencePolicy
): request is ConsentReplaceOptionalPreferencesRequest {
  if (!request || typeof request !== 'object') return false;
  // Public callers cannot select legal-evidence metadata, identities, or any
  // unrecognized extension fields. Privileged/import paths use other contracts.
  const allowedKeys =
    (request as { readonly protectedTokenCandidates?: unknown })
      .protectedTokenCandidates === undefined
      ? ['protectedToken', 'policyVersion', 'locale', 'decisions']
      : [
          'protectedToken',
          'protectedTokenCandidates',
          'policyVersion',
          'locale',
          'decisions'
        ];
  if (!exactKeys(request, allowedKeys)) return false;
  const item = request as ConsentReplaceOptionalPreferencesRequest;
  if (
    !protectedToken(item.protectedToken) ||
    !protectedTokenCandidates(
      item.protectedToken,
      item.protectedTokenCandidates
    ) ||
    item.policyVersion !== policy.policyVersion ||
    !opaque(item.locale, 35) ||
    !Array.isArray(item.decisions) ||
    item.decisions.length !== policy.optionalPurposes.length
  )
    return false;
  const expected = new Map(
    policy.optionalPurposes.map((entry) => [entry.purposeCode, entry])
  );
  for (const decision of item.decisions) {
    if (
      !decision ||
      typeof decision !== 'object' ||
      !exactKeys(decision, ['purposeCode', 'granted', 'presentedNotice']) ||
      !code(decision.purposeCode) ||
      typeof decision.granted !== 'boolean'
    )
      return false;
    const entry = expected.get(decision.purposeCode);
    if (
      !entry ||
      !presentedNotice(
        decision.presentedNotice,
        item.locale,
        entry.noticeDocumentCode
      )
    )
      return false;
    expected.delete(decision.purposeCode);
  }
  return expected.size === 0;
}

function validCommandContext(
  value: unknown
): value is ConsentPreferenceCommandContext {
  if (!value || typeof value !== 'object') return false;
  const context = value as ConsentPreferenceCommandContext;
  const keys = Object.keys(value);
  if (
    keys.length !== 2 ||
    !keys.includes('correlationId') ||
    !keys.includes('channelCode') ||
    !correlationIdentifier(context.correlationId) ||
    !channel(context.channelCode)
  )
    return false;
  return true;
}

function invalid<T>(): ConsentEvidenceResult<T> {
  return { ok: false, status: 400, code: 'invalid-input', message: INVALID };
}

function confirmation(
  request: ConsentReplaceOptionalPreferencesRequest,
  policy: ConsentPreferencePolicy,
  handoffProofId: string
): ConsentPreferenceConfirmation {
  const selectedPurposeCodes = request.decisions
    .filter((decision) => decision.granted)
    .map((decision) => decision.purposeCode)
    .sort(compareCodePoints);
  const selected = new Set(selectedPurposeCodes);
  const activeProviderGateIds = [
    ...new Set(
      policy.optionalPurposes
        .filter((entry) => selected.has(entry.purposeCode))
        .flatMap((entry) => entry.providerGateIds)
    )
  ].sort(compareCodePoints);
  const proof: ConsentPreferenceHandoffProof = {
    id: handoffProofId,
    kind: 'consent-preference-replacement-v1'
  };
  return Object.freeze({
    policyVersion: policy.policyVersion,
    locale: request.locale,
    selectedPurposeCodes: Object.freeze(selectedPurposeCodes),
    activeProviderGateIds: Object.freeze(activeProviderGateIds),
    proof: Object.freeze(proof)
  });
}

export function createConsentPreferenceService(
  options: ConsentPreferenceServiceOptions
): ConsentPreferenceService {
  const policyValid = validateConsentPreferencePolicy(options.policy);
  const hashProvider = options.hashProvider ?? {
    hash: (value: string) =>
      createHash('sha256').update(value, 'utf8').digest('hex')
  };
  const service: ConsentPreferenceService = {
    async readPublicCatalogue(request) {
      if (
        !policyValid ||
        !request ||
        !opaque(request.locale, 35) ||
        (request.protectedToken === undefined &&
          request.protectedTokenCandidates !== undefined) ||
        (request.protectedToken !== undefined &&
          (!protectedToken(request.protectedToken) ||
            !protectedTokenCandidates(
              request.protectedToken,
              request.protectedTokenCandidates
            )))
      )
        return invalid();
      try {
        const at = options.clock?.now() ?? new Date();
        if (!(at instanceof Date) || !Number.isFinite(at.getTime())) {
          return {
            ok: false,
            status: 503,
            code: 'unavailable',
            message: UNAVAILABLE
          };
        }
        const data = await options.repository.readPublicCatalogue(
          request.protectedToken,
          options.policy,
          request.locale,
          at,
          request.protectedTokenCandidates
        );
        return data
          ? { ok: true, status: 200, data, replayed: false }
          : { ok: false, status: 409, code: 'conflict', message: CONFLICT };
      } catch {
        return {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: UNAVAILABLE
        };
      }
    },
    async replaceOptionalPreferences(request, context) {
      if (
        !policyValid ||
        options.policy.optionalPurposes.length === 0 ||
        !validRequest(request, options.policy) ||
        !validCommandContext(context)
      )
        return invalid();
      try {
        const candidates = protectedTokenCandidates(
          request.protectedToken,
          request.protectedTokenCandidates
        );
        if (!candidates) return invalid();
        const fingerprints = candidates.map((candidate) =>
          hashProvider.hash(
            canonicalizeConsentPreferenceRequest(
              { ...request, protectedToken: candidate },
              options.policy,
              context.channelCode
            )
          )
        );
        if (fingerprints.some((fingerprint) => !hash(fingerprint))) {
          return {
            ok: false,
            status: 503,
            code: 'unavailable',
            message: UNAVAILABLE
          };
        }
        const fingerprint = fingerprints[0]!;
        const trustedRequest: ConsentRecordOptionalPreferencesRequest =
          Object.freeze({
            protectedToken: request.protectedToken,
            protectedTokenCandidates: candidates,
            policyVersion: request.policyVersion,
            locale: request.locale,
            decisions: request.decisions,
            correlationId: context.correlationId,
            channelCode: context.channelCode
          });
        const written = await options.repository.replaceOptionalPreferences(
          trustedRequest,
          options.policy,
          fingerprint,
          Object.freeze([...new Set(fingerprints)])
        );
        if (
          (written.outcome === 'created' || written.outcome === 'replayed') &&
          written.action
        ) {
          return {
            ok: true,
            status: 200,
            data: confirmation(
              request,
              options.policy,
              written.action.handoffProofId
            ),
            replayed: written.outcome === 'replayed'
          };
        }
        if (written.outcome === 'not-found') {
          return {
            ok: false,
            status: 404,
            code: 'not-found',
            message: 'Consent preference subject was not found.'
          };
        }
        if (written.outcome === 'unavailable') {
          return {
            ok: false,
            status: 503,
            code: 'unavailable',
            message: UNAVAILABLE
          };
        }
        return { ok: false, status: 409, code: 'conflict', message: CONFLICT };
      } catch {
        return {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: UNAVAILABLE
        };
      }
    }
  };
  return Object.freeze(service);
}
