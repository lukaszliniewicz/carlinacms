declare const capabilityIdBrand: unique symbol;
declare const capabilityContractVersionBrand: unique symbol;
declare const capabilityContractBrand: unique symbol;

/** A stable, package-neutral identifier for an installation capability. */
export type CapabilityId = string & {
  readonly [capabilityIdBrand]: 'CapabilityId';
};

/** Capability contract versions are positive integers and match exactly. */
export type CapabilityContractVersion = number & {
  readonly [capabilityContractVersionBrand]: 'CapabilityContractVersion';
};

/**
 * A browser-safe capability token. The phantom member carries the provider
 * contract to TypeScript without putting a service, credential, or runtime
 * value into the neutral core registry.
 */
export interface CapabilityContract<TContract = unknown> {
  readonly id: CapabilityId;
  readonly version: CapabilityContractVersion;
  readonly description: string;
  readonly [capabilityContractBrand]?: TContract;
}

export type CapabilityToken<TContract = unknown> =
  CapabilityContract<TContract>;

export interface CapabilityDefinition<TContract = unknown> {
  readonly id: string;
  readonly version: number;
  readonly description: string;
  readonly [capabilityContractBrand]?: TContract;
}

export interface CapabilityRequirement<TContract = unknown> {
  readonly capability: CapabilityContract<TContract>;
  readonly required: boolean;
}

export type CapabilityReadinessStatus = 'missing' | 'incompatible';

export interface CapabilityReadinessDiagnostic {
  readonly id: CapabilityId;
  readonly requestedVersion: CapabilityContractVersion;
  readonly required: boolean;
  readonly status: CapabilityReadinessStatus;
  readonly availableVersion?: CapabilityContractVersion;
  readonly message: string;
}

export interface CapabilityReadiness {
  readonly ready: boolean;
  readonly diagnostics: readonly CapabilityReadinessDiagnostic[];
  readonly missing: readonly CapabilityReadinessDiagnostic[];
  readonly incompatible: readonly CapabilityReadinessDiagnostic[];
}

const identifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;

export function validateCapabilityDefinition<TContract = unknown>(
  definition: CapabilityDefinition<TContract>
): void {
  if (
    typeof definition.id !== 'string' ||
    !identifierPattern.test(definition.id)
  ) {
    throw new Error(
      `Capability "${String(definition.id)}" must use a lowercase dot- or hyphen-separated identifier.`
    );
  }
  if (
    typeof definition.version !== 'number' ||
    !Number.isInteger(definition.version) ||
    definition.version <= 0
  ) {
    throw new Error(
      `Capability "${definition.id}" must use a positive integer contract version.`
    );
  }
  if (
    typeof definition.description !== 'string' ||
    !definition.description.trim()
  ) {
    throw new Error(
      `Capability "${definition.id}" needs a human-readable description.`
    );
  }
}

export function defineCapability<TContract = unknown>(
  definition: CapabilityDefinition<TContract>
): CapabilityContract<TContract> {
  validateCapabilityDefinition(definition);
  return Object.freeze({
    id: definition.id as CapabilityId,
    version: definition.version as CapabilityContractVersion,
    description: definition.description
  });
}

export function defineCapabilityRequirement<TContract>(
  capability: CapabilityContract<TContract>,
  required = true
): CapabilityRequirement<TContract> {
  validateCapabilityDefinition(capability);
  if (typeof required !== 'boolean') {
    throw new Error(
      `Capability "${capability.id}" requirement must be required or optional.`
    );
  }
  return Object.freeze({
    capability: defineCapability<TContract>({
      id: capability.id,
      version: capability.version,
      description: capability.description
    }),
    required
  });
}

declare const capabilityCollectionBrand: unique symbol;

/** A port that any number of contributions may add entries to. */
export interface CapabilityCollection<TEntry = unknown> {
  readonly kind: 'collection';
  readonly id: CapabilityId;
  readonly version: CapabilityContractVersion;
  readonly description: string;
  readonly [capabilityCollectionBrand]?: TEntry;
}

export function defineCapabilityCollection<TEntry = unknown>(
  definition: CapabilityDefinition<TEntry>
): CapabilityCollection<TEntry> {
  validateCapabilityDefinition(definition);
  // Validation above fixes the identifier shape, so only the brands are cast.
  const collection: CapabilityCollection<TEntry> = {
    kind: 'collection',
    id: definition.id as CapabilityId,
    version: definition.version as CapabilityContractVersion,
    description: definition.description
  };
  return Object.freeze(collection);
}
