import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import {
  hasPrivateDomainControlCharacter,
  privateDomainBounds
} from './shared';

/**
 * A transient, provider-neutral address suggestion. The reference is opaque
 * to the caller and is meaningful only with the session that produced it;
 * primary and secondary are display strings, not a canonical address.
 */
export interface AddressAssistanceSuggestion {
  readonly reference: string;
  readonly primary: string;
  readonly secondary: string;
}

/**
 * The only address shape an address-assistance provider may return. A manual
 * address confirmed by the customer remains canonical; this value is a
 * transient editable draft and must not carry provider metadata.
 */
export interface AddressAssistanceAddress {
  readonly streetAddress: string;
  readonly postalCode: string;
  readonly locality: string;
  readonly region?: string;
  readonly countryCode: string;
}

export interface AddressAssistanceSuggestRequest {
  /** Free-form lookup text; providers must not persist it as CRM data. */
  readonly query: string;
  /** BCP-47-like locale used only for presentation and provider lookup. */
  readonly locale: string;
  /** Optional ISO 3166-1 alpha-2 country filters. */
  readonly countryCodes?: readonly string[];
  /** Opaque caller-owned session reference for the transient lookup. */
  readonly sessionReference: string;
}

export interface AddressAssistanceResolveRequest {
  /** The opaque reference returned for this transient session. */
  readonly suggestionReference: string;
  /** The same opaque session reference supplied to `suggest`. */
  readonly sessionReference: string;
}

export type AddressAssistanceOutcome =
  'ok' | 'unavailable' | 'not-found' | 'invalid';

/**
 * Closed result shape for optional assistance. Failure outcomes contain no
 * provider message, identifier, raw response, coordinate, or credential.
 */
export type AddressAssistanceResult<TValue> =
  | {
      readonly ok: true;
      readonly outcome: 'ok';
      readonly value: TValue;
    }
  | {
      readonly ok: false;
      readonly outcome: Exclude<AddressAssistanceOutcome, 'ok'>;
    };

export type AddressAssistanceSuggestResult = AddressAssistanceResult<
  readonly AddressAssistanceSuggestion[]
>;
export type AddressAssistanceResolveResult =
  AddressAssistanceResult<AddressAssistanceAddress>;

/**
 * Optional installation-owned address assistance. It improves entry but is
 * never required for a valid manually confirmed address. Providers must use
 * their own short-lived session/cache discipline and return only these
 * bounded DTOs.
 */
export interface AddressAssistanceContract {
  suggest(
    request: AddressAssistanceSuggestRequest
  ): Promise<AddressAssistanceSuggestResult>;
  resolveSuggestion(
    request: AddressAssistanceResolveRequest
  ): Promise<AddressAssistanceResolveResult>;
}

const addressAssistanceLocalePattern = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const addressAssistanceCountryCodePattern = /^[A-Z]{2}$/u;
const addressAssistanceOutcomes: readonly AddressAssistanceOutcome[] =
  Object.freeze(['ok', 'unavailable', 'not-found', 'invalid']);

function validAddressAssistanceText(
  value: unknown,
  maximum: number,
  allowEmpty = false
): value is string {
  return (
    typeof value === 'string' &&
    (allowEmpty || value.length > 0) &&
    value.length <= maximum &&
    value.trim() === value &&
    !hasPrivateDomainControlCharacter(value)
  );
}

function validAddressAssistanceOpaque(
  value: unknown,
  maximum: number
): value is string {
  return validAddressAssistanceText(value, maximum);
}

function exactAddressAssistanceShape(
  value: object,
  keys: readonly string[]
): boolean {
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string')
    ) {
      return false;
    }
    const sorted = [...(ownKeys as string[])].sort();
    const expected = [...keys].sort();
    return (
      sorted.every((key, index) => key === expected[index]) &&
      sorted.every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor?.enumerable === true &&
          descriptor.get === undefined &&
          descriptor.set === undefined
        );
      })
    );
  } catch {
    return false;
  }
}

function validAddressAssistanceCountryCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length ===
      privateDomainBounds.addressAssistanceCountryCodeCharacters &&
    addressAssistanceCountryCodePattern.test(value)
  );
}

