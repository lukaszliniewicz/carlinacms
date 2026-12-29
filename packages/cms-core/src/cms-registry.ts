import { markupDeclarationProblem } from './block-markup';
import type { MediaDerivativeRecipe } from './media-derivatives';
import {
  defineCollection,
  validateCollections,
  type CollectionDefinition
} from './collections';
import {
  DATA_BLOCK_EDITOR_ADAPTER,
  defineDataBlock,
  isDataBlock
} from './data-blocks';
import {
  editableSurfaceApplies,
  normalizeEditableFieldDefinition,
  validateEditableSurfaceDefinition,
  type EditableCollectionItemFieldDefinition,
  type EditableFieldDefinition,
  type EditableSurfaceDefinition
} from './editable-surfaces';
import {
  defaultPageEditorProfile,
  resolvePageEditorProfile,
  validatePageEditorProfileDefinition,
  type PageEditorProfileDefinition,
  type ResolvedPageEditorProfile
} from './page-editor-profile';

export const CMS_ENGINE_VERSION = '0.18.0';

export type OperationKind = 'query' | 'command';
/**
 * Staff roles, ordered editor < publisher < admin. A publisher may do
 * everything an editor may, plus publish, unpublish and schedule content;
 * structure, theme, brand, users and site configuration stay admin-only.
 */
export type OperationRole = 'editor' | 'publisher' | 'admin';
export type OperationAudience = 'staff' | 'api' | 'public-protocol' | 'guest';
export type OperationSideEffect =
  'none' | 'draft' | 'immediate-live' | 'publish' | 'destructive';
export type OperationIdempotency = 'none' | 'required';
export type OperationHttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
/**
 * The highest sensitivity of data an operation is permitted to expose or
 * mutate. This describes the authenticated operation contract, not a public
 * page projection.
 */
export type OperationDataClassification =
  'public' | 'internal' | 'personal' | 'restricted';
/**
 * Governance metadata for automation. `human-confirmed` alone is guidance and
 * discovery metadata; a high-impact command adds `policy.attestation`, which
 * MCP enforces as an operator statement the server still cannot verify.
 */
export type OperationAutomation =
  'automatic' | 'human-confirmed' | 'human-only';
export type PublicProtocolTransport = 'browser-form' | 'signed-webhook';
export type PublicProtocolOrigin =
  'same-origin-required' | 'signature-verified';
export type PublicProtocolCsrf = 'required' | 'not-applicable';
export type PublicProtocolErrorDisclosure = 'generic' | 'field-validation-only';
export type PublicProtocolExternalEffects = 'none' | 'durable-required';

/** Reserved names used by the universal browser-form transport. */
export interface PublicProtocolBrowserFormDefinition {
  readonly csrfField: string;
  readonly idempotencyKeyField: string;
  /**
   * Optional empty bot trap owned by the transport. It is stripped before
   * domain parsing and excluded from the durable payload fingerprint.
   */
  readonly honeypotField?: string;
  /**
   * Optional provider-neutral proof token owned by the transport. The server
   * guard decides whether the installation's verifier accepts it.
   */
  readonly abuseProofField?: string;
}

/**
 * A deliberate contract for an unauthenticated, mounted integration. A
 * declaration does not mount a route; the server adapter must still supply
 * the public-protocol guard ports and bind this exact policy ID.
 */
export interface PublicProtocolPolicyDefinition {
  readonly id: string;
  readonly transport: PublicProtocolTransport;
  readonly origin: PublicProtocolOrigin;
  readonly csrf: PublicProtocolCsrf;
  readonly abuseProtection: 'required';
  readonly errorDisclosure: PublicProtocolErrorDisclosure;
  readonly externalEffects: PublicProtocolExternalEffects;
  /** Required for browser-form and forbidden for signed-webhook policies. */
  readonly browserForm?: PublicProtocolBrowserFormDefinition;
}
export type ModuleContributionKind =
  | 'configuration'
  | 'public-route'
  | 'admin-navigation'
  | 'admin-screen'
  | 'managed-block'
  | 'media-usage'
  | 'locale-readiness'
  | 'seo'
  | 'feed'
  | 'sitemap'
  | 'health-check'
  | 'job';

export interface OperationPolicyDefinition {
  /** Principals allowed to invoke this operation. Audience boundaries fail closed. */
  readonly audiences: readonly OperationAudience[];
  /** Required editor role when the operation is available to staff or API principals. */
  readonly role?: OperationRole;
  readonly scopes: readonly string[];
  /** Required grants when the operation is available to a guest principal. */
  readonly guestEntitlements?: readonly string[];
  readonly sideEffect: OperationSideEffect;
  readonly idempotency: OperationIdempotency;
  readonly optimisticLock: boolean;
  readonly dataClassification: OperationDataClassification;
  readonly automation: OperationAutomation;
  /** Why human review is required. Required for human-only and high-impact human-confirmed operations. */
  readonly automationReason?: string;
  /**
   * `operator`: an agent may run this human-confirmed command only with
   * `operatorAttested: true`, stating that the person it acts for explicitly
   * authorised this exact action. The server cannot verify the statement;
   * the scopes above remain the control. Declare it on high-impact commands:
   * refunds, merges, anonymization, permanent deletions and publishing legal
   * documents.
   */
  readonly attestation?: 'operator';
  /** Required exactly when this operation permits the public-protocol audience. */
  readonly publicProtocol?: PublicProtocolPolicyDefinition;
  readonly audit?: {
    readonly action: string;
    readonly entityType: string;
  };
}

export interface OperationAdapterDefinition {
  readonly rest?: {
    readonly method: OperationHttpMethod;
    readonly path: string;
    readonly operationId: string;
    /** Allows a read-only query to accept a POST body. */
    readonly safe?: boolean;
  };
  readonly mcp?: {
    readonly name: string;
    readonly title: string;
  };
  readonly ui?: {
    readonly actions: readonly string[];
  };
  /**
   * Why the operation declares no REST or MCP adapter, one reason per
   * transport it leaves out. Public-protocol and human-only operations need
   * none: their policy already rules both transports out and says why.
   */
  readonly omitted?: {
    readonly rest?: string;
    readonly mcp?: string;
  };
}

export type OperationTransport = 'rest' | 'mcp';

/** A transport an operation neither declares nor explains. */
export interface OperationTransportGap {
  readonly operationId: string;
  readonly moduleId: string;
  readonly transport: OperationTransport;
}

export interface OperationDefinition {
  readonly id: string;
  readonly moduleId: string;
  readonly kind: OperationKind;
  readonly description: string;
  readonly policy: OperationPolicyDefinition;
  readonly adapters?: OperationAdapterDefinition;
}

export interface ContentTypeDefinition {
  readonly id: string;
  readonly moduleId: string;
  readonly label: string;
  readonly localized: boolean;
  readonly routeContributionId?: string;
  readonly seoContributionId?: string;
  readonly translationReadiness?: 'required' | 'optional';
}

export type BlockPaletteCategory = 'Text' | 'Feature' | 'Media' | 'Managed';

export interface BlockPaletteDefinition {
  /** Editor-only identifier; it is not persisted in page HTML. */
  readonly kind: string;
  readonly category: BlockPaletteCategory;
}

export interface BlockMediaRoleDefinition {
  readonly path: string;
  readonly role: 'content' | 'decorative' | 'background';
  readonly acceptedKinds: readonly ('image' | 'video' | 'audio' | 'document')[];
  readonly altPath?: string;
  readonly focalPoint?: boolean;
}

export interface BlockStructuralCapabilities {
  readonly insert: boolean;
  readonly remove: boolean;
  readonly reorder: boolean;
  readonly duplicate: boolean;
  readonly children: 'none' | 'fixed' | 'collection';
  readonly maxChildren?: number;
}

export interface BlockAdapterDefinition {
  /** Stable adapter identifier implemented by the rendering layer. */
  readonly renderer: string;
  /** Stable adapter identifier implemented by the editing layer. */
  readonly editor: string;
}

export interface BlockAuthoringDefinition {
  readonly configurable: boolean;
  readonly fields: Readonly<Record<string, string>>;
  readonly constraints: readonly string[];
  readonly workflow?: readonly string[];
}

