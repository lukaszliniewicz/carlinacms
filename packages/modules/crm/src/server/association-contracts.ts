import type { CrmDatabase } from './database';

/** Stable installation-owned identifiers. Labels are presentation only. */
export const CRM_ASSOCIATION_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u;

export type CrmPartyKind = 'person' | 'organization';

export interface CrmLocalizedLabels {
  readonly [locale: string]: string;
}

export interface CrmTagDefinition {
  readonly key: string;
  readonly labels: CrmLocalizedLabels;
  readonly fallbackLabel: string;
  readonly color?: string;
}

export interface CrmRelationshipTypeDefinition {
  readonly key: string;
  readonly sourceLabels: CrmLocalizedLabels;
  readonly targetLabels: CrmLocalizedLabels;
  readonly fallbackSourceLabel: string;
  readonly fallbackTargetLabel: string;
  readonly sourceKinds?: readonly CrmPartyKind[];
  readonly targetKinds?: readonly CrmPartyKind[];
}

/**
 * Server-only installation composition. CRM persists only definition keys;
 * localized labels and color are resolved from this catalogue at the edge.
 */
export interface CrmAssociationCatalog {
  readonly defaultLocale: string;
  readonly fallbackLocale?: string;
  readonly tags: readonly CrmTagDefinition[];
  readonly relationshipTypes: readonly CrmRelationshipTypeDefinition[];
}

export type CrmAssociationCatalogResolver =
  CrmAssociationCatalog | (() => CrmAssociationCatalog);

export interface CrmAssociationTagOption {
  readonly key: string;
  readonly label: string;
  readonly color?: string;
}

export interface CrmAssociationRelationshipTypeOption {
  readonly key: string;
  readonly sourceLabel: string;
  readonly targetLabel: string;
}

export interface CrmAdminAssociationTag {
  readonly key: string;
  readonly label: string;
  readonly color?: string;
}

export interface CrmAdminAssociationLink {
  readonly direction: 'outgoing' | 'incoming';
  readonly relationType: string;
  readonly label: string;
  readonly relatedPartyId: string;
  readonly relatedDisplayName: string;
  readonly relatedKind: CrmPartyKind;
}

export interface CrmAdminAssociationProjection {
  /** False when an existing installation has not opted into a catalogue yet. */
  readonly configured: boolean;
  readonly version: number;
  readonly tags: readonly CrmAdminAssociationTag[];
  readonly outgoing: readonly CrmAdminAssociationLink[];
  readonly incoming: readonly CrmAdminAssociationLink[];
  readonly tagOptions: readonly CrmAssociationTagOption[];
  readonly relationshipTypeOptions: readonly CrmAssociationRelationshipTypeOption[];
  /**
   * Persisted keys that the current installation catalogue no longer owns.
   * They remain stored and mutations fail closed until code/config migrates or
   * reintroduces them. Lists are bounded; counts describe the complete drift.
   */
  readonly configurationDrift?: {
    readonly tagKeys: readonly string[];
    readonly tagKeyCount: number;
    readonly outgoingRelationshipTypes: readonly string[];
    readonly outgoingRelationshipTypeCount: number;
    readonly incomingRelationshipTypes: readonly string[];
    readonly incomingRelationshipTypeCount: number;
  };
}

export interface CrmAssociationTagReplaceRequest {
  readonly partyId: string;
  readonly desiredTagKeys: readonly string[];
  readonly expectedVersion: number;
  readonly actorId: string;
  readonly ipAddress: string;
  readonly surface?: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
  readonly now: Date;
  readonly idFactory: { next(): string };
  readonly auditCorrelationId: string;
  readonly tagDefinitions: readonly CrmTagDefinition[];
}

export interface CrmAssociationRelationshipInput {
  readonly targetPartyId: string;
  readonly relationType: string;
}

export interface CrmAssociationRelationshipsReplaceRequest {
  readonly partyId: string;
  readonly desiredRelationships: readonly CrmAssociationRelationshipInput[];
  readonly expectedVersion: number;
  readonly actorId: string;
  readonly ipAddress: string;
  readonly surface?: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
  readonly now: Date;
  readonly idFactory: { next(): string };
  readonly auditCorrelationId: string;
  readonly relationshipTypes: readonly CrmRelationshipTypeDefinition[];
}

export interface CrmAssociationMutationResult {
  readonly outcome: 'updated' | 'unchanged';
  readonly version: number;
  readonly added: number;
  readonly removed: number;
}

export interface CrmAssociationInvalidResult {
  readonly outcome: 'invalid';
}

export interface CrmAssociationConfigurationDriftResult {
  readonly outcome: 'configuration-drift';
}

export interface CrmAssociationRepository {
  read(
    partyId: string,
    locale: string,
    catalog: CrmAssociationCatalog
  ): Promise<CrmAdminAssociationProjection | null>;
  replaceTags(
    request: CrmAssociationTagReplaceRequest
  ): Promise<
    | CrmAssociationMutationResult
    | CrmAssociationInvalidResult
    | CrmAssociationConfigurationDriftResult
    | null
    | { readonly outcome: 'conflict' }
  >;
  replaceRelationships(
    request: CrmAssociationRelationshipsReplaceRequest
  ): Promise<
    | CrmAssociationMutationResult
    | CrmAssociationInvalidResult
    | CrmAssociationConfigurationDriftResult
    | null
    | { readonly outcome: 'conflict' }
  >;
}

