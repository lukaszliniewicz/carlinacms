import type { ConsentCatalogueCode, ConsentMessageKey } from '../types';

/** Stable names emitted by the Consent progressive browser form. */
export const CONSENT_PREFERENCE_FORM_FIELDS = Object.freeze({
  policyVersion: 'policy_version',
  locale: 'locale',
  purposePrefix: 'purpose.',
  noticePrefix: 'notice.',
  submitIntent: 'consent_action'
} as const);

export const CONSENT_PREFERENCE_NOTICE_FIELD_PARTS = Object.freeze([
  'document_code',
  'version_label',
  'locale'
] as const);

export type ConsentPreferenceNoticeFieldPart =
  (typeof CONSENT_PREFERENCE_NOTICE_FIELD_PARTS)[number];

/**
 * Stable, closed names for the notice identity accompanying one purpose.
 * Purpose codes are policy-owned identifiers, never arbitrary field paths.
 */
export function consentPreferenceNoticeFieldName(
  purposeCode: string,
  part: ConsentPreferenceNoticeFieldPart
): string {
  if (
    typeof purposeCode !== 'string' ||
    purposeCode.length === 0 ||
    purposeCode.length > 128 ||
    !/^[a-z][a-z0-9-]*$/u.test(purposeCode)
  ) {
    throw new TypeError(
      'Consent preference notice fields require a bounded purpose code.'
    );
  }
  return `${CONSENT_PREFERENCE_FORM_FIELDS.noticePrefix}${purposeCode}.${part}`;
}

/** Reserved transport names owned by the registered Consent operation. */
export const CONSENT_PREFERENCE_BROWSER_FORM_FIELDS = Object.freeze({
  csrf: 'csrf_token',
  idempotencyKey: 'idempotency_key'
} as const);

export interface ConsentPreferencePurposeModel {
  readonly purposeCode: ConsentCatalogueCode;
  readonly categoryCode: ConsentCatalogueCode;
  readonly labelMessageKey: ConsentMessageKey | string;
  readonly descriptionMessageKey?: ConsentMessageKey | string | null;
  readonly notice: {
    readonly href: string;
    readonly labelMessageKey: ConsentMessageKey | string;
    /** Public identity; evidence hashes and localization IDs never leave the server. */
    readonly documentCode: ConsentCatalogueCode;
    readonly versionLabel: string;
    readonly locale: string;
  };
  /** True only when the server's confirmed preference projection selected it. */
  readonly selected: boolean;
}

export interface ConsentPreferenceCatalogueModel {
  readonly policyVersion: string;
  readonly locale: string;
  readonly purposes: readonly ConsentPreferencePurposeModel[];
}

export interface ConsentPreferenceWidgetMessageKeys {
  readonly title: ConsentMessageKey | string;
  readonly description?: ConsentMessageKey | string;
  readonly necessaryLegend: ConsentMessageKey | string;
  readonly necessaryLabel: ConsentMessageKey | string;
  readonly necessaryDescription: ConsentMessageKey | string;
  readonly optionalLegend: ConsentMessageKey | string;
  readonly saveChoices: ConsentMessageKey | string;
  readonly necessaryOnly: ConsentMessageKey | string;
  readonly linksLabel: ConsentMessageKey | string;
}

export type ConsentPreferenceMessageResolver = (key: string) => string;

export interface ConsentPreferenceFormEnvelope {
  /** Installation-owned action URL; no route is assumed by the module. */
  readonly action: string;
  readonly csrfToken: string;
  readonly idempotencyKey: string;
}

export interface ConsentPreferencePolicyLink {
  readonly href: string;
  readonly labelMessageKey: ConsentMessageKey | string;
}

export interface ConsentPreferenceWidgetLinks {
  readonly policy: ConsentPreferencePolicyLink;
  readonly settings?: ConsentPreferencePolicyLink;
}

export interface ConsentPreferenceWidgetError {
  readonly summaryMessageKey: ConsentMessageKey | string;
  readonly fieldMessageKeys?: Readonly<
    Record<string, ConsentMessageKey | string>
  >;
}

export interface ConsentProviderGateRuntime {
  readonly dispose?: () => void;
}

/**
 * Installation-owned gate. `load` is deliberately a callback so provider
 * SDKs never become static imports of the Consent package.
 */
export interface ConsentProviderGateDefinition {
  readonly id: string;
  readonly load: () => Promise<ConsentProviderGateRuntime | unknown>;
  readonly render?: (
    runtime: ConsentProviderGateRuntime | unknown,
    host: HTMLElement
  ) => void | (() => void);
}

export interface ConsentProviderGateSet {
  readonly gates: Readonly<Record<string, ConsentProviderGateDefinition>>;
  /** Server-confirmed active gate IDs, never raw browser intent. */
  readonly activeGateIds: readonly string[];
  /** Must be true only after a confirmed preference projection is available. */
  readonly confirmed: boolean;
}

/** Resolve confirmed gates without invoking any provider loader. */
export function resolveConsentProviderGates(
  set: ConsentProviderGateSet
): readonly ConsentProviderGateDefinition[] {
  if (!set.confirmed) return Object.freeze([]);
  const seen = new Set<string>();
  return Object.freeze(
    set.activeGateIds.flatMap((id) => {
      if (seen.has(id)) return [];
      seen.add(id);
      const gate = set.gates[id];
      return gate?.id === id ? [gate] : [];
    })
  );
}