function validAddressAssistanceSuggestRequestShape(
  request: unknown
): request is AddressAssistanceSuggestRequest {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    return false;
  const candidate = request as Partial<AddressAssistanceSuggestRequest>;
  return (
    validAddressAssistanceText(
      candidate.query,
      privateDomainBounds.addressAssistanceQueryCharacters
    ) &&
    validAddressAssistanceText(
      candidate.locale,
      privateDomainBounds.addressAssistanceLocaleCharacters
    ) &&
    addressAssistanceLocalePattern.test(candidate.locale) &&
    validAddressAssistanceOpaque(
      candidate.sessionReference,
      privateDomainBounds.addressAssistanceSessionReferenceCharacters
    ) &&
    (candidate.countryCodes === undefined ||
      (Array.isArray(candidate.countryCodes) &&
        candidate.countryCodes.length <=
          privateDomainBounds.addressAssistanceCountryCodes &&
        candidate.countryCodes.every(validAddressAssistanceCountryCode) &&
        new Set(candidate.countryCodes).size === candidate.countryCodes.length))
  );
}

/** Validate a complete optional address-assistance suggestion request. */
export function isValidAddressAssistanceSuggestRequest(
  request: unknown
): request is AddressAssistanceSuggestRequest {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    return false;
  try {
    const keys = Object.hasOwn(request, 'countryCodes')
      ? ['countryCodes', 'locale', 'query', 'sessionReference']
      : ['locale', 'query', 'sessionReference'];
    return (
      exactAddressAssistanceShape(request, keys) &&
      validAddressAssistanceSuggestRequestShape(request)
    );
  } catch {
    return false;
  }
}

export function validateAddressAssistanceSuggestRequest(
  request: unknown
): asserts request is AddressAssistanceSuggestRequest {
  if (!isValidAddressAssistanceSuggestRequest(request)) {
    throw new TypeError('Address assistance suggestion request is invalid.');
  }
}

/** Validate the bounded opaque selection and its transient session binding. */
export function isValidAddressAssistanceResolveRequest(
  request: unknown
): request is AddressAssistanceResolveRequest {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    return false;
  try {
    return (
      exactAddressAssistanceShape(request, [
        'sessionReference',
        'suggestionReference'
      ]) &&
      validAddressAssistanceOpaque(
        (request as Partial<AddressAssistanceResolveRequest>).sessionReference,
        privateDomainBounds.addressAssistanceSessionReferenceCharacters
      ) &&
      validAddressAssistanceOpaque(
        (request as Partial<AddressAssistanceResolveRequest>)
          .suggestionReference,
        privateDomainBounds.addressAssistanceSuggestionReferenceCharacters
      )
    );
  } catch {
    return false;
  }
}

export function validateAddressAssistanceResolveRequest(
  request: unknown
): asserts request is AddressAssistanceResolveRequest {
  if (!isValidAddressAssistanceResolveRequest(request)) {
    throw new TypeError('Address assistance resolution request is invalid.');
  }
}

function normalizeAddressAssistanceSuggestion(
  value: unknown
): AddressAssistanceSuggestion {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactAddressAssistanceShape(value, ['primary', 'reference', 'secondary'])
  ) {
    throw new TypeError('Address assistance suggestion is invalid.');
  }
  const suggestion = value as Partial<AddressAssistanceSuggestion>;
  if (
    !validAddressAssistanceOpaque(
      suggestion.reference,
      privateDomainBounds.addressAssistanceSuggestionReferenceCharacters
    ) ||
    !validAddressAssistanceText(
      suggestion.primary,
      privateDomainBounds.addressAssistanceSuggestionPrimaryCharacters
    ) ||
    !validAddressAssistanceText(
      suggestion.secondary,
      privateDomainBounds.addressAssistanceSuggestionSecondaryCharacters
    )
  ) {
    throw new TypeError('Address assistance suggestion is invalid.');
  }
  return Object.freeze({
    reference: suggestion.reference,
    primary: suggestion.primary,
    secondary: suggestion.secondary
  });
}