export interface CrmAssociationRepositoryOptions {
  readonly database: CrmDatabase;
}

export function isCrmAssociationKey(value: unknown): value is string {
  return typeof value === 'string' && CRM_ASSOCIATION_KEY_PATTERN.test(value);
}

function validLocale(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 2 &&
    value.length <= 35 &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function validLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() === value &&
    value.length > 0 &&
    value.length <= 240 &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function validateLabels(labels: CrmLocalizedLabels, name: string): void {
  if (!labels || typeof labels !== 'object' || Array.isArray(labels)) {
    throw new Error(`${name} labels are invalid.`);
  }
  for (const [locale, label] of Object.entries(labels)) {
    if (!validLocale(locale) || !validLabel(label))
      throw new Error(`${name} labels are invalid.`);
  }
}

function validateKinds(
  kinds: readonly CrmPartyKind[] | undefined,
  name: string
): void {
  if (!kinds) return;
  if (
    kinds.length === 0 ||
    kinds.some((kind) => kind !== 'person' && kind !== 'organization')
  ) {
    throw new Error(`${name} kinds are invalid.`);
  }
  if (new Set(kinds).size !== kinds.length)
    throw new Error(`${name} kinds are invalid.`);
}

function validateColor(color: string | undefined, name: string): void {
  if (color !== undefined && !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(color)) {
    throw new Error(`${name} color is invalid.`);
  }
}

/** Validate installation composition once, before any database operation. */
export function validateCrmAssociationCatalog(
  catalog: CrmAssociationCatalog
): CrmAssociationCatalog {
  if (
    !catalog ||
    !validLocale(catalog.defaultLocale) ||
    !Array.isArray(catalog.tags) ||
    !Array.isArray(catalog.relationshipTypes)
  ) {
    throw new Error('CRM association catalogue is invalid.');
  }
  if (
    catalog.fallbackLocale !== undefined &&
    !validLocale(catalog.fallbackLocale)
  ) {
    throw new Error('CRM association fallback locale is invalid.');
  }
  const keys = new Set<string>();
  for (const definition of catalog.tags) {
    if (
      !isCrmAssociationKey(definition.key) ||
      keys.has(`tag:${definition.key}`)
    ) {
      throw new Error('CRM tag definition key is invalid.');
    }
    keys.add(`tag:${definition.key}`);
    validateLabels(definition.labels, 'CRM tag');
    if (!validLabel(definition.fallbackLabel))
      throw new Error('CRM tag fallback label is invalid.');
    validateColor(definition.color, 'CRM tag');
  }
  const relationKeys = new Set<string>();
  for (const definition of catalog.relationshipTypes) {
    if (
      !isCrmAssociationKey(definition.key) ||
      relationKeys.has(definition.key)
    ) {
      throw new Error('CRM relationship type key is invalid.');
    }
    relationKeys.add(definition.key);
    validateLabels(definition.sourceLabels, 'CRM relationship source');
    validateLabels(definition.targetLabels, 'CRM relationship target');
    if (
      !validLabel(definition.fallbackSourceLabel) ||
      !validLabel(definition.fallbackTargetLabel)
    ) {
      throw new Error('CRM relationship fallback label is invalid.');
    }
    validateKinds(definition.sourceKinds, 'CRM relationship source');
    validateKinds(definition.targetKinds, 'CRM relationship target');
  }
  return catalog;
}

export function resolveCrmLocalizedLabel(
  labels: CrmLocalizedLabels,
  fallbackLabel: string,
  locale: string,
  fallbackLocale?: string
): string {
  return (
    labels[locale] ??
    (fallbackLocale ? labels[fallbackLocale] : undefined) ??
    fallbackLabel
  );
}

export function resolveCrmAssociationCatalog(
  resolver: CrmAssociationCatalogResolver
): CrmAssociationCatalog {
  const catalog = validateCrmAssociationCatalog(
    typeof resolver === 'function' ? resolver() : resolver
  );
  const snapshot: CrmAssociationCatalog = {
    defaultLocale: catalog.defaultLocale,
    ...(catalog.fallbackLocale
      ? { fallbackLocale: catalog.fallbackLocale }
      : {}),
    tags: catalog.tags.map((definition) =>
      Object.freeze({
        key: definition.key,
        labels: Object.freeze({ ...definition.labels }),
        fallbackLabel: definition.fallbackLabel,
        ...(definition.color ? { color: definition.color } : {})
      })
    ),
    relationshipTypes: catalog.relationshipTypes.map((definition) =>
      Object.freeze({
        key: definition.key,
        sourceLabels: Object.freeze({ ...definition.sourceLabels }),
        targetLabels: Object.freeze({ ...definition.targetLabels }),
        fallbackSourceLabel: definition.fallbackSourceLabel,
        fallbackTargetLabel: definition.fallbackTargetLabel,
        ...(definition.sourceKinds
          ? { sourceKinds: Object.freeze([...definition.sourceKinds]) }
          : {}),
        ...(definition.targetKinds
          ? { targetKinds: Object.freeze([...definition.targetKinds]) }
          : {})
      })
    )
  };
  return Object.freeze({
    ...snapshot,
    tags: Object.freeze(snapshot.tags),
    relationshipTypes: Object.freeze(snapshot.relationshipTypes)
  });
}