/** What a block's stored HTML may use on one element. */
export interface BlockMarkupTagDefinition {
  /** Attributes the block's markup allows on this tag. */
  readonly attributes?: readonly string[];
  /** Exact class names the block's markup allows on this tag. */
  readonly classes?: readonly string[];
  /** Patterns for class names the block's markup allows on this tag. */
  readonly classPatterns?: readonly RegExp[];
}

/**
 * How a block's stored HTML is recognised and which tags, attributes and
 * classes its markup uses. The server sanitiser derives its configuration
 * from the declarations of every registered block, so markup a site declares
 * here survives a save. Layout, text, links and local media can be declared;
 * see `markupDeclarationProblem` in `./block-markup`.
 */
export interface BlockMarkupDefinition {
  /** The top-level element that identifies the block. */
  readonly tag: string;
  /** Classes the top-level element must carry. */
  readonly classes?: readonly string[];
  /** Classes that show the element belongs to another block kind. */
  readonly excludedClasses?: readonly string[];
  /**
   * Tags the block's markup may contain, including its top-level element,
   * with the attributes and classes the block allows on each.
   */
  readonly tags: Readonly<Record<string, BlockMarkupTagDefinition>>;
}

export interface BlockDefinition {
  readonly id: string;
  readonly moduleId: string;
  /** Stable registry kind; custom blocks also persist it as data-content-block. */
  readonly kind: string;
  readonly schemaVersion: number;
  readonly label: string;
  readonly labels?: Readonly<Record<string, string>>;
  readonly description: string;
  readonly managed: boolean;
  readonly palette: BlockPaletteDefinition;
  readonly localizedFields: readonly string[];
  readonly mediaRoles: readonly BlockMediaRoleDefinition[];
  readonly structuralCapabilities: BlockStructuralCapabilities;
  readonly adapters: BlockAdapterDefinition;
  readonly authoring: BlockAuthoringDefinition;
  readonly adminPath?: string;
  readonly translationGuidance?: string;
  readonly agentGuidance: string;
  /** Markup recognition and allowed markup of a block stored as HTML. */
  readonly markup?: BlockMarkupDefinition;
  /**
   * The field schema of a data block, in the editable-surface field kinds.
   * A block with fields stores its values as JSON on one empty element,
   * is edited through a generated form, and is rendered by the site
   * component its renderer adapter names. Declare one with
   * `defineDataBlock` from `@carlinacms/core/data-blocks`.
   */
  readonly fields?: readonly EditableFieldDefinition[];
}

export interface ModuleContributionDefinition {
  readonly id: string;
  readonly moduleId: string;
  readonly kind: ModuleContributionKind;
  readonly description: string;
  readonly path?: string;
  readonly label?: string;
  /** The label in other interface languages, by code, for example `pl`. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly icon?: string;
  readonly role?: OperationRole;
  readonly methods?: readonly OperationHttpMethod[];
  readonly settingKeys?: readonly string[];
  readonly formats?: readonly string[];
  readonly command?: string;
}

export interface CmsModuleDependency {
  readonly id: string;
  readonly version: string;
}

export interface MessageNamespaceDefinition {
  readonly id: string;
  readonly moduleId: string;
  readonly keys: readonly string[];
  readonly defaultMessages?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
}

export interface CmsModule {
  readonly id: string;
  readonly label: string;
  readonly version: string;
  readonly engineVersion: string;
  readonly dependencies?: readonly CmsModuleDependency[];
  readonly operations?: readonly OperationDefinition[];
  readonly contentTypes?: readonly ContentTypeDefinition[];
  readonly pageEditorProfiles?: readonly PageEditorProfileDefinition[];
  readonly editableSurfaces?: readonly EditableSurfaceDefinition[];
  readonly blocks?: readonly BlockDefinition[];
  readonly messageNamespaces?: readonly MessageNamespaceDefinition[];
  readonly mediaDerivatives?: readonly MediaDerivativeRecipe[];
  readonly contributions?: readonly ModuleContributionDefinition[];
  /** Record types editors fill in; see `defineCollection`. */
  readonly collections?: readonly CollectionDefinition[];
}

export interface CmsRegistry {
  readonly engineVersion: string;
  readonly modules: readonly CmsModule[];
  readonly operations: readonly OperationDefinition[];
  readonly contentTypes: readonly ContentTypeDefinition[];
  readonly pageEditorProfiles: readonly ResolvedPageEditorProfile[];
  readonly editableSurfaces: readonly EditableSurfaceDefinition[];
  readonly blocks: readonly BlockDefinition[];
  readonly messageNamespaces: readonly MessageNamespaceDefinition[];
  readonly mediaDerivatives: readonly MediaDerivativeRecipe[];
  readonly contributions: readonly ModuleContributionDefinition[];
  readonly collections: readonly CollectionDefinition[];
  hasModule(id: string): boolean;
  getModule(id: string): CmsModule | undefined;
  getOperation(id: string): OperationDefinition | undefined;
  getContentType(id: string): ContentTypeDefinition | undefined;
  getPageEditorProfile(
    contentTypeId: string,
    pageKind?: string
  ): ResolvedPageEditorProfile;
  getEditableSurface(id: string): EditableSurfaceDefinition | undefined;
  getEditableSurfacesFor(
    contentTypeId: string,
    pageKind?: string
  ): readonly EditableSurfaceDefinition[];
  getBlock(id: string): BlockDefinition | undefined;
  getBlockByKind(kind: string): BlockDefinition | undefined;
  getMessageNamespace(id: string): MessageNamespaceDefinition | undefined;
  getMediaDerivative(id: string): MediaDerivativeRecipe | undefined;
  getContribution(id: string): ModuleContributionDefinition | undefined;
  getContributions(
    kind: ModuleContributionKind
  ): readonly ModuleContributionDefinition[];
  getCollection(id: string): CollectionDefinition | undefined;
  /** The collection whose detail route uses this path segment. */
  getCollectionBySegment(segment: string): CollectionDefinition | undefined;
}

export interface CmsRegistryDefinition {
  readonly engineVersion: string;
  readonly modules: readonly CmsModule[];
}

const identifierPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const dataBlockKindPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const messageKeyPattern = /^[a-z][A-Za-z0-9]*(?:[.-][A-Za-z0-9]+)*$/;
const semanticVersionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const publicProtocolFieldNamePattern = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

type SemanticVersion = readonly [major: number, minor: number, patch: number];

function parseSemanticVersion(value: string, label: string): SemanticVersion {
  const match = value.match(semanticVersionPattern);
  if (!match)
    throw new Error(`${label} must use a semantic version such as 1.2.3.`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left: SemanticVersion, right: SemanticVersion) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function satisfiesVersion(actualValue: string, constraint: string) {
  if (constraint === '*') return true;
  const actual = parseSemanticVersion(actualValue, `Version "${actualValue}"`);
  if (!constraint.startsWith('^')) {
    const expected = parseSemanticVersion(
      constraint,
      `Version constraint "${constraint}"`
    );
    return compareVersions(actual, expected) === 0;
  }

  const minimum = parseSemanticVersion(
    constraint.slice(1),
    `Version constraint "${constraint}"`
  );
  if (compareVersions(actual, minimum) < 0) return false;
  if (minimum[0] > 0) return actual[0] === minimum[0];
  if (minimum[1] > 0) return actual[0] === 0 && actual[1] === minimum[1];
  return actual[0] === 0 && actual[1] === 0 && actual[2] === minimum[2];
}

function assertIdentifier(value: string, label: string) {
  if (!identifierPattern.test(value)) {
    throw new Error(
      `${label} "${value}" must use lowercase dot- or hyphen-separated identifiers.`
    );
  }
}

/** Freezes a copy of an object; anything else reaches validation unchanged. */
function freezeOmitted(
  omitted: NonNullable<OperationAdapterDefinition['omitted']>
): NonNullable<OperationAdapterDefinition['omitted']> {
  const value: unknown = omitted;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return omitted;
  }
  // Read each reason explicitly: a spread drops getters on the prototype,
  // and validation must see the same values the gap finder reads.
  const { rest, mcp } = omitted;
  return Object.freeze({
    ...(rest === undefined ? {} : { rest }),
    ...(mcp === undefined ? {} : { mcp })
  });
}

/** A reason that explains an omitted transport: a non-blank string. */
function isOmissionReason(reason: unknown): reason is string {
  return typeof reason === 'string' && reason.trim() !== '';
}

