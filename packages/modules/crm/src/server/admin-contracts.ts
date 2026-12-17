import type { CountryCode } from 'libphonenumber-js';
import type {
  CrmClock,
  CrmIdFactory,
  CrmLookupProtector,
  CrmPartyDirectoryRepository
} from './contracts';
import type {
  CrmAssociationCatalogResolver,
  CrmAssociationRepository
} from './association-contracts';
import type { CrmDatabase } from './database';
import type { CrmMergeService } from './merge-contracts';

export const CRM_MANUAL_SOURCE = 'crm.manual';

export interface CrmAdminActor {
  readonly userId: string;
  readonly ipAddress: string;
  readonly surface: 'admin' | 'mcp';
  /** API credential that acted; set only for an API principal. */
  readonly credentialId?: string;
  /** Set when the MCP call passed the operator attestation check. */
  readonly operatorAttested?: true;
}

export interface CrmAdminNameInput {
  readonly given?: unknown;
  readonly family?: unknown;
  readonly organization?: unknown;
  readonly display?: unknown;
}

export interface CrmAdminContactInput {
  readonly kind: unknown;
  readonly value: unknown;
  readonly verified?: unknown;
}

export interface CrmAdminAddressInput {
  readonly street: unknown;
  readonly locality?: unknown;
  readonly region?: unknown;
  readonly postalCode?: unknown;
  readonly countryCode: unknown;
  readonly label?: unknown;
}

export interface CrmAdminPartyInput {
  readonly kind: unknown;
  readonly names: readonly CrmAdminNameInput[];
  readonly contactPoints: readonly CrmAdminContactInput[];
  readonly addresses: readonly CrmAdminAddressInput[];
}

export interface CrmAdminListRequest {
  readonly limit?: unknown;
  readonly cursor?: unknown;
  readonly kind?: unknown;
  readonly state?: unknown;
}

export interface CrmAdminCandidateRequest {
  readonly kind?: unknown;
  readonly contactPoints?: readonly CrmAdminContactInput[];
  readonly limit?: unknown;
}

export interface CrmAdminInteractionListRequest {
  readonly partyId?: unknown;
  readonly limit?: unknown;
  readonly cursor?: unknown;
}

export interface CrmAdminAssociationReadRequest {
  readonly partyId?: unknown;
}

export interface CrmAdminTagReplaceInput {
  readonly partyId?: unknown;
  readonly lockVersion?: unknown;
  readonly tagKeys?: readonly unknown[];
}

export interface CrmAdminRelationshipReplaceInput {
  readonly partyId?: unknown;
  readonly lockVersion?: unknown;
  readonly relationships?: readonly {
    readonly targetPartyId?: unknown;
    readonly relationType?: unknown;
  }[];
}

/** v1 intentionally exposes only append-only plain-text notes. */
export interface CrmAdminInteractionInput {
  readonly title: unknown;
  readonly body: unknown;
}

export interface CrmAdminServiceOptions {
  readonly database: CrmDatabase;
  readonly lookupProtector: CrmLookupProtector;
  readonly defaultPhoneCountry?: CountryCode;
  readonly clock?: CrmClock;
  readonly idFactory?: CrmIdFactory;
  readonly auditCorrelationIdFactory?: CrmIdFactory;
  readonly associationCatalog?: CrmAssociationCatalogResolver;
  readonly associationLocale?: string;
  /** Injection seams for installation composition and focused server tests. */
  readonly adminRepository?: CrmAdminRepository;
  readonly interactionRepository?: CrmAdminInteractionRepository;
  readonly associationRepository?: CrmAssociationRepository;
  readonly directoryRepository?: CrmPartyDirectoryRepository;
  /** Injection seam for the isolated, server-only merge coordinator. */
  readonly mergeService?: CrmMergeService;
}

export interface CrmAdminPartySummary {
  readonly id: string;
  readonly kind: 'person' | 'organization';
  readonly state: 'active' | 'restricted' | 'anonymized' | 'merged';
  readonly displayName: string;
  readonly version: number;
  readonly updatedAt: string;
}

