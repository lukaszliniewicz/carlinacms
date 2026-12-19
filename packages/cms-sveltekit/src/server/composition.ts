import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';
import {
  validateCapabilityDefinition,
  type CapabilityCollection,
  type CapabilityContract,
  type CapabilityContractVersion,
  type CapabilityReadiness,
  type CapabilityRequirement
} from '@carlinacms/core/capabilities';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { AdminContributedScreen } from './admin/router';
import type { ApiCredential } from './api/auth';
import {
  createCapabilityContainer,
  type CapabilityContainer,
  type CapabilityProvider
} from './capabilities';
import type {
  OperationRegistration,
  ServerOperationRegistry
} from './operations/registry';
import {
  createForwarder,
  createServicesView
} from './composition-internals/forwarders';
import {
  readSiteConfiguration,
  type ConfigurationIssue,
  type ConfigurationOutcome
} from './composition-internals/configuration';

export type CompositionEnvironment = Readonly<
  Record<string, string | undefined>
>;

export interface ContributionConfigureContext {
  readonly environment: CompositionEnvironment;
  readonly site: SiteDefinition;
  /** Claim key material under a named domain; one key may not appear in two domains. */
  claimKeys(domain: string, keys: readonly Uint8Array[]): void;
  /** Whether the composition provides a capability this contribution requires; reading it binds nothing. */
  provided(capability: CapabilityContract): boolean;
}

export interface CollectionEntry<TEntry = unknown> {
  readonly collection: CapabilityCollection<TEntry>;
  readonly value: TEntry;
}

export interface ContributionBinding<TServices> {
  readonly services?: TServices;
  readonly ports?: readonly CapabilityProvider[];
  readonly entries?: readonly CollectionEntry[];
}

export interface ContributionBindContext<TConfiguration> {
  readonly configuration: TConfiguration;
  readonly site: SiteDefinition;
  database<TDatabase = unknown>(): TDatabase;
  port<TContract>(capability: CapabilityContract<TContract>): TContract;
  optionalPort<TContract>(
    capability: CapabilityContract<TContract>
  ): TContract | undefined;
  collect<TEntry>(collection: CapabilityCollection<TEntry>): readonly TEntry[];
  servicesOf<TServices>(
    contribution: SiteContribution<unknown, TServices>
  ): TServices;
}

export interface ContributionLazyContext<TServices> {
  /** The site definition; reading it binds nothing. */
  readonly site: SiteDefinition;
  /** Members forward method calls to the bound services. */
  readonly services: TServices;
  /** The bound services; binds the contribution on first call. */
  resolve(): TServices;
  /** The installation database; called only when a hook asks for it. */
  database<TDatabase = unknown>(): TDatabase;
  port<TContract>(capability: CapabilityContract<TContract>): TContract;
  /** The site's operation registry; reading it stays inert until a method is called. */
  readonly operationRegistry: ServerOperationRegistry;
}

/**
 * Registers one module's MCP tools on a server built for one credential. Each
 * tool goes through `registerMcpOperation` from `@carlinacms/agent`, which
 * offers it only when the credential holds that operation's role and scopes.
 * The engine never calls the server: the agent package owns its type, so a
 * module's registrar declares `server: McpServer` itself.
 */
export type ContributionMcpRegistrar = (
  server: never,
  credential: ApiCredential,
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) => void;

/**
 * One module's part of a site composition. Create it where the composition is
 * created: a contribution that keeps objects between its hooks serves the
 * composition that last built it.
 */
export interface SiteContribution<
  TConfiguration = unknown,
  TServices = unknown