function freezeCollectionItemField(
  field: EditableCollectionItemFieldDefinition
): EditableCollectionItemFieldDefinition {
  const normalized = normalizeEditableFieldDefinition(field);
  return Object.freeze({
    ...normalized,
    capabilities: Object.freeze({ ...normalized.capabilities }),
    permissions: Object.freeze({ ...normalized.permissions }),
    ...(normalized.kind === 'enum'
      ? {
          options: Object.freeze(
            normalized.options.map((option) => Object.freeze({ ...option }))
          )
        }
      : {}),
    ...(normalized.kind === 'rich-text' && normalized.allowedBlocks
      ? { allowedBlocks: Object.freeze([...normalized.allowedBlocks]) }
      : {}),
    ...(normalized.kind === 'link' && normalized.allowedSchemes
      ? { allowedSchemes: Object.freeze([...normalized.allowedSchemes]) }
      : {}),
    ...(normalized.kind === 'media' && normalized.acceptedKinds
      ? { acceptedKinds: Object.freeze([...normalized.acceptedKinds]) }
      : {}),
    ...(normalized.kind === 'reference'
      ? {
          targets: Object.freeze(
            normalized.targets.map((target) => Object.freeze({ ...target }))
          )
        }
      : {})
  });
}

function freezeEditableField(
  field: EditableFieldDefinition
): EditableFieldDefinition {
  if (field.kind !== 'collection') {
    return freezeCollectionItemField(field);
  }
  const normalized = normalizeEditableFieldDefinition(field);
  if (normalized.kind !== 'collection') return normalized;
  return Object.freeze({
    ...normalized,
    capabilities: Object.freeze({ ...normalized.capabilities }),
    permissions: Object.freeze({ ...normalized.permissions }),
    fields: Object.freeze(
      normalized.fields.map((itemField) => freezeCollectionItemField(itemField))
    )
  });
}

function freezeModule(module: CmsModule): CmsModule {
  const dependencies = Object.freeze(
    (module.dependencies ?? []).map((dependency) =>
      Object.freeze({ ...dependency })
    )
  );
  const operations = Object.freeze(
    (module.operations ?? []).map((operation) =>
      Object.freeze({
        ...operation,
        ...(operation.policy
          ? {
              policy: Object.freeze({
                ...operation.policy,
                audiences: Object.freeze([
                  ...(operation.policy.audiences ?? [])
                ]),
                scopes: Object.freeze([...operation.policy.scopes]),
                ...(operation.policy.guestEntitlements
                  ? {
                      guestEntitlements: Object.freeze([
                        ...operation.policy.guestEntitlements
                      ])
                    }
                  : {}),
                ...(operation.policy.audit
                  ? { audit: Object.freeze({ ...operation.policy.audit }) }
                  : {}),
                ...(operation.policy.publicProtocol
                  ? {
                      publicProtocol: Object.freeze({
                        ...operation.policy.publicProtocol,
                        ...(operation.policy.publicProtocol.browserForm
                          ? {
                              browserForm: Object.freeze({
                                ...operation.policy.publicProtocol.browserForm
                              })
                            }
                          : {})
                      })
                    }
                  : {})
              })
            }
          : {}),
        ...(operation.adapters
          ? {
              adapters: Object.freeze({
                ...operation.adapters,
                ...(operation.adapters.rest
                  ? { rest: Object.freeze({ ...operation.adapters.rest }) }
                  : {}),
                ...(operation.adapters.mcp
                  ? { mcp: Object.freeze({ ...operation.adapters.mcp }) }
                  : {}),
                ...(operation.adapters.ui
                  ? {
                      ui: Object.freeze({
                        ...operation.adapters.ui,
                        actions: Object.freeze([
                          ...operation.adapters.ui.actions
                        ])
                      })
                    }
                  : {}),
                ...(operation.adapters.omitted !== undefined
                  ? { omitted: freezeOmitted(operation.adapters.omitted) }
                  : {})
              })
            }
          : {})
      })
    )
  );
  const contentTypes = Object.freeze(
    (module.contentTypes ?? []).map((contentType) =>
      Object.freeze({ ...contentType })
    )
  );
  const pageEditorProfiles = Object.freeze(
    (module.pageEditorProfiles ?? []).map((profile) =>
      Object.freeze({
        ...profile,
        appliesTo: Object.freeze({
          ...profile.appliesTo,
          pageKinds: Object.freeze([...profile.appliesTo.pageKinds])
        }),
        ...(profile.allowedBlocks
          ? { allowedBlocks: Object.freeze([...profile.allowedBlocks]) }
          : {}),
        ...(profile.fields
          ? {
              fields: Object.freeze(
                Object.fromEntries(
                  Object.entries(profile.fields).map(
                    ([field, availability]) => [
                      field,
                      typeof availability === 'boolean'
                        ? availability
                        : Object.freeze({ ...availability })
                    ]
                  )
                )
              )
            }
          : {})
      })
    )
  );
  const editableSurfaces = Object.freeze(
    (module.editableSurfaces ?? []).map((surface) =>
      Object.freeze({
        ...surface,
        appliesTo: Object.freeze({
          ...surface.appliesTo,
          ...(surface.appliesTo.pageKinds
            ? {
                pageKinds: Object.freeze([...surface.appliesTo.pageKinds])
              }
            : {})
        }),
        fields: Object.freeze(
          surface.fields.map((field) => freezeEditableField(field))
        )
      })
    )
  );
  const blocks = Object.freeze(
    (module.blocks ?? []).map((block) =>
      Object.freeze({
        ...block,
        ...(block.labels ? { labels: Object.freeze({ ...block.labels }) } : {}),
        palette: Object.freeze({ ...block.palette }),
        localizedFields: Object.freeze([...block.localizedFields]),
        mediaRoles: Object.freeze(
          block.mediaRoles.map((role) =>
            Object.freeze({
              ...role,
              acceptedKinds: Object.freeze([...role.acceptedKinds])
            })
          )
        ),
        structuralCapabilities: Object.freeze({
          ...block.structuralCapabilities
        }),
        ...(block.fields
          ? {
              fields: Object.freeze(
                block.fields.map((field) => freezeEditableField(field))
              )
            }
          : {}),
        adapters: Object.freeze({ ...block.adapters }),
        authoring: Object.freeze({
          ...block.authoring,
          fields: Object.freeze({
            ...block.authoring.fields
          }),
          constraints: Object.freeze([...block.authoring.constraints]),
          ...(block.authoring.workflow
            ? {
                workflow: Object.freeze([...block.authoring.workflow])
              }
            : {})
        })
      })
    )
  );
  const messageNamespaces = Object.freeze(
    (module.messageNamespaces ?? []).map((namespace) =>
      Object.freeze({
        ...namespace,
        keys: Object.freeze([...namespace.keys]),
        ...(namespace.defaultMessages
          ? {
              defaultMessages: Object.freeze(
                Object.fromEntries(
                  Object.entries(namespace.defaultMessages).map(
                    ([locale, messages]) => [
                      locale,
                      Object.freeze({ ...messages })
                    ]
                  )
                )
              )
            }
          : {})
      })
    )
  );
  const mediaDerivatives = Object.freeze(
    (module.mediaDerivatives ?? []).map((recipe) =>
      Object.freeze({
        ...recipe,
        widths: Object.freeze([...recipe.widths]),
        formats: Object.freeze(
          recipe.formats.map((format) => Object.freeze({ ...format }))
        )
      })
    )
  );
  const contributions = Object.freeze(
    (module.contributions ?? []).map((contribution) =>
      Object.freeze({
        ...contribution,
        ...(contribution.methods
          ? { methods: Object.freeze([...contribution.methods]) }
          : {}),
        ...(contribution.settingKeys
          ? { settingKeys: Object.freeze([...contribution.settingKeys]) }
          : {}),
        ...(contribution.formats
          ? { formats: Object.freeze([...contribution.formats]) }
          : {})
      })
    )
  );
  return Object.freeze({
    ...module,
    dependencies,
    operations,
    contentTypes,
    pageEditorProfiles,
    editableSurfaces,
    blocks,
    messageNamespaces,
    mediaDerivatives,
    contributions,
    // Every declaration gets the defineCollection defaults, whether or not
    // it was made with it; defining a defined collection changes nothing.
    collections: Object.freeze(
      (module.collections ?? []).map((collection) =>
        defineCollection(collection)
      )
    )
  });
}