function normalizeAddressAssistanceAddress(
  value: unknown
): AddressAssistanceAddress {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Address assistance address is invalid.');
  }
  const keys = Object.hasOwn(value, 'region')
    ? ['countryCode', 'locality', 'postalCode', 'region', 'streetAddress']
    : ['countryCode', 'locality', 'postalCode', 'streetAddress'];
  if (!exactAddressAssistanceShape(value, keys)) {
    throw new TypeError('Address assistance address is invalid.');
  }
  const address = value as Partial<AddressAssistanceAddress>;
  if (
    !validAddressAssistanceText(
      address.streetAddress,
      privateDomainBounds.addressAssistanceStreetAddressCharacters
    ) ||
    !validAddressAssistanceText(
      address.postalCode,
      privateDomainBounds.addressAssistancePostalCodeCharacters
    ) ||
    !validAddressAssistanceText(
      address.locality,
      privateDomainBounds.addressAssistanceLocalityCharacters
    ) ||
    (address.region !== undefined &&
      !validAddressAssistanceText(
        address.region,
        privateDomainBounds.addressAssistanceRegionCharacters
      )) ||
    !validAddressAssistanceCountryCode(address.countryCode)
  ) {
    throw new TypeError('Address assistance address is invalid.');
  }
  return Object.freeze({
    streetAddress: address.streetAddress,
    postalCode: address.postalCode,
    locality: address.locality,
    ...(address.region !== undefined ? { region: address.region } : {}),
    countryCode: address.countryCode
  });
}

function normalizeAddressAssistanceFailure(
  value: unknown
): AddressAssistanceResult<never> | undefined {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactAddressAssistanceShape(value, ['ok', 'outcome']) ||
    (value as { readonly ok?: unknown }).ok !== false
  )
    return undefined;
  const outcome = (value as { readonly outcome?: unknown }).outcome;
  if (
    !addressAssistanceOutcomes.includes(outcome as AddressAssistanceOutcome) ||
    outcome === 'ok'
  )
    return undefined;
  return Object.freeze({
    ok: false as const,
    outcome: outcome as Exclude<AddressAssistanceOutcome, 'ok'>
  });
}

function normalizeAddressAssistanceResult<TValue>(
  value: unknown,
  normalizeValue: (value: unknown) => TValue
): AddressAssistanceResult<TValue> {
  const failure = normalizeAddressAssistanceFailure(value);
  if (failure) return failure as AddressAssistanceResult<TValue>;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactAddressAssistanceShape(value, ['ok', 'outcome', 'value']) ||
    (value as { readonly ok?: unknown }).ok !== true ||
    (value as { readonly outcome?: unknown }).outcome !== 'ok'
  ) {
    throw new TypeError('Address assistance result is invalid.');
  }
  return Object.freeze({
    ok: true as const,
    outcome: 'ok' as const,
    value: normalizeValue((value as { readonly value: unknown }).value)
  });
}

/** Validate and deeply freeze a provider suggestion result. */
export function normalizeAddressAssistanceSuggestResult(
  value: unknown
): AddressAssistanceSuggestResult {
  return normalizeAddressAssistanceResult(value, (suggestions) => {
    if (
      !Array.isArray(suggestions) ||
      suggestions.length > privateDomainBounds.addressAssistanceSuggestions
    ) {
      throw new TypeError('Address assistance suggestions are invalid.');
    }
    const normalized = suggestions.map(normalizeAddressAssistanceSuggestion);
    if (
      new Set(normalized.map((suggestion) => suggestion.reference)).size !==
      normalized.length
    ) {
      throw new TypeError('Address assistance suggestions are invalid.');
    }
    return Object.freeze(normalized);
  });
}

/** Validate and deeply freeze a provider resolved-address result. */
export function normalizeAddressAssistanceResolveResult(
  value: unknown
): AddressAssistanceResolveResult {
  return normalizeAddressAssistanceResult(
    value,
    normalizeAddressAssistanceAddress
  );
}

export const addressAssistanceCapability =
  defineCapability<AddressAssistanceContract>({
    id: 'address.assistance',
    version: 1,
    description:
      'Provide optional transient address suggestions and bounded editable address resolution.'
  });

export type AddressAssistanceCapability =
  CapabilityContract<AddressAssistanceContract>;