> {
  readonly id: string;
  readonly moduleId?: string;
  readonly provides?: readonly CapabilityContract[];
  readonly adds?: readonly CapabilityCollection[];
  readonly requires?: readonly CapabilityRequirement[];
  readonly collects?: readonly CapabilityCollection[];
  configure?(context: ContributionConfigureContext): TConfiguration;
  bind(
    context: ContributionBindContext<TConfiguration>
  ): ContributionBinding<TServices>;
  operations?(
    context: ContributionLazyContext<TServices>
  ): readonly OperationRegistration[];
  runtimes?(
    context: ContributionLazyContext<TServices>
  ): readonly ApplicationModuleRuntime[];
  adminScreens?(
    context: ContributionLazyContext<TServices>
  ): readonly AdminContributedScreen[];
  /**
   * The module's MCP tools, so that every action its admin screens offer is
   * also reachable by an agent acting for the same role. The site's MCP
   * application calls `SiteComposition.registerMcpOperations` from its
   * `registerModuleOperations` hook in the `domain` phase.
   */
  mcpOperations?(
    context: ContributionLazyContext<TServices>
  ): ContributionMcpRegistrar;
}

// A contribution id is either `name`, `@scope/name` or the package-qualified
// `@scope/package/name` the engine packages themselves use.
const contributionIdPattern =
  /^(?:@[a-z0-9][a-z0-9-]*\/(?:[a-z0-9][a-z0-9._-]*\/)?)?[a-z0-9][a-z0-9._-]*$/;

export function defineContribution<
  TConfiguration = undefined,
  TServices = undefined
>(
  definition: SiteContribution<TConfiguration, TServices>
): SiteContribution<TConfiguration, TServices> {
  if (
    typeof definition.id !== 'string' ||
    !contributionIdPattern.test(definition.id)
  ) {
    throw new Error(`Contribution id "${String(definition.id)}" is invalid.`);
  }
  for (const capability of definition.provides ?? []) {
    validateCapabilityDefinition(capability);
  }
  for (const collection of definition.adds ?? []) {
    validateCapabilityDefinition(collection);
  }
  for (const requirement of definition.requires ?? []) {
    validateCapabilityDefinition(requirement.capability);
  }
  for (const collection of definition.collects ?? []) {
    validateCapabilityDefinition(collection);
  }
  return Object.freeze({
    ...definition,
    ...(definition.provides
      ? { provides: Object.freeze([...definition.provides]) }
      : {}),
    ...(definition.adds ? { adds: Object.freeze([...definition.adds]) } : {}),
    ...(definition.requires
      ? { requires: Object.freeze([...definition.requires]) }
      : {}),
    ...(definition.collects
      ? { collects: Object.freeze([...definition.collects]) }
      : {})
  });
}

export function provide<TContract>(
  capability: CapabilityContract<TContract>,
  value: TContract
): CapabilityProvider<TContract> {
  return Object.freeze({ capability, value });
}

export function entry<TEntry>(
  collection: CapabilityCollection<TEntry>,
  value: TEntry
): CollectionEntry<TEntry> {
  return Object.freeze({ collection, value });
}

export interface SiteCompositionOptions {
  readonly site: SiteDefinition;
  readonly registry: Pick<CmsRegistry, 'hasModule'>;
  /** The installation database accessor; called only when a bind asks for it. */
  database(): unknown;
  readonly contributions: readonly SiteContribution<unknown, unknown>[];
  /** Site-provided ports (for example the clock), registered as given. */
  readonly ports?: readonly CapabilityProvider[];
  /** Requirements the site declares itself. */
  readonly requires?: readonly CapabilityRequirement[];
  /** Defaults to `process.env`; called only when configuration is first read. */
  environment?(): CompositionEnvironment;
  /** The site's operation registry, read when a contributed screen first uses it. */
  operationRegistry?(): ServerOperationRegistry;
}

/** The public name for a configuration failure from the internal reader. */
export type CompositionConfigurationIssue = ConfigurationIssue;

export interface CompositionReadiness {
  readonly ready: boolean;
  readonly capabilities: CapabilityReadiness;
  readonly configuration: readonly CompositionConfigurationIssue[];
}

export interface SiteComposition {
  readonly container: CapabilityContainer;
  readonly requirements: readonly CapabilityRequirement[];
  readonly operations: readonly OperationRegistration[];
  readonly runtimes: readonly ApplicationModuleRuntime[];
  readonly adminScreens: readonly AdminContributedScreen[];
  /** Registers every contribution's MCP tools, in contribution order. */
  registerMcpOperations<TServer>(
    server: TServer,
    credential: ApiCredential,
    siteDefinition: SiteDefinition,
    registry: ServerOperationRegistry
  ): void;
  collect<TEntry>(collection: CapabilityCollection<TEntry>): readonly TEntry[];
  services<TServices>(
    contribution: SiteContribution<unknown, TServices>
  ): TServices;
  configure(): void;
  readiness(): CompositionReadiness;
}