function transportsRuledOutByPolicy(operation: OperationDefinition): boolean {
  return (
    operation.policy.automation === 'human-only' ||
    operation.policy.audiences.includes('public-protocol')
  );
}

/**
 * Lists each REST or MCP transport that an operation neither declares nor
 * explains in `adapters.omitted`. Public-protocol and human-only operations
 * have no gaps: their policy rules both transports out.
 */
export function findOperationTransportGaps(
  operations: readonly OperationDefinition[]
): OperationTransportGap[] {
  return operations.flatMap((operation) =>
    transportsRuledOutByPolicy(operation)
      ? []
      : (['rest', 'mcp'] as const)
          .filter(
            (transport) =>
              !operation.adapters?.[transport] &&
              !isOmissionReason(operation.adapters?.omitted?.[transport])
          )
          .map((transport) => ({
            operationId: operation.id,
            moduleId: operation.moduleId,
            transport
          }))
  );
}

export function validateCmsRegistry(
  definition: CmsRegistryDefinition | CmsRegistry
): void {
  parseSemanticVersion(definition.engineVersion, 'CMS engine version');
  const modulesById = new Map<string, CmsModule>();
  const operations = new Set<string>();
  const publicProtocolIds = new Set<string>();
  const restOperationIds = new Set<string>();
  const mcpOperationNames = new Set<string>();
  const contentTypes = new Set<string>();
  const pageEditorProfiles = new Set<string>();
  const pageEditorTargets = new Set<string>();
  const editableSurfaces = new Set<string>();
  const blocks = new Set<string>();
  const blockKinds = new Set<string>();
  const dataBlockKinds = new Set<string>();
  const blockPaletteKinds = new Set<string>();
  const messageNamespaces = new Set<string>();
  const messageKeys = new Set<string>();
  const mediaDerivatives = new Set<string>();
  const contributions = new Set<string>();

  for (const module of definition.modules) {
    assertIdentifier(module.id, 'Module ID');
    parseSemanticVersion(module.version, `Module "${module.id}" version`);
    if (!satisfiesVersion(definition.engineVersion, module.engineVersion)) {
      throw new Error(
        `Module "${module.id}" requires CMS engine ${module.engineVersion}, but the application uses ${definition.engineVersion}.`
      );
    }
    if (modulesById.has(module.id))
      throw new Error(`Duplicate CMS module ID "${module.id}".`);
    modulesById.set(module.id, module);

    for (const operation of module.operations ?? []) {
      assertIdentifier(operation.id, 'Operation ID');
      if (operation.moduleId !== module.id) {
        throw new Error(
          `Operation "${operation.id}" declares module "${operation.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (operations.has(operation.id))
        throw new Error(`Duplicate operation ID "${operation.id}".`);
      operations.add(operation.id);

      // Callers without the type checker reach this too.
      const policy: unknown = operation.policy;
      if (typeof policy !== 'object' || policy === null) {
        throw new Error(
          `Operation "${operation.id}" must declare an execution policy.`
        );
      }
      if (!operation.policy.audiences.length) {
        throw new Error(
          `Operation "${operation.id}" must declare at least one audience.`
        );
      }
      if (
        new Set(operation.policy.audiences).size !==
        operation.policy.audiences.length
      ) {
        throw new Error(
          `Operation "${operation.id}" declares a duplicate audience.`
        );
      }
      if (
        operation.policy.audiences.some(
          (audience) =>
            !['staff', 'api', 'public-protocol', 'guest'].includes(audience)
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" declares an invalid audience.`
        );
      }
      if (
        !['none', 'draft', 'immediate-live', 'publish', 'destructive'].includes(
          operation.policy.sideEffect
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare a valid side-effect classification.`
        );
      }
      if (
        !['public', 'internal', 'personal', 'restricted'].includes(
          operation.policy.dataClassification
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare a valid data classification.`
        );
      }
      if (
        !['automatic', 'human-confirmed', 'human-only'].includes(
          operation.policy.automation
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare a valid automation classification.`
        );
      }
      if (
        operation.policy.automationReason !== undefined &&
        !operation.policy.automationReason.trim()
      ) {
        throw new Error(
          `Operation "${operation.id}" declares an empty automation reason.`
        );
      }
      const attestation: unknown = operation.policy.attestation;
      if (attestation !== undefined) {
        if (attestation !== 'operator') {
          throw new Error(
            `Operation "${operation.id}" declares an unknown attestation "${String(attestation)}".`
          );
        }
        if (
          operation.kind !== 'command' ||
          operation.policy.automation !== 'human-confirmed'
        ) {
          throw new Error(
            `Operation "${operation.id}" declares an operator attestation, which only a human-confirmed command may require.`
          );
        }
      }
      if (
        operation.policy.automation === 'human-only' &&
        !operation.policy.automationReason?.trim()
      ) {
        throw new Error(
          `Human-only operation "${operation.id}" must declare an automation reason.`
        );
      }
      if (
        operation.policy.automation === 'human-confirmed' &&
        operation.kind === 'command' &&
        ['immediate-live', 'publish', 'destructive'].includes(
          operation.policy.sideEffect
        ) &&
        !operation.policy.automationReason?.trim()
      ) {
        throw new Error(
          `High-impact human-confirmed operation "${operation.id}" must declare an automation reason.`
        );
      }
      if (
        (operation.policy.audiences.includes('staff') ||
          operation.policy.audiences.includes('api')) &&
        !operation.policy.role
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare a role for staff or API audiences.`
        );
      }
      if (
        operation.policy.role &&
        !operation.policy.audiences.includes('staff') &&
        !operation.policy.audiences.includes('api')
      ) {
        throw new Error(
          `Operation "${operation.id}" declares a role without a staff or API audience.`
        );
      }
      if (
        operation.policy.audiences.includes('api') &&
        !operation.policy.scopes.length
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare at least one API scope.`
        );
      }
      if (
        operation.policy.scopes.length &&
        !operation.policy.audiences.includes('api')
      ) {
        throw new Error(
          `Operation "${operation.id}" declares API scopes without the API audience.`
        );
      }
      if (
        operation.policy.audiences.includes('guest') &&
        !operation.policy.guestEntitlements?.length
      ) {
        throw new Error(
          `Operation "${operation.id}" must declare at least one guest entitlement.`
        );
      }
      if (
        operation.policy.guestEntitlements?.length &&
        !operation.policy.audiences.includes('guest')
      ) {
        throw new Error(
          `Operation "${operation.id}" declares guest entitlements without a guest audience.`
        );
      }
      if (
        operation.policy.guestEntitlements?.some(
          (entitlement) =>
            !/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/.test(entitlement)
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" declares an invalid guest entitlement.`
        );
      }
      if (
        operation.policy.guestEntitlements &&
        new Set(operation.policy.guestEntitlements).size !==
          operation.policy.guestEntitlements.length
      ) {
        throw new Error(
          `Operation "${operation.id}" declares a duplicate guest entitlement.`
        );
      }
      if (
        operation.policy.scopes.some(
          (scope) => !/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/.test(scope)
        )
      ) {
        throw new Error(
          `Operation "${operation.id}" declares an invalid API scope.`
        );
      }
      if (
        operation.kind === 'query' &&
        (operation.policy.sideEffect !== 'none' ||
          operation.policy.idempotency !== 'none' ||
          operation.policy.optimisticLock ||
          (operation.policy.audit &&
            !operation.policy.audiences.includes('public-protocol')))
      ) {
        throw new Error(
          `Query operation "${operation.id}" cannot declare write policy metadata.`
        );
      }
      if (
        operation.kind === 'command' &&
        (operation.policy.sideEffect === 'none' ||
          operation.policy.idempotency !== 'required' ||
          !operation.policy.audit?.action ||
          !operation.policy.audit.entityType)
      ) {
        throw new Error(
          `Command operation "${operation.id}" must declare side-effect, idempotency, and audit metadata.`
        );
      }

      const publicProtocol = operation.policy.publicProtocol;
      const hasPublicProtocolAudience =
        operation.policy.audiences.includes('public-protocol');
      if (hasPublicProtocolAudience && !publicProtocol) {
        throw new Error(
          `Public-protocol operation "${operation.id}" must declare a public protocol policy.`
        );
      }
      if (!hasPublicProtocolAudience && publicProtocol) {
        throw new Error(
          `Operation "${operation.id}" declares a public protocol policy without the public-protocol audience.`
        );
      }
      if (publicProtocol) {
        assertIdentifier(
          publicProtocol.id,
          `Public protocol ID for operation "${operation.id}"`
        );
        if (publicProtocolIds.has(publicProtocol.id)) {
          throw new Error(
            `Duplicate public protocol ID "${publicProtocol.id}".`
          );
        }
        publicProtocolIds.add(publicProtocol.id);
        if (
          !['browser-form', 'signed-webhook'].includes(publicProtocol.transport)
        ) {
          throw new Error(
            `Public protocol for operation "${operation.id}" declares an invalid transport.`
          );
        }
        if (
          !['same-origin-required', 'signature-verified'].includes(
            publicProtocol.origin
          )
        ) {
          throw new Error(
            `Public protocol for operation "${operation.id}" declares an invalid origin policy.`
          );
        }
        if (!['required', 'not-applicable'].includes(publicProtocol.csrf)) {
          throw new Error(
            `Public protocol for operation "${operation.id}" declares an invalid CSRF policy.`
          );
        }
        if (publicProtocol.abuseProtection !== 'required') {
          throw new Error(
            `Public protocol for operation "${operation.id}" must require abuse protection.`
          );
        }
        if (
          !['generic', 'field-validation-only'].includes(
            publicProtocol.errorDisclosure
          )
        ) {
          throw new Error(
            `Public protocol for operation "${operation.id}" declares an invalid error disclosure policy.`
          );
        }
        if (
          !['none', 'durable-required'].includes(publicProtocol.externalEffects)
        ) {
          throw new Error(
            `Public protocol for operation "${operation.id}" declares an invalid external-effects policy.`
          );
        }
        if (
          publicProtocol.transport === 'browser-form' &&
          (publicProtocol.origin !== 'same-origin-required' ||
            publicProtocol.csrf !== 'required')
        ) {
          throw new Error(
            `Browser-form public protocol "${operation.id}" must require same-origin and CSRF protection.`
          );
        }
        if (publicProtocol.transport === 'browser-form') {
          const browserForm = publicProtocol.browserForm;
          if (!browserForm || typeof browserForm !== 'object') {
            throw new Error(
              `Browser-form public protocol "${operation.id}" must declare browser-form fields.`
            );
          }
          if (
            typeof browserForm.csrfField !== 'string' ||
            !publicProtocolFieldNamePattern.test(browserForm.csrfField) ||
            typeof browserForm.idempotencyKeyField !== 'string' ||
            !publicProtocolFieldNamePattern.test(
              browserForm.idempotencyKeyField
            ) ||
            (browserForm.honeypotField !== undefined &&
              !publicProtocolFieldNamePattern.test(
                browserForm.honeypotField
              )) ||
            (browserForm.abuseProofField !== undefined &&
              !publicProtocolFieldNamePattern.test(browserForm.abuseProofField))
          ) {
            throw new Error(
              `Browser-form public protocol "${operation.id}" declares invalid reserved field names.`
            );
          }
          const reservedFields = [
            browserForm.csrfField,
            browserForm.idempotencyKeyField,
            ...(browserForm.honeypotField ? [browserForm.honeypotField] : []),
            ...(browserForm.abuseProofField
              ? [browserForm.abuseProofField]
              : [])
          ];
          if (new Set(reservedFields).size !== reservedFields.length) {
            throw new Error(
              `Browser-form public protocol "${operation.id}" must use distinct reserved field names.`
            );
          }
        }
        if (
          publicProtocol.transport === 'signed-webhook' &&
          (publicProtocol.origin !== 'signature-verified' ||
            publicProtocol.csrf !== 'not-applicable')
        ) {
          throw new Error(
            `Signed-webhook public protocol "${operation.id}" must use verified signatures and no CSRF.`
          );
        }
        if (
          publicProtocol.transport === 'signed-webhook' &&
          publicProtocol.browserForm !== undefined
        ) {
          throw new Error(
            `Signed-webhook public protocol "${operation.id}" must not declare browser-form fields.`
          );
        }
        if (
          operation.kind === 'command' &&
          operation.policy.idempotency !== 'required'
        ) {
          throw new Error(
            `Public-protocol command "${operation.id}" must require idempotency.`
          );
        }
        if (
          operation.kind === 'query' &&
          publicProtocol.externalEffects !== 'none'
        ) {
          throw new Error(
            `Public-protocol query "${operation.id}" cannot require external effects.`
          );
        }
        if (
          publicProtocol.transport === 'signed-webhook' &&
          operation.kind !== 'command'
        ) {
          throw new Error(
            `Signed-webhook public protocol "${operation.id}" must be a command.`
          );
        }
        if (
          !operation.policy.audit?.action ||
          !operation.policy.audit.entityType
        ) {
          throw new Error(
            `Public-protocol operation "${operation.id}" must declare audit metadata.`
          );
        }
      }

      const rest = operation.adapters?.rest;
      if (rest) {
        if (operation.policy.automation === 'human-only') {
          throw new Error(
            `Human-only operation "${operation.id}" cannot declare a REST adapter.`
          );
        }
        if (operation.policy.audiences.includes('public-protocol')) {
          throw new Error(
            `Public-protocol operation "${operation.id}" cannot declare a REST adapter.`
          );
        }
        if (!operation.policy.audiences.includes('api')) {
          throw new Error(
            `REST adapter for operation "${operation.id}" requires the API audience.`
          );
        }
        if (!rest.path.startsWith('/'))
          throw new Error(
            `REST path for operation "${operation.id}" must be absolute.`
          );
        if (restOperationIds.has(rest.operationId))
          throw new Error(`Duplicate REST operation ID "${rest.operationId}".`);
        if (
          operation.kind === 'query' &&
          rest.method !== 'GET' &&
          !(rest.method === 'POST' && rest.safe)
        ) {
          throw new Error(
            `Query operation "${operation.id}" must use REST GET or an explicitly safe POST.`
          );
        }
        if (operation.kind === 'command' && rest.method === 'GET')
          throw new Error(
            `Command operation "${operation.id}" cannot use REST GET.`
          );
        restOperationIds.add(rest.operationId);
      }

      const mcp = operation.adapters?.mcp;
      if (mcp) {
        if (operation.policy.automation === 'human-only') {
          throw new Error(
            `Human-only operation "${operation.id}" cannot declare an MCP adapter.`
          );
        }
        if (operation.policy.audiences.includes('public-protocol')) {
          throw new Error(
            `Public-protocol operation "${operation.id}" cannot declare an MCP adapter.`
          );
        }
        if (!operation.policy.audiences.includes('api')) {
          throw new Error(
            `MCP adapter for operation "${operation.id}" requires the API audience.`
          );
        }
        if (!/^[a-z][a-z0-9_]*$/.test(mcp.name))
          throw new Error(
            `MCP name for operation "${operation.id}" must use snake_case.`
          );
        if (mcpOperationNames.has(mcp.name))
          throw new Error(`Duplicate MCP operation name "${mcp.name}".`);
        mcpOperationNames.add(mcp.name);
      }

      const omitted: unknown = operation.adapters?.omitted;
      if (omitted !== undefined) {
        if (
          typeof omitted !== 'object' ||
          omitted === null ||
          Array.isArray(omitted)
        ) {
          throw new Error(
            `Operation "${operation.id}" must declare omitted transports as an object of reasons.`
          );
        }
        const reasons = omitted as Readonly<Record<string, unknown>>;
        for (const transport of ['rest', 'mcp'] as const) {
          const reason = reasons[transport];
          if (reason === undefined) continue;
          const label = transport === 'rest' ? 'REST' : 'MCP';
          if (!isOmissionReason(reason)) {
            throw new Error(
              `Operation "${operation.id}" declares an empty reason for omitting ${label}.`
            );
          }
          if (operation.adapters?.[transport]) {
            throw new Error(
              `Operation "${operation.id}" declares a ${label} adapter and a reason for omitting it.`
            );
          }
          if (transportsRuledOutByPolicy(operation)) {
            throw new Error(
              `Operation "${operation.id}" needs no reason for omitting ${label}: its policy already rules it out.`
            );
          }
        }
      }

      if (
        operation.adapters?.ui &&
        !operation.policy.audiences.includes('staff')
      ) {
        throw new Error(
          `UI adapter for operation "${operation.id}" requires the staff audience.`
        );
      }
      if (
        operation.policy.automation === 'human-only' &&
        !operation.adapters?.ui
      ) {
        throw new Error(
          `Human-only operation "${operation.id}" requires a UI adapter.`
        );
      }
      if (
        operation.policy.automation === 'human-only' &&
        (operation.policy.audiences.length !== 1 ||
          operation.policy.audiences[0] !== 'staff')
      ) {
        throw new Error(
          `Human-only operation "${operation.id}" is available only to the staff audience.`
        );
      }
    }

    for (const contentType of module.contentTypes ?? []) {
      assertIdentifier(contentType.id, 'Content type ID');
      if (contentType.moduleId !== module.id) {
        throw new Error(
          `Content type "${contentType.id}" declares module "${contentType.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (contentTypes.has(contentType.id))
        throw new Error(`Duplicate content type ID "${contentType.id}".`);
      contentTypes.add(contentType.id);
    }

    for (const profile of module.pageEditorProfiles ?? []) {
      validatePageEditorProfileDefinition(profile);
      if (profile.moduleId !== module.id) {
        throw new Error(
          `Page-editor profile "${profile.id}" declares module "${profile.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (pageEditorProfiles.has(profile.id)) {
        throw new Error(`Duplicate page-editor profile ID "${profile.id}".`);
      }
      pageEditorProfiles.add(profile.id);
      for (const pageKind of profile.appliesTo.pageKinds) {
        const target = `${profile.appliesTo.contentTypeId}:${pageKind}`;
        if (pageEditorTargets.has(target)) {
          throw new Error(
            `More than one page-editor profile targets "${target}".`
          );
        }
        pageEditorTargets.add(target);
      }
    }

    for (const surface of module.editableSurfaces ?? []) {
      validateEditableSurfaceDefinition(surface);
      if (surface.moduleId !== module.id) {
        throw new Error(
          `Editable surface "${surface.id}" declares module "${surface.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (editableSurfaces.has(surface.id)) {
        throw new Error(`Duplicate editable surface ID "${surface.id}".`);
      }
      editableSurfaces.add(surface.id);
    }

    for (const block of module.blocks ?? []) {
      assertIdentifier(block.id, 'Block ID');
      assertIdentifier(block.kind, 'Block kind');
      if (block.moduleId !== module.id) {
        throw new Error(
          `Block "${block.id}" declares module "${block.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (blocks.has(block.id))
        throw new Error(`Duplicate block ID "${block.id}".`);
      if (blockKinds.has(block.kind))
        throw new Error(`Duplicate persisted block kind "${block.kind}".`);
      if (!Number.isInteger(block.schemaVersion) || block.schemaVersion < 1) {
        throw new Error(
          `Block "${block.id}" must declare a positive schema version.`
        );
      }
      if (!block.label.trim() || !block.description.trim()) {
        throw new Error(
          `Block "${block.id}" must declare a label and description.`
        );
      }
      if (
        !/^[a-z][A-Za-z0-9]*$/.test(block.palette.kind) ||
        !['Text', 'Feature', 'Media', 'Managed'].includes(
          block.palette.category
        )
      ) {
        throw new Error(
          `Block "${block.id}" must declare a valid editor palette kind and category.`
        );
      }
      if (blockPaletteKinds.has(block.palette.kind)) {
        throw new Error(
          `Duplicate editor palette kind "${block.palette.kind}".`
        );
      }
      if (block.managed !== (block.palette.category === 'Managed')) {
        throw new Error(
          `Block "${block.id}" managed status must match its palette category.`
        );
      }
      if (
        !Array.isArray(block.localizedFields) ||
        block.localizedFields.some(
          (path) => typeof path !== 'string' || !path.trim()
        ) ||
        new Set(block.localizedFields).size !== block.localizedFields.length
      ) {
        throw new Error(
          `Block "${block.id}" has invalid localized field paths.`
        );
      }
      if (
        !identifierPattern.test(block.adapters.renderer) ||
        !identifierPattern.test(block.adapters.editor)
      ) {
        throw new Error(
          `Block "${block.id}" must declare renderer and editor adapters.`
        );
      }
      if (!block.agentGuidance.trim()) {
        throw new Error(`Block "${block.id}" must declare agent guidance.`);
      }
      const markupProblem = block.markup
        ? markupDeclarationProblem(block.markup)
        : undefined;
      if (markupProblem) {
        throw new Error(
          `Block "${block.id}" declares markup a page may not hold: ${markupProblem}.`
        );
      }
      if (block.fields !== undefined) {
        if (!dataBlockKindPattern.test(block.kind)) {
          throw new Error(
            `Data block "${block.id}" kind "${block.kind}" must use lower-case words joined by hyphens.`
          );
        }
        if (block.managed || block.palette.category === 'Managed') {
          throw new Error(`Data block "${block.id}" cannot be managed.`);
        }
        if (block.adapters.editor !== DATA_BLOCK_EDITOR_ADAPTER) {
          throw new Error(
            `Data block "${block.id}" must use the "${DATA_BLOCK_EDITOR_ADAPTER}" editor adapter.`
          );
        }
        if (!Array.isArray(block.fields) || !block.fields.length) {
          throw new Error(
            `Data block "${block.id}" must declare at least one field.`
          );
        }
        validateEditableSurfaceDefinition({
          id: block.id,
          moduleId: block.moduleId,
          schemaVersion: block.schemaVersion,
          label: block.label,
          description: block.description,
          appliesTo: { contentTypeId: 'data-block' },
          fields: block.fields
        });
        const checkDataBlockField = (
          field: EditableFieldDefinition,
          label: string
        ) => {
          if (field.kind === 'rich-text') {
            throw new Error(
              `${label}: rich text inside data blocks is not supported yet; use a multiline text field.`
            );
          }
          if (field.path.includes('.')) {
            throw new Error(
              `${label} cannot use a dotted field path "${field.path}".`
            );
          }
          if (field.capabilities.visibility) {
            throw new Error(
              `${label} cannot expose field visibility inside a data block.`
            );
          }
          if (field.permissions.read !== 'public') {
            throw new Error(
              `${label} must be readable publicly; data block values are published in the page HTML.`
            );
          }
          const codeOwned =
            field.localization === 'code-owned' &&
            field.permissions.write === 'code';
          if (
            !codeOwned &&
            (field.permissions.write !== 'editor' || !field.capabilities.value)
          ) {
            throw new Error(`${label} must be writable by editors.`);
          }
          if (field.kind === 'collection') {
            for (const itemField of field.fields) {
              checkDataBlockField(
                itemField,
                `${label} item field "${itemField.path}"`
              );
            }
          }
        };
        for (const field of block.fields) {
          checkDataBlockField(
            field,
            `Data block "${block.id}" field "${field.path}"`
          );
        }
        const derived = defineDataBlock({
          id: block.id,
          moduleId: block.moduleId,
          kind: block.kind,
          schemaVersion: block.schemaVersion,
          label: block.label,
          ...(block.labels ? { labels: block.labels } : {}),
          description: block.description,
          category: block.palette.category,
          paletteKind: block.palette.kind,
          fields: block.fields,
          renderer: block.adapters.renderer,
          ...(block.translationGuidance
            ? { translationGuidance: block.translationGuidance }
            : {}),
          agentGuidance: block.agentGuidance
        });
        if (
          JSON.stringify(block.localizedFields) !==
          JSON.stringify(derived.localizedFields)
        ) {
          throw new Error(
            `Data block "${block.id}" localizedFields must match the paths its fields derive.`
          );
        }
        if (
          JSON.stringify(block.mediaRoles) !==
          JSON.stringify(derived.mediaRoles)
        ) {
          throw new Error(
            `Data block "${block.id}" mediaRoles must match the media fields it declares.`
          );
        }
      }
      if (
        typeof block.structuralCapabilities.insert !== 'boolean' ||
        typeof block.structuralCapabilities.remove !== 'boolean' ||
        typeof block.structuralCapabilities.reorder !== 'boolean' ||
        typeof block.structuralCapabilities.duplicate !== 'boolean' ||
        !['none', 'fixed', 'collection'].includes(
          block.structuralCapabilities.children
        )
      ) {
        throw new Error(
          `Block "${block.id}" has invalid structural capabilities.`
        );
      }
      if (
        block.structuralCapabilities.maxChildren !== undefined &&
        (!Number.isInteger(block.structuralCapabilities.maxChildren) ||
          block.structuralCapabilities.maxChildren < 1)
      ) {
        throw new Error(
          `Block "${block.id}" maxChildren must be a positive integer.`
        );
      }
      for (const mediaRole of block.mediaRoles) {
        if (
          !mediaRole.path.trim() ||
          !mediaRole.acceptedKinds.length ||
          !['content', 'decorative', 'background'].includes(mediaRole.role) ||
          mediaRole.acceptedKinds.some(
            (kind) => !['image', 'video', 'audio', 'document'].includes(kind)
          ) ||
          new Set(mediaRole.acceptedKinds).size !==
            mediaRole.acceptedKinds.length
        ) {
          throw new Error(
            `Block "${block.id}" media roles need a path and accepted kinds.`
          );
        }
      }
      if (
        typeof block.authoring.configurable !== 'boolean' ||
        !block.authoring.fields ||
        Object.values(block.authoring.fields).some(
          (guidance) => typeof guidance !== 'string' || !guidance.trim()
        ) ||
        !Array.isArray(block.authoring.constraints) ||
        block.authoring.constraints.some(
          (constraint) => typeof constraint !== 'string' || !constraint.trim()
        ) ||
        (block.authoring.workflow !== undefined &&
          (!Array.isArray(block.authoring.workflow) ||
            block.authoring.workflow.some(
              (step) => typeof step !== 'string' || !step.trim()
            )))
      ) {
        throw new Error(`Block "${block.id}" has invalid authoring guidance.`);
      }
      if (block.adminPath && !block.adminPath.startsWith('/')) {
        throw new Error(`Block admin path for "${block.id}" must be absolute.`);
      }
      blocks.add(block.id);
      blockKinds.add(block.kind);
      if (isDataBlock(block)) dataBlockKinds.add(block.kind);
      blockPaletteKinds.add(block.palette.kind);
    }

    for (const namespace of module.messageNamespaces ?? []) {
      assertIdentifier(namespace.id, 'Message namespace ID');
      if (namespace.moduleId !== module.id) {
        throw new Error(
          `Message namespace "${namespace.id}" declares module "${namespace.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (messageNamespaces.has(namespace.id))
        throw new Error(`Duplicate message namespace ID "${namespace.id}".`);
      messageNamespaces.add(namespace.id);
      if (!namespace.keys.length)
        throw new Error(
          `Message namespace "${namespace.id}" must declare at least one key.`
        );
      for (const key of namespace.keys) {
        if (!messageKeyPattern.test(key)) {
          throw new Error(
            `Message key "${key}" in namespace "${namespace.id}" must be a stable identifier.`
          );
        }
        if (messageKeys.has(key))
          throw new Error(`Duplicate registered message key "${key}".`);
        messageKeys.add(key);
      }
      for (const [locale, messages] of Object.entries(
        namespace.defaultMessages ?? {}
      )) {
        if (!locale.trim()) {
          throw new Error(
            `Message namespace "${namespace.id}" has an empty default-message locale.`
          );
        }
        for (const key of Object.keys(messages)) {
          if (!namespace.keys.includes(key)) {
            throw new Error(
              `Default message "${key}" for namespace "${namespace.id}" is not registered by that namespace.`
            );
          }
        }
        for (const key of namespace.keys) {
          if (!String(messages[key] ?? '').trim()) {
            throw new Error(
              `Default messages for namespace "${namespace.id}" locale "${locale}" must define non-empty key "${key}".`
            );
          }
        }
      }
    }

    for (const recipe of module.mediaDerivatives ?? []) {
      assertIdentifier(recipe.id, 'Media derivative ID');
      if (recipe.moduleId !== module.id) {
        throw new Error(
          `Media derivative "${recipe.id}" declares module "${recipe.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (mediaDerivatives.has(recipe.id))
        throw new Error(`Duplicate media derivative ID "${recipe.id}".`);
      mediaDerivatives.add(recipe.id);
      if (
        !recipe.kind.trim() ||
        !recipe.widths.length ||
        !recipe.formats.length
      ) {
        throw new Error(
          `Media derivative "${recipe.id}" must declare a kind, widths, and formats.`
        );
      }
      if (
        recipe.widths.some((width) => !Number.isInteger(width) || width < 1)
      ) {
        throw new Error(
          `Media derivative "${recipe.id}" widths must be positive integers.`
        );
      }
      for (const format of recipe.formats) {
        if (
          !Number.isInteger(format.quality) ||
          format.quality < 1 ||
          format.quality > 100
        ) {
          throw new Error(
            `Media derivative "${recipe.id}" quality must be an integer from 1 to 100.`
          );
        }
      }
    }

    for (const contribution of module.contributions ?? []) {
      assertIdentifier(contribution.id, 'Module contribution ID');
      if (contribution.moduleId !== module.id) {
        throw new Error(
          `Module contribution "${contribution.id}" declares module "${contribution.moduleId}" but is registered by "${module.id}".`
        );
      }
      if (contributions.has(contribution.id)) {
        throw new Error(
          `Duplicate module contribution ID "${contribution.id}".`
        );
      }
      contributions.add(contribution.id);
      if (!contribution.description.trim()) {
        throw new Error(
          `Module contribution "${contribution.id}" must include a description.`
        );
      }
      if (contribution.path && !contribution.path.startsWith('/')) {
        throw new Error(
          `Module contribution path for "${contribution.id}" must be absolute.`
        );
      }
      if (
        contribution.kind === 'configuration' &&
        !contribution.settingKeys?.length
      ) {
        throw new Error(
          `Configuration contribution "${contribution.id}" must declare setting keys.`
        );
      }
      if (
        contribution.kind === 'admin-navigation' &&
        (!contribution.path || !contribution.label)
      ) {
        throw new Error(
          `Admin navigation contribution "${contribution.id}" must declare a path and label.`
        );
      }
      if (contribution.kind === 'feed' && !contribution.formats?.length) {
        throw new Error(
          `Feed contribution "${contribution.id}" must declare at least one format.`
        );
      }
      if (contribution.kind === 'job' && !contribution.command) {
        throw new Error(
          `Job contribution "${contribution.id}" must declare a command.`
        );
      }
    }
  }

  for (const module of definition.modules) {
    for (const dependency of module.dependencies ?? []) {
      assertIdentifier(
        dependency.id,
        `Dependency ID for module "${module.id}"`
      );
      if (dependency.id === module.id)
        throw new Error(`Module "${module.id}" cannot depend on itself.`);
      const installed = modulesById.get(dependency.id);
      if (!installed)
        throw new Error(
          `Module "${module.id}" requires missing module "${dependency.id}".`
        );
      if (!satisfiesVersion(installed.version, dependency.version)) {
        throw new Error(
          `Module "${module.id}" requires "${dependency.id}" ${dependency.version}, but ${installed.version} is registered.`
        );
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (moduleId: string, path: readonly string[]) => {
    if (visiting.has(moduleId))
      throw new Error(
        `CMS module dependency cycle detected: ${[...path, moduleId].join(' -> ')}.`
      );
    if (visited.has(moduleId)) return;
    visiting.add(moduleId);
    const module = modulesById.get(moduleId)!;
    for (const dependency of module.dependencies ?? [])
      visit(dependency.id, [...path, moduleId]);
    visiting.delete(moduleId);
    visited.add(moduleId);
  };
  for (const module of definition.modules) visit(module.id, []);

  for (const module of definition.modules) {
    for (const contentType of module.contentTypes ?? []) {
      for (const contributionId of [
        contentType.routeContributionId,
        contentType.seoContributionId
      ]) {
        if (contributionId && !contributions.has(contributionId)) {
          throw new Error(
            `Content type "${contentType.id}" references missing contribution "${contributionId}".`
          );
        }
      }
    }
    for (const profile of module.pageEditorProfiles ?? []) {
      if (!contentTypes.has(profile.appliesTo.contentTypeId)) {
        throw new Error(
          `Page-editor profile "${profile.id}" references missing content type "${profile.appliesTo.contentTypeId}".`
        );
      }
      for (const kind of profile.allowedBlocks ?? []) {
        if (!blockKinds.has(kind)) {
          throw new Error(
            `Page-editor profile "${profile.id}" allows unknown block kind "${kind}".`
          );
        }
      }
      if (
        profile.allowedBlocks &&
        !profile.allowedBlocks.includes('paragraph')
      ) {
        throw new Error(
          `Page-editor profile "${profile.id}" allowed blocks must include paragraph.`
        );
      }
    }
    for (const surface of module.editableSurfaces ?? []) {
      if (!contentTypes.has(surface.appliesTo.contentTypeId)) {
        throw new Error(
          `Editable surface "${surface.id}" references missing content type "${surface.appliesTo.contentTypeId}".`
        );
      }
      const checkAllowedBlocks = (
        field: EditableFieldDefinition,
        owner: string
      ) => {
        if (field.kind === 'rich-text' && field.allowedBlocks) {
          for (const kind of field.allowedBlocks) {
            if (!blockKinds.has(kind)) {
              throw new Error(
                `Editable field "${owner}.${field.path}" allows unknown block kind "${kind}".`
              );
            }
            if (dataBlockKinds.has(kind)) {
              throw new Error(
                `Editable field "${owner}.${field.path}" allows data block "${kind}"; data blocks belong in the page body only.`
              );
            }
          }
        }
        if (field.kind === 'collection') {
          for (const itemField of field.fields) {
            checkAllowedBlocks(itemField, owner);
          }
        }
      };
      for (const field of surface.fields) {
        checkAllowedBlocks(field, surface.id);
      }
    }
  }
  validateCollections(definition.modules);
  validateReferenceTargetCollections(definition.modules);
}

/**
 * Reference fields may name only collections the registry declares, in
 * surfaces, data blocks and collections alike, including collection item
 * fields.
 */
function validateReferenceTargetCollections(
  modules: readonly CmsModule[]
): void {
  const declared = new Set<string>();
  for (const module of modules) {
    for (const collection of module.collections ?? []) {
      declared.add(collection.id);
    }
  }
  const checkField = (field: EditableFieldDefinition, ownerPath: string) => {
    if (field.kind === 'reference') {
      for (const target of field.targets ?? []) {
        if (target?.type === 'record' && !declared.has(target.collection)) {
          throw new Error(
            `Editable field "${ownerPath}.${field.path}" references unknown collection "${target.collection}".`
          );
        }
      }
    }
    if (field.kind === 'collection') {
      for (const itemField of field.fields ?? []) {
        checkField(itemField, `${ownerPath}.${field.path}.*`);
      }
    }
  };
  const checkFields = (
    fields: readonly EditableFieldDefinition[],
    owner: string
  ) => {
    for (const field of fields) checkField(field, owner);
  };
  for (const module of modules) {
    for (const surface of module.editableSurfaces ?? []) {
      checkFields(surface.fields, surface.id);
    }
    for (const block of module.blocks ?? []) {
      if (block.fields) checkFields(block.fields, block.id);
    }
    for (const collection of module.collections ?? []) {
      checkFields(collection.fields, collection.id);
    }
  }
}

export function createCmsRegistry(
  definition: CmsRegistryDefinition
): CmsRegistry {
  const modules = Object.freeze(definition.modules.map(freezeModule));
  const frozenDefinition = Object.freeze({
    engineVersion: definition.engineVersion,
    modules
  });
  validateCmsRegistry(frozenDefinition);

  const operations = Object.freeze(
    modules.flatMap((module) => module.operations ?? [])
  );
  const contentTypes = Object.freeze(
    modules.flatMap((module) => module.contentTypes ?? [])
  );
  const pageEditorProfiles = Object.freeze(
    modules.flatMap((module) =>
      (module.pageEditorProfiles ?? []).map(resolvePageEditorProfile)
    )
  );
  const editableSurfaces = Object.freeze(
    modules.flatMap((module) => module.editableSurfaces ?? [])
  );
  const blocks = Object.freeze(
    modules.flatMap((module) => module.blocks ?? [])
  );
  const messageNamespaces = Object.freeze(
    modules.flatMap((module) => module.messageNamespaces ?? [])
  );
  const mediaDerivatives = Object.freeze(
    modules.flatMap((module) => module.mediaDerivatives ?? [])
  );
  const contributions = Object.freeze(
    modules.flatMap((module) => module.contributions ?? [])
  );
  const collections = Object.freeze(
    modules.flatMap((module) => module.collections ?? [])
  );
  const collectionsById = new Map(
    collections.map((collection) => [collection.id, collection])
  );
  const collectionsBySegment = new Map(
    collections.flatMap((collection) =>
      collection.route ? [[collection.route.segment, collection] as const] : []
    )
  );
  const modulesById = new Map(modules.map((module) => [module.id, module]));
  const operationsById = new Map(
    operations.map((operation) => [operation.id, operation])
  );
  const contentTypesById = new Map(
    contentTypes.map((contentType) => [contentType.id, contentType])
  );
  const editableSurfacesById = new Map(
    editableSurfaces.map((surface) => [surface.id, surface])
  );
  const blocksById = new Map(blocks.map((block) => [block.id, block]));
  const blocksByKind = new Map(blocks.map((block) => [block.kind, block]));
  const messageNamespacesById = new Map(
    messageNamespaces.map((namespace) => [namespace.id, namespace])
  );
  const mediaDerivativesById = new Map(
    mediaDerivatives.map((recipe) => [recipe.id, recipe])
  );
  const contributionsById = new Map(
    contributions.map((contribution) => [contribution.id, contribution])
  );

  return Object.freeze({
    engineVersion: definition.engineVersion,
    modules,
    operations,
    contentTypes,
    pageEditorProfiles,
    editableSurfaces,
    blocks,
    messageNamespaces,
    mediaDerivatives,
    contributions,
    collections,
    hasModule: (id: string) => modulesById.has(id),
    getModule: (id: string) => modulesById.get(id),
    getOperation: (id: string) => operationsById.get(id),
    getContentType: (id: string) => contentTypesById.get(id),
    getPageEditorProfile: (contentTypeId: string, pageKind?: string) =>
      pageEditorProfiles.find(
        (profile) =>
          profile.appliesTo.contentTypeId === contentTypeId &&
          (pageKind ? profile.appliesTo.pageKinds.includes(pageKind) : false)
      ) ?? defaultPageEditorProfile,
    getEditableSurface: (id: string) => editableSurfacesById.get(id),
    getEditableSurfacesFor: (contentTypeId: string, pageKind?: string) =>
      editableSurfaces.filter((surface) =>
        editableSurfaceApplies(surface, contentTypeId, pageKind)
      ),
    getBlock: (id: string) => blocksById.get(id),
    getBlockByKind: (kind: string) => blocksByKind.get(kind),
    getMessageNamespace: (id: string) => messageNamespacesById.get(id),
    getMediaDerivative: (id: string) => mediaDerivativesById.get(id),
    getContribution: (id: string) => contributionsById.get(id),
    getContributions: (kind: ModuleContributionKind) =>
      contributions.filter((contribution) => contribution.kind === kind),
    getCollection: (id: string) => collectionsById.get(id),
    getCollectionBySegment: (segment: string) =>
      collectionsBySegment.get(segment)
  });
}

export function registeredMessageKeys(
  registry: Pick<CmsRegistry, 'messageNamespaces'>
) {
  return [
    ...new Set(
      registry.messageNamespaces.flatMap((namespace) => namespace.keys)
    )
  ];
}

export function registeredMessageDefaults(
  registry: Pick<CmsRegistry, 'messageNamespaces'>,
  locale: string,
  fallbackLocale = 'en'
) {
  const messages: Record<string, string> = {};
  for (const namespace of registry.messageNamespaces) {
    const catalog =
      namespace.defaultMessages?.[locale] ??
      namespace.defaultMessages?.[fallbackLocale] ??
      namespace.defaultMessages?.en;
    if (!catalog) continue;
    for (const key of namespace.keys) {
      const value = catalog[key];
      if (value?.trim()) messages[key] = value;
    }
  }
  return messages;
}
