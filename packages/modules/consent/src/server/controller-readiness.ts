import {
  type ConsentControllerReadiness,
  type ConsentControllerReadinessDiagnostic,
  type ConsentControllerReadinessInput,
  type ConsentControllerReadinessReasonCode,
  type ConsentDocumentRecord,
  type ConsentDocumentVersionRecord,
  type ConsentProviderGateBinding,
  type ConsentPreferencePolicy,
  type ConsentPurposeRecord
} from './contracts';
import { validateConsentPreferencePolicy } from './preference-service';

const MAX_DIAGNOSTICS = 64;

function opaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function code(value: unknown, maximum = 128): value is string {
  return opaque(value, maximum) && /^[a-z][a-z0-9-]*$/u.test(value);
}

function locale(value: unknown): value is string {
  return opaque(value, 35) && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u.test(value);
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function exactKeys(value: object, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === expected.length &&
    expected.every((key) => keys.includes(key))
  );
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function diagnostic(
  reasonCode: ConsentControllerReadinessReasonCode,
  identifiers: Partial<
    Pick<
      ConsentControllerReadinessDiagnostic,
      'purposeCode' | 'documentCode' | 'locale' | 'gateId'
    >
  > = {}
): ConsentControllerReadinessDiagnostic {
  const bounded: ConsentControllerReadinessDiagnostic = { reasonCode };
  for (const key of [
    'purposeCode',
    'documentCode',
    'locale',
    'gateId'
  ] as const) {
    const value = identifiers[key];
    if (value !== undefined && opaque(value, 128)) {
      (bounded as unknown as Record<string, string>)[key] = value;
    }
  }
  return Object.freeze(bounded);
}

function diagnosticKey(value: ConsentControllerReadinessDiagnostic): string {
  return [
    value.reasonCode,
    value.purposeCode ?? '',
    value.documentCode ?? '',
    value.locale ?? '',
    value.gateId ?? ''
  ].join('\u0000');
}

function compareDiagnostics(
  left: ConsentControllerReadinessDiagnostic,
  right: ConsentControllerReadinessDiagnostic
): number {
  const leftKey = diagnosticKey(left);
  const rightKey = diagnosticKey(right);
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

function freezeDiagnostics(
  values: readonly ConsentControllerReadinessDiagnostic[]
): readonly ConsentControllerReadinessDiagnostic[] {
  const unique = new Map<string, ConsentControllerReadinessDiagnostic>();
  for (const value of values) unique.set(diagnosticKey(value), value);
  const ordered = [...unique.values()].sort(compareDiagnostics);
  if (ordered.length <= MAX_DIAGNOSTICS) return Object.freeze(ordered);
  const bounded = ordered.slice(0, MAX_DIAGNOSTICS - 1);
  bounded.push(diagnostic('diagnostics-truncated'));
  return Object.freeze(bounded);
}

function policyVersion(value: unknown): string | null {
  if (!object(value)) return null;
  return opaque(value.policyVersion, 64) ? value.policyVersion : null;
}

function purposeRecord(value: unknown): value is ConsentPurposeRecord {
  if (!object(value)) return false;
  return (
    opaque(value.id, 36) &&
    code(value.code) &&
    code(value.categoryCode, 64) &&
    code(value.policyCode, 64) &&
    opaque(value.labelMessageKey, 128) &&
    (value.descriptionMessageKey === undefined ||
      value.descriptionMessageKey === null ||
      opaque(value.descriptionMessageKey, 128)) &&
    typeof value.active === 'boolean' &&
    Number.isSafeInteger(value.sortOrder)
  );
}

function documentRecord(value: unknown): value is ConsentDocumentRecord {
  if (!object(value)) return false;
  return (
    opaque(value.id, 36) &&
    code(value.code) &&
    (value.kind === 'terms' ||
      value.kind === 'privacy-notice' ||
      value.kind === 'purpose-notice' ||
      value.kind === 'other') &&
    typeof value.enabled === 'boolean'
  );
}

function versionRecord(value: unknown): value is ConsentDocumentVersionRecord {
  if (!object(value)) return false;
  return (
    opaque(value.id, 36) &&
    opaque(value.documentId, 36) &&
    opaque(value.versionLabel, 64) &&
    (value.state === 'draft' ||
      value.state === 'published' ||
      value.state === 'retired')
  );
}

interface LocalizationIdentity {
  readonly versionId: string;
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
}

function localizationIdentity(value: unknown): LocalizationIdentity | null {
  if (
    !object(value) ||
    !opaque(value.versionId, 36) ||
    !code(value.documentCode) ||
    !opaque(value.versionLabel, 64) ||
    !locale(value.locale)
  )
    return null;
  return {
    versionId: value.versionId,
    documentCode: value.documentCode,
    versionLabel: value.versionLabel,
    locale: value.locale
  };
}

function catalogueArrays(value: unknown): {
  readonly documents: readonly unknown[];
  readonly versions: readonly unknown[];
  readonly localizations: readonly unknown[];
  readonly purposes: readonly unknown[];
  readonly valid: boolean;
} {
  if (!object(value)) {
    return {
      documents: [],
      versions: [],
      localizations: [],
      purposes: [],
      valid: false
    };
  }
  const documents = value.documents;
  const versions = value.versions;
  const localizations = value.localizations;
  const purposes = value.purposes;
  const valid =
    Array.isArray(documents) &&
    Array.isArray(versions) &&
    Array.isArray(localizations) &&
    Array.isArray(purposes);
  return {
    documents: Array.isArray(documents) ? documents : [],
    versions: Array.isArray(versions) ? versions : [],
    localizations: Array.isArray(localizations) ? localizations : [],
    purposes: Array.isArray(purposes) ? purposes : [],
    valid
  };
}

function dateDescending(left: Date | null, right: Date | null): number {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return right.getTime() - left.getTime();
}

function currentVersion(
  versions: readonly ConsentDocumentVersionRecord[],
  documentId: string,
  at: Date
): {
  readonly version: ConsentDocumentVersionRecord | null;
  readonly invalidDates: boolean;
  readonly hasPublished: boolean;
} {
  const published = versions.filter(
    (item) => item.documentId === documentId && item.state === 'published'
  );
  let invalidDates = false;
  const eligible: ConsentDocumentVersionRecord[] = [];
  for (const version of published) {
    const publishedAt = version.publishedAt;
    const effectiveAt = version.effectiveAt;
    if (
      !validDate(publishedAt) ||
      (effectiveAt !== undefined &&
        effectiveAt !== null &&
        !validDate(effectiveAt))
    ) {
      invalidDates = true;
      continue;
    }
    if (
      publishedAt.getTime() <= at.getTime() &&
      (effectiveAt === undefined ||
        effectiveAt === null ||
        effectiveAt.getTime() <= at.getTime())
    ) {
      eligible.push(version);
    }
  }
  eligible.sort((left, right) => {
    const effective = dateDescending(
      left.effectiveAt === undefined || left.effectiveAt === null
        ? null
        : left.effectiveAt,
      right.effectiveAt === undefined || right.effectiveAt === null
        ? null
        : right.effectiveAt
    );
    if (effective !== 0) return effective;
    const published = dateDescending(left.publishedAt!, right.publishedAt!);
    if (published !== 0) return published;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return {
    version: eligible[0] ?? null,
    invalidDates,
    hasPublished: published.length > 0
  };
}

function addNoticeDiagnostics(
  diagnostics: ConsentControllerReadinessDiagnostic[],
  entry: ConsentPreferencePolicy['optionalPurposes'][number],
  documentsByCode: ReadonlyMap<string, readonly ConsentDocumentRecord[]>,
  versions: readonly ConsentDocumentVersionRecord[],
  localizations: readonly LocalizationIdentity[],
  activeLocales: readonly string[],
  at: Date | null
): void {
  const documentCode = entry.noticeDocumentCode;
  const documents = documentsByCode.get(documentCode) ?? [];
  if (documents.length === 0) {
    diagnostics.push(
      diagnostic('notice-document-missing', {
        purposeCode: entry.purposeCode,
        documentCode
      })
    );
    return;
  }
  if (documents.length !== 1) {
    diagnostics.push(
      diagnostic('notice-document-duplicate', {
        purposeCode: entry.purposeCode,
        documentCode
      })
    );
    return;
  }
  const document = documents[0]!;
  if (!document.enabled) {
    diagnostics.push(
      diagnostic('notice-document-disabled', {
        purposeCode: entry.purposeCode,
        documentCode
      })
    );
    return;
  }
  if (!at) return;
  const selected = currentVersion(versions, document.id, at);
  if (selected.invalidDates) {
    diagnostics.push(
      diagnostic('notice-version-date-invalid', {
        purposeCode: entry.purposeCode,
        documentCode
      })
    );
    return;
  }
  if (!selected.version) {
    diagnostics.push(
      diagnostic(
        selected.hasPublished
          ? 'notice-version-not-current'
          : 'notice-version-missing',
        { purposeCode: entry.purposeCode, documentCode }
      )
    );
    return;
  }
  for (const activeLocale of activeLocales) {
    const matches = localizations.filter(
      (item) =>
        item.versionId === selected.version!.id && item.locale === activeLocale
    );
    if (matches.length === 0) {
      diagnostics.push(
        diagnostic('notice-localization-missing', {
          purposeCode: entry.purposeCode,
          documentCode,
          locale: activeLocale
        })
      );
    } else if (matches.length !== 1) {
      diagnostics.push(
        diagnostic('notice-localization-duplicate', {
          purposeCode: entry.purposeCode,
          documentCode,
          locale: activeLocale
        })
      );
    } else if (
      matches[0]!.documentCode !== documentCode ||
      matches[0]!.versionLabel !== selected.version.versionLabel
    ) {
      diagnostics.push(
        diagnostic('notice-localization-mismatch', {
          purposeCode: entry.purposeCode,
          documentCode,
          locale: activeLocale
        })
      );
    }
  }
}

function finish(
  mode: ConsentControllerReadiness['mode'],
  version: string | null,
  optionalPurposeCount: number,
  diagnostics: readonly ConsentControllerReadinessDiagnostic[]
): ConsentControllerReadiness {
  const boundedDiagnostics = freezeDiagnostics(diagnostics);
  return Object.freeze({
    ready: mode !== 'invalid' && boundedDiagnostics.length === 0,
    mode,
    policyVersion: version,
    optionalPurposeCount,
    diagnostics: boundedDiagnostics
  });
}

function bindings(value: unknown): {
  readonly values: readonly ConsentProviderGateBinding[];
  readonly malformed: boolean;
} {
  if (!Array.isArray(value)) return { values: [], malformed: true };
  const values: ConsentProviderGateBinding[] = [];
  let malformed = false;
  for (const item of value) {
    if (
      !object(item) ||
      !exactKeys(item, ['gateId', 'purposeCode']) ||
      !code(item.gateId) ||
      !code(item.purposeCode)
    ) {
      malformed = true;
      continue;
    }
    values.push({
      gateId: item.gateId,
      purposeCode: item.purposeCode as ConsentProviderGateBinding['purposeCode']
    });
  }
  return { values, malformed };
}

/**
 * Evaluates only whether controller-owned declarations and private catalogue
 * metadata are internally ready. Presentation readiness is an installation
 * assertion, not proof of legal adequacy or provider non-loading.
 */
export function evaluateConsentControllerReadiness(
  input: ConsentControllerReadinessInput
): ConsentControllerReadiness {
  const diagnostics: ConsentControllerReadinessDiagnostic[] = [];
  const inputValue: Record<string, unknown> = object(input)
    ? (input as unknown as Record<string, unknown>)
    : {};
  const rawPolicy = inputValue.policy;
  let policyValid: boolean;
  try {
    policyValid = validateConsentPreferencePolicy(rawPolicy);
  } catch {
    policyValid = false;
  }
  const version = policyVersion(rawPolicy);
  const rawOptionalPurposes =
    object(rawPolicy) && Array.isArray(rawPolicy.optionalPurposes)
      ? rawPolicy.optionalPurposes.length
      : 0;
  const optionalPurposeCount = Number.isSafeInteger(rawOptionalPurposes)
    ? rawOptionalPurposes
    : 0;
  const mode: ConsentControllerReadiness['mode'] = !policyValid
    ? 'invalid'
    : optionalPurposeCount === 0
      ? 'necessary-only'
      : 'optional';
  if (!policyValid) diagnostics.push(diagnostic('invalid-policy'));

  const rawLocales = inputValue.activeLocales;
  let activeLocales: readonly string[] = [];
  let localesValid = Array.isArray(rawLocales) && rawLocales.length > 0;
  if (localesValid) {
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const item of rawLocales as readonly unknown[]) {
      const key = typeof item === 'string' ? item.toLowerCase() : '';
      if (!locale(item) || seen.has(key)) {
        localesValid = false;
        continue;
      }
      seen.add(key);
      normalized.push(item);
    }
    if (localesValid) activeLocales = Object.freeze(normalized);
  }
  if (!localesValid) diagnostics.push(diagnostic('invalid-active-locales'));

  const rawPresentation = inputValue.presentationReady;
  if (typeof rawPresentation !== 'boolean')
    diagnostics.push(diagnostic('invalid-presentation'));
  else if (!rawPresentation)
    diagnostics.push(diagnostic('presentation-not-ready'));

  const rawAt = inputValue.at;
  const at: Date | null =
    rawAt === undefined ? new Date() : validDate(rawAt) ? rawAt : null;
  if (!at) diagnostics.push(diagnostic('invalid-evaluation-date'));

  const parsedBindings = bindings(inputValue.providerGateBindings);
  if (parsedBindings.malformed)
    diagnostics.push(diagnostic('malformed-provider-binding'));
  const seenBindings = new Set<string>();
  for (const binding of parsedBindings.values) {
    if (seenBindings.has(binding.gateId)) {
      diagnostics.push(
        diagnostic('duplicate-provider-binding', {
          gateId: binding.gateId,
          purposeCode: binding.purposeCode
        })
      );
    }
    seenBindings.add(binding.gateId);
  }

  if (mode === 'necessary-only') {
    for (const binding of parsedBindings.values) {
      diagnostics.push(
        diagnostic('provider-gate-extra', {
          gateId: binding.gateId,
          purposeCode: binding.purposeCode
        })
      );
    }
    return finish(mode, version, optionalPurposeCount, diagnostics);
  }
  if (mode === 'invalid')
    return finish(mode, version, optionalPurposeCount, diagnostics);

  const policy = rawPolicy as ConsentPreferencePolicy;
  const expectedBindings = new Map(
    policy.optionalPurposes.flatMap((entry) =>
      entry.providerGateIds.map(
        (gateId) => [gateId, entry.purposeCode] as const
      )
    )
  );
  for (const binding of parsedBindings.values) {
    const expectedPurpose = expectedBindings.get(binding.gateId);
    if (expectedPurpose === undefined) {
      diagnostics.push(
        diagnostic('provider-gate-extra', {
          gateId: binding.gateId,
          purposeCode: binding.purposeCode
        })
      );
    } else if (expectedPurpose !== binding.purposeCode) {
      diagnostics.push(
        diagnostic('provider-gate-purpose-mismatch', {
          gateId: binding.gateId,
          purposeCode: binding.purposeCode
        })
      );
    }
  }
  for (const [gateId, purposeCode] of expectedBindings) {
    if (!seenBindings.has(gateId)) {
      diagnostics.push(
        diagnostic('provider-gate-missing', { gateId, purposeCode })
      );
    }
  }

  const arrays = catalogueArrays(inputValue.catalogue);
  if (!arrays.valid) diagnostics.push(diagnostic('invalid-catalogue'));
  const validPurposes = new Map<string, ConsentPurposeRecord[]>();
  for (const item of arrays.purposes) {
    if (!purposeRecord(item)) {
      diagnostics.push(diagnostic('catalogue-purpose-malformed'));
      continue;
    }
    const entries = validPurposes.get(item.code) ?? [];
    entries.push(item);
    validPurposes.set(item.code, entries);
  }
  const documentsByCode = new Map<string, ConsentDocumentRecord[]>();
  for (const item of arrays.documents) {
    if (!documentRecord(item)) {
      diagnostics.push(diagnostic('invalid-catalogue'));
      continue;
    }
    const entries = documentsByCode.get(item.code) ?? [];
    entries.push(item);
    documentsByCode.set(item.code, entries);
  }
  for (const entries of validPurposes.values()) {
    if (entries.length > 1)
      diagnostics.push(
        diagnostic('catalogue-purpose-duplicate', {
          purposeCode: entries[0]!.code
        })
      );
  }
  const validVersions: ConsentDocumentVersionRecord[] = [];
  for (const item of arrays.versions) {
    if (versionRecord(item)) validVersions.push(item);
    else diagnostics.push(diagnostic('invalid-catalogue'));
  }
  const localizations: LocalizationIdentity[] = [];
  for (const item of arrays.localizations) {
    const identity = localizationIdentity(item);
    if (identity) localizations.push(identity);
    else diagnostics.push(diagnostic('invalid-catalogue'));
  }
  for (const entry of policy.optionalPurposes) {
    const purposes = validPurposes.get(entry.purposeCode) ?? [];
    if (purposes.length === 0) {
      diagnostics.push(
        diagnostic('catalogue-purpose-missing', {
          purposeCode: entry.purposeCode
        })
      );
    } else if (purposes.length === 1) {
      if (!purposes[0]!.active)
        diagnostics.push(
          diagnostic('catalogue-purpose-inactive', {
            purposeCode: entry.purposeCode
          })
        );
      if (purposes[0]!.policyCode !== entry.expectedPolicyCode) {
        diagnostics.push(
          diagnostic('catalogue-purpose-policy-mismatch', {
            purposeCode: entry.purposeCode
          })
        );
      }
    }
    addNoticeDiagnostics(
      diagnostics,
      entry,
      documentsByCode,
      validVersions,
      localizations,
      activeLocales,
      at
    );
  }
  return finish(mode, version, optionalPurposeCount, diagnostics);
}