interface SiteProviderRecord {
  readonly kind: 'site';
  readonly name: string;
  readonly capability: CapabilityContract<unknown>;
  readonly value: unknown;
}

interface ContributionProviderRecord {
  readonly kind: 'contribution';
  readonly name: string;
  readonly capability: CapabilityContract<unknown>;
  readonly contributionId: string;
}

type ProviderRecord = SiteProviderRecord | ContributionProviderRecord;

interface ContributionBindingState {
  readonly services: unknown;
  readonly ports: ReadonlyMap<string, unknown>;
  readonly entries: ReadonlyMap<string, readonly unknown[]>;
}

export function composeSite(options: SiteCompositionOptions): SiteComposition {
  const site = options.site;
  const contributions = Object.freeze([...options.contributions]);
  const contributionById = new Map<
    string,
    SiteContribution<unknown, unknown>
  >();
  const providers = new Map<string, ProviderRecord>();
  const bindings = new Map<string, ContributionBindingState>();
  const bindingStack: string[] = [];
  let configurationOutcome: ConfigurationOutcome | undefined;

  for (const contribution of contributions) {
    if (contributionById.has(contribution.id)) {
      throw new Error(`Contribution "${contribution.id}" is listed twice.`);
    }
    contributionById.set(contribution.id, contribution);
  }

  for (const contribution of contributions) {
    if (
      contribution.moduleId !== undefined &&
      !options.registry.hasModule(contribution.moduleId)
    ) {
      throw new Error(
        `Contribution "${contribution.id}" serves module "${contribution.moduleId}", which is not in the site's registry.`
      );
    }
  }

  const addProvider = (record: ProviderRecord): void => {
    const existing = providers.get(record.capability.id);
    if (existing) {
      throw new Error(
        `Capability "${record.capability.id}" is provided by both ${existing.name} and ${record.name}.`
      );
    }
    providers.set(record.capability.id, record);
  };

  for (const port of options.ports ?? []) {
    addProvider({
      kind: 'site',
      name: 'the site',
      capability: port.capability,
      value: port.value
    });
  }
  for (const contribution of contributions) {
    for (const capability of contribution.provides ?? []) {
      addProvider({
        kind: 'contribution',
        name: `"${contribution.id}"`,
        capability,
        contributionId: contribution.id
      });
    }
  }

  for (const contribution of contributions) {
    const collects = new Set(
      (contribution.collects ?? []).map((collection) => collection.id)
    );
    for (const collection of contribution.adds ?? []) {
      if (collects.has(collection.id)) {
        throw new Error(
          `Contribution "${contribution.id}" both adds to and collects collection "${collection.id}".`
        );
      }
    }
  }

  const collectionVersions = new Map<string, CapabilityContractVersion>();
  const recordCollection = (collection: CapabilityCollection): void => {
    const version = collectionVersions.get(collection.id);
    if (version === undefined) {
      collectionVersions.set(collection.id, collection.version);
      return;
    }
    if (version !== collection.version) {
      throw new Error(
        `Collection "${collection.id}" is used with versions ${version} and ${collection.version}.`
      );
    }
  };
  for (const contribution of contributions) {
    for (const collection of contribution.adds ?? []) {
      recordCollection(collection);
    }
    for (const collection of contribution.collects ?? []) {
      recordCollection(collection);
    }
  }

  const checkRequirement = (
    requirer: string,
    requirement: CapabilityRequirement
  ): void => {
    const capability = requirement.capability;
    const provider = providers.get(capability.id);
    if (!provider) {
      if (!requirement.required) return;
      throw new Error(
        `${requirer} requires capability "${capability.id}" version ${capability.version} (${capability.description}), which no listed contribution provides.`
      );
    }
    if (provider.capability.version !== capability.version) {
      throw new Error(
        `${requirer} requires capability "${capability.id}" version ${capability.version}, but ${provider.name} provides version ${provider.capability.version}.`
      );
    }
  };

  const requirements: CapabilityRequirement[] = [];
  for (const contribution of contributions) {
    for (const requirement of contribution.requires ?? []) {
      checkRequirement(`Contribution "${contribution.id}"`, requirement);
      requirements.push(requirement);
    }
  }
  for (const requirement of options.requires ?? []) {
    checkRequirement('The site', requirement);
    requirements.push(requirement);
  }

  function forwardCapability(
    contributionId: string,
    capabilityId: string
  ): object {
    return createForwarder(`capability "${capabilityId}"`, () => {
      const binding = bindingOf(contributionId);
      // The port value is an object by contract; a primitive fails as a method.
      return binding.ports.get(capabilityId) as object;
    });
  }

  const container = createCapabilityContainer();
  for (const port of options.ports ?? []) {
    container.register(port.capability, port);
  }
  for (const contribution of contributions) {
    for (const capability of contribution.provides ?? []) {
      container.register(
        capability,
        provide(capability, forwardCapability(contribution.id, capability.id))
      );
    }
  }

  function configurationOutcomeValue(): ConfigurationOutcome {
    configurationOutcome ??= readSiteConfiguration(
      contributions,
      site,
      () => options.environment?.() ?? process.env,
      (capability) => {
        const provider = providers.get(capability.id);
        return (
          provider !== undefined &&
          provider.capability.version === capability.version
        );
      }
    );
    return configurationOutcome;
  }

  function configure(): void {
    const outcome = configurationOutcomeValue();
    // The outcome stays cached, but each caller gets its own Error: rethrowing
    // the cached instance would give every later caller the first caller's
    // stack. The cached failure is kept as the cause.
    if (outcome.error) {
      throw new Error(outcome.error.message, { cause: outcome.error });
    }
  }

  function storedConfiguration(id: string): unknown {
    return configurationOutcomeValue().values.get(id);
  }

  function assertListed<TServices>(
    contribution: SiteContribution<unknown, TServices>
  ): SiteContribution<unknown, TServices> {
    const listed = contributionById.get(contribution.id);
    if (listed !== contribution) {
      throw new Error(
        `Contribution "${contribution.id}" is not listed in this site's composition.`
      );
    }
    return contribution;
  }

  function bindingOf(id: string): ContributionBindingState {
    const existing = bindings.get(id);
    if (existing) return existing;
    const contribution = contributionById.get(id);
    if (!contribution) {
      throw new Error(
        `Contribution "${id}" is not listed in this site's composition.`
      );
    }
    return bindContribution(contribution);
  }

  function declaredRequirement(
    contribution: SiteContribution<unknown, unknown>,
    capability: CapabilityContract<unknown>
  ): CapabilityRequirement {
    const requirement = (contribution.requires ?? []).find(
      (candidate) =>
        candidate.capability.id === capability.id &&
        candidate.capability.version === capability.version
    );
    if (!requirement) {
      throw new Error(
        `Contribution "${contribution.id}" uses capability "${capability.id}" without declaring it in requires.`
      );
    }
    return requirement;
  }

  function usePort<TContract>(
    contribution: SiteContribution<unknown, unknown>,
    capability: CapabilityContract<TContract>,
    optional: boolean
  ): TContract | undefined {
    const requirement = declaredRequirement(contribution, capability);
    const provider = providers.get(capability.id);
    if (!provider) {
      if (optional) return undefined;
      if (!requirement.required) {
        throw new Error(
          `Contribution "${contribution.id}" uses optional capability "${capability.id}", which no listed contribution provides; use optionalPort.`
        );
      }
      // Import-time validation rejects a missing required provider.
      throw new Error(
        `Contribution "${contribution.id}" uses capability "${capability.id}", which no listed contribution provides.`
      );
    }
    if (provider.kind === 'site') {
      // The token is the only type witness at runtime.
      return provider.value as TContract;
    }
    // A forwarder is a proxy over the contract; TypeScript cannot relate the
    // object to an unconstrained TContract.
    return forwardCapability(
      provider.contributionId,
      capability.id
    ) as unknown as TContract;
  }

  function collectEntries<TEntry>(
    contribution: SiteContribution<unknown, unknown> | undefined,
    collection: CapabilityCollection<TEntry>
  ): readonly TEntry[] {
    if (contribution) {
      const declared = (contribution.collects ?? []).some(
        (candidate) =>
          candidate.id === collection.id &&
          candidate.version === collection.version
      );
      if (!declared) {
        throw new Error(
          `Contribution "${contribution.id}" collects collection "${collection.id}" without declaring it in collects.`
        );
      }
    }
    const collected: TEntry[] = [];
    for (const candidate of contributions) {
      const adds = (candidate.adds ?? []).some(
        (added) => added.id === collection.id
      );
      if (!adds) continue;
      const binding = bindingOf(candidate.id);
      // Entries carry the collection's entry type through its phantom member.
      const entries = (binding.entries.get(collection.id) ??
        []) as readonly TEntry[];
      collected.push(...entries);
    }
    return Object.freeze(collected);
  }

  function createBindContext(
    contribution: SiteContribution<unknown, unknown>,
    configuration: unknown
  ): ContributionBindContext<unknown> {
    return {
      configuration,
      site,
      database<TDatabase = unknown>(): TDatabase {
        // The installation owns the database type; the composition relays it.
        return options.database() as TDatabase;
      },
      port<TContract>(capability: CapabilityContract<TContract>): TContract {
        // usePort only returns undefined for optionalPort.
        return usePort(contribution, capability, false) as TContract;
      },
      optionalPort<TContract>(
        capability: CapabilityContract<TContract>
      ): TContract | undefined {
        return usePort(contribution, capability, true);
      },
      collect<TEntry>(
        collection: CapabilityCollection<TEntry>
      ): readonly TEntry[] {
        return collectEntries(contribution, collection);
      },
      servicesOf<TServices>(
        target: SiteContribution<unknown, TServices>
      ): TServices {
        // The bind registered these services; the token carries their type.
        return bindingOf(assertListed(target).id).services as TServices;
      }
    };
  }

  function bindContribution(
    contribution: SiteContribution<unknown, unknown>
  ): ContributionBindingState {
    configure();
    const existing = bindings.get(contribution.id);
    if (existing) return existing;
    const cycleStart = bindingStack.indexOf(contribution.id);
    if (cycleStart !== -1) {
      const cycle = [...bindingStack.slice(cycleStart), contribution.id]
        .map((id) => '"' + id + '"')
        .join(' -> ');
      throw new Error(
        `Contribution "${contribution.id}" was used while it was binding: ${cycle}. A bind must not call through a port or service of a contribution that is still binding.`
      );
    }
    const context = createBindContext(
      contribution,
      storedConfiguration(contribution.id)
    );
    bindingStack.push(contribution.id);
    let candidate: ContributionBinding<unknown>;
    try {
      candidate = contribution.bind(context);
    } catch (error) {
      bindingStack.pop();
      throw error;
    }
    bindingStack.pop();
    const state = validateBinding(contribution, candidate);
    bindings.set(contribution.id, state);
    return state;
  }

  function validateBinding(
    contribution: SiteContribution<unknown, unknown>,
    candidate: ContributionBinding<unknown>
  ): ContributionBindingState {
    const declaredCapabilities = contribution.provides ?? [];
    const ports = candidate.ports ?? [];
    const portValues = new Map<string, unknown>();

    for (const declared of declaredCapabilities) {
      const matches = ports.filter(
        (port) => port.capability.id === declared.id
      );
      if (matches.length === 0) {
        throw new Error(
          `Contribution "${contribution.id}" declares capability "${declared.id}" but its bind did not provide it.`
        );
      }
      if (matches.length > 1) {
        throw new Error(
          `Contribution "${contribution.id}" provided capability "${declared.id}" more than once.`
        );
      }
      const match = matches[0];
      if (match.capability.version !== declared.version) {
        throw new Error(
          `Contribution "${contribution.id}" declares capability "${declared.id}" but its bind did not provide it.`
        );
      }
      portValues.set(declared.id, match.value);
    }
    for (const port of ports) {
      if (
        !declaredCapabilities.some(
          (declared) => declared.id === port.capability.id
        )
      ) {
        throw new Error(
          `Contribution "${contribution.id}" provided capability "${port.capability.id}", which it does not declare.`
        );
      }
    }

    const declaredCollections = contribution.adds ?? [];
    const collectedEntries = new Map<string, unknown[]>();
    for (const item of candidate.entries ?? []) {
      const declared = declaredCollections.some(
        (collection) =>
          collection.id === item.collection.id &&
          collection.version === item.collection.version
      );
      if (!declared) {
        throw new Error(
          `Contribution "${contribution.id}" added an entry to collection "${item.collection.id}", which it does not declare.`
        );
      }
      const values = collectedEntries.get(item.collection.id) ?? [];
      values.push(item.value);
      collectedEntries.set(item.collection.id, values);
    }
    const entryValues = new Map<string, readonly unknown[]>();
    for (const [id, values] of collectedEntries) {
      entryValues.set(id, Object.freeze(values));
    }

    return Object.freeze({
      services: candidate.services,
      ports: portValues,
      entries: entryValues
    });
  }

  const operationRegistry = createForwarder<ServerOperationRegistry>(
    'the site operation registry',
    () => {
      if (!options.operationRegistry) {
        throw new Error('The site composition has no operation registry.');
      }
      return options.operationRegistry();
    }
  );

  function createLazyContext(
    contribution: SiteContribution<unknown, unknown>
  ): ContributionLazyContext<unknown> {
    const services = createServicesView(contribution.id, () => {
      // The view forwards calls; a non-object services value fails in the
      // forwarder when a member is called.
      return bindingOf(contribution.id).services as object;
    });
    return {
      site,
      services,
      resolve(): unknown {
        return bindingOf(contribution.id).services;
      },
      database<TDatabase = unknown>(): TDatabase {
        // The installation owns the database type; the composition relays it.
        return options.database() as TDatabase;
      },
      port<TContract>(capability: CapabilityContract<TContract>): TContract {
        // usePort only returns undefined for optionalPort.
        return usePort(contribution, capability, false) as TContract;
      },
      operationRegistry
    };
  }

  const operations: OperationRegistration[] = [];
  const runtimes: ApplicationModuleRuntime[] = [];
  const adminScreens: AdminContributedScreen[] = [];
  const mcpRegistrars: ContributionMcpRegistrar[] = [];
  for (const contribution of contributions) {
    const lazy = createLazyContext(contribution);
    if (contribution.operations) {
      operations.push(...contribution.operations(lazy));
    }
    if (contribution.runtimes) {
      runtimes.push(...contribution.runtimes(lazy));
    }
    if (contribution.adminScreens) {
      adminScreens.push(...contribution.adminScreens(lazy));
    }
    if (contribution.mcpOperations) {
      mcpRegistrars.push(contribution.mcpOperations(lazy));
    }
  }

  const readiness = (): CompositionReadiness => {
    const outcome = configurationOutcomeValue();
    const capabilities = container.evaluate(requirements);
    return Object.freeze({
      ready: capabilities.ready && outcome.issues.length === 0,
      capabilities,
      configuration: outcome.issues
    });
  };

  const composition: SiteComposition = {
    container,
    requirements: Object.freeze(requirements),
    operations: Object.freeze(operations),
    runtimes: Object.freeze(runtimes),
    adminScreens: Object.freeze(adminScreens),
    registerMcpOperations(server, credential, siteDefinition, registry) {
      for (const register of mcpRegistrars)
        register(server as never, credential, siteDefinition, registry);
    },
    collect<TEntry>(
      collection: CapabilityCollection<TEntry>
    ): readonly TEntry[] {
      return collectEntries(undefined, collection);
    },
    services<TServices>(
      contribution: SiteContribution<unknown, TServices>
    ): TServices {
      // The bind registered these services; the token carries their type.
      return bindingOf(assertListed(contribution).id).services as TServices;
    },
    configure,
    readiness
  };
  return Object.freeze(composition);
}
