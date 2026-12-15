import {
  defineCapability,
  validateCapabilityDefinition,
  type CapabilityContract,
  type CapabilityContractVersion,
  type CapabilityId,
  type CapabilityReadiness,
  type CapabilityReadinessDiagnostic,
  type CapabilityRequirement
} from '@carlinacms/core/capabilities';

export interface CapabilityProvider<TContract = unknown> {
  readonly capability: CapabilityContract<TContract>;
  readonly value: TContract;
}

interface RegisteredCapability {
  readonly capability: CapabilityContract<unknown>;
  readonly value: unknown;
}

function compareRequirements(
  left: CapabilityRequirement,
  right: CapabilityRequirement
): number {
  const idOrder =
    left.capability.id < right.capability.id
      ? -1
      : left.capability.id > right.capability.id
        ? 1
        : 0;
  return (
    idOrder ||
    left.capability.version - right.capability.version ||
    Number(right.required) - Number(left.required)
  );
}

function freezeDiagnostic(
  diagnostic: CapabilityReadinessDiagnostic
): CapabilityReadinessDiagnostic {
  return Object.freeze(diagnostic);
}

function createMissingDiagnostic(
  requirement: CapabilityRequirement
): CapabilityReadinessDiagnostic {
  return freezeDiagnostic({
    id: requirement.capability.id,
    requestedVersion: requirement.capability.version,
    required: requirement.required,
    status: 'missing',
    message: `Capability "${requirement.capability.id}" contract version ${requirement.capability.version} is not registered.`
  });
}

function createIncompatibleDiagnostic(
  requirement: CapabilityRequirement,
  availableVersion: CapabilityContractVersion
): CapabilityReadinessDiagnostic {
  return freezeDiagnostic({
    id: requirement.capability.id,
    requestedVersion: requirement.capability.version,
    required: requirement.required,
    status: 'incompatible',
    availableVersion,
    message: `Capability "${requirement.capability.id}" requires contract version ${requirement.capability.version}, but version ${availableVersion} is registered.`
  });
}

function freezeReadiness(
  diagnostics: readonly CapabilityReadinessDiagnostic[]
): CapabilityReadiness {
  const missing = Object.freeze(
    diagnostics.filter((diagnostic) => diagnostic.status === 'missing')
  );
  const incompatible = Object.freeze(
    diagnostics.filter((diagnostic) => diagnostic.status === 'incompatible')
  );
  return Object.freeze({
    ready: diagnostics.every((diagnostic) => !diagnostic.required),
    diagnostics: Object.freeze([...diagnostics]),
    missing,
    incompatible
  });
}

export interface CapabilityContainer {
  register<TContract>(
    capability: CapabilityContract<TContract>,
    provider: CapabilityProvider<TContract>
  ): void;
  get<TContract>(
    capability: CapabilityContract<TContract>
  ): TContract | undefined;
  resolve<TContract>(capability: CapabilityContract<TContract>): TContract;
  evaluate(requirements: readonly CapabilityRequirement[]): CapabilityReadiness;
}

export function createCapabilityContainer(): CapabilityContainer {
  const providers = new Map<CapabilityId, RegisteredCapability>();

  const register = <TContract>(
    capability: CapabilityContract<TContract>,
    provider: CapabilityProvider<TContract>
  ): void => {
    validateCapabilityDefinition(capability);
    validateCapabilityDefinition(provider.capability);
    const existing = providers.get(capability.id);
    if (existing) {
      throw new Error(`Duplicate capability provider ID "${capability.id}".`);
    }
    if (
      provider.capability.id !== capability.id ||
      provider.capability.version !== capability.version
    ) {
      throw new Error(
        `Capability provider token mismatch for "${capability.id}": expected contract version ${capability.version}, received "${provider.capability.id}" version ${provider.capability.version}.`
      );
    }
    providers.set(capability.id, {
      capability: defineCapability({
        id: provider.capability.id,
        version: provider.capability.version,
        description: provider.capability.description
      }),
      value: provider.value
    });
  };

  const get = <TContract>(
    capability: CapabilityContract<TContract>
  ): TContract | undefined => {
    validateCapabilityDefinition(capability);
    const provider = providers.get(capability.id);
    if (!provider) return undefined;
    if (provider.capability.version !== capability.version) {
      throw new Error(
        `Capability "${capability.id}" requires contract version ${capability.version}, but version ${provider.capability.version} is registered.`
      );
    }
    return provider.value as TContract;
  };

  const resolve = <TContract>(
    capability: CapabilityContract<TContract>
  ): TContract => {
    const value = get(capability);
    if (value === undefined && !providers.has(capability.id)) {
      throw new Error(
        `Capability "${capability.id}" contract version ${capability.version} is not registered.`
      );
    }
    return value as TContract;
  };

  const evaluate = (
    requirements: readonly CapabilityRequirement[]
  ): CapabilityReadiness => {
    for (const requirement of requirements) {
      validateCapabilityDefinition(requirement.capability);
      if (typeof requirement.required !== 'boolean') {
        throw new Error(
          `Capability "${requirement.capability.id}" requirement must be required or optional.`
        );
      }
    }
    const diagnostics = requirements
      .slice()
      .sort(compareRequirements)
      .flatMap((requirement) => {
        const provider = providers.get(requirement.capability.id);
        if (!provider) return [createMissingDiagnostic(requirement)];
        if (provider.capability.version !== requirement.capability.version) {
          return [
            createIncompatibleDiagnostic(
              requirement,
              provider.capability.version
            )
          ];
        }
        return [];
      });
    return freezeReadiness(diagnostics);
  };

  return Object.freeze({ register, get, resolve, evaluate });
}