export interface CrmAdminPartyDetail extends CrmAdminPartySummary {
  readonly names: readonly {
    readonly given?: string;
    readonly family?: string;
    readonly organization?: string;
    readonly display?: string;
  }[];
  readonly contactPoints: readonly {
    readonly kind: 'email' | 'phone';
    readonly value: string;
    readonly verified: boolean;
  }[];
  readonly addresses: readonly {
    readonly street: string;
    readonly locality?: string;
    readonly region?: string;
    readonly postalCode?: string;
    readonly countryCode: string;
    readonly label?: string;
  }[];
  /** Raw provenance and source keys never cross the staff projection boundary. */
  readonly sourceCount: number;
  readonly editable: boolean;
  /** Present only for a merged metadata-only record after a redirect lookup. */
  readonly canonicalPartyId?: string;
}

export interface CrmAdminCandidate extends CrmAdminPartySummary {
  readonly rank: number;
  readonly reasonCodes: readonly ('exact-email' | 'exact-phone')[];
}

export interface CrmAdminListPage {
  readonly items: readonly CrmAdminPartySummary[];
  readonly nextCursor?: string;
}

export type CrmAdminInteractionKind =
  'note' | 'email' | 'phone' | 'meeting' | 'system';

export interface CrmAdminInteraction {
  readonly id: string;
  readonly kind: CrmAdminInteractionKind;
  readonly occurredAt: string;
  readonly title: string;
  readonly body: string;
  readonly locale: string | null;
  readonly sensitivity: 'personal' | 'restricted';
  readonly actorId: string | null;
}

export interface CrmAdminInteractionListPage {
  readonly items: readonly CrmAdminInteraction[];
  readonly nextCursor?: string;
}

export interface CrmAdminInteractionListRepositoryRequest {
  readonly partyId: string;
  readonly limit: number;
  readonly cursor?: { readonly occurredAt: Date; readonly id: string };
}

export interface CrmAdminInteractionCreateRepositoryRequest {
  readonly partyId: string;
  readonly requestId: string;
  readonly title: string;
  readonly body: string;
  readonly occurredAt: Date;
  readonly actorId: string;
  readonly ipAddress: string;
  readonly surface?: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
  readonly auditCorrelationId: string;
  readonly idFactory: { next(): string };
}

export interface CrmAdminInteractionCreateRepositoryResult {
  readonly outcome: 'created' | 'unchanged';
  readonly interaction: CrmAdminInteraction;
}

export interface CrmAdminInteractionCreateConflict {
  readonly outcome: 'conflict';
}

export interface CrmAdminListRepositoryRequest {
  readonly limit: number;
  readonly cursor?: { readonly updatedAt: Date; readonly id: string };
  readonly kind?: 'person' | 'organization';
  readonly state?: 'active' | 'restricted' | 'anonymized' | 'merged';
}

export interface CrmAdminCandidateLookup {
  readonly kind?: 'person' | 'organization';
  readonly contacts: readonly {
    readonly kind: 'email' | 'phone';
    readonly activeKeys: readonly string[];
  }[];
  readonly limit: number;
}

export type CrmAdminResult<T> =
  | { readonly ok: true; readonly status: 200 | 201; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 413 | 503;
      readonly message: string;
      /** The stable code of a conflict; `…_changed` clears on reloading. */
      readonly code?: string;
    };

export interface CrmAdminRepository {
  list(request: CrmAdminListRepositoryRequest): Promise<CrmAdminListPage>;
  read(partyId: string): Promise<CrmAdminPartyDetail | null>;
  manualSourceKey(partyId: string): Promise<string | null>;
  findCandidates(
    request: CrmAdminCandidateLookup
  ): Promise<readonly CrmAdminCandidate[]>;
}

export interface CrmAdminInteractionRepository {
  listInteractions(
    request: CrmAdminInteractionListRepositoryRequest
  ): Promise<CrmAdminInteractionListPage | null>;
  createInteraction(
    request: CrmAdminInteractionCreateRepositoryRequest
  ): Promise<
    | CrmAdminInteractionCreateRepositoryResult
    | CrmAdminInteractionCreateConflict
    | null
  >;
}
