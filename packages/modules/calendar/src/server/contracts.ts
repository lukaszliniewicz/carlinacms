import type {
  CalendarConnectionDirection,
  CalendarConnectionState,
  CalendarConnectionSummary,
  CalendarConstraintDeliveryState,
  CalendarEventOrigin,
  CalendarEventState,
  CalendarEventSummary,
  CalendarPublicationState,
  CalendarPublicationSummary,
  CalendarSyncStateSummary,
  CalendarSyncStatus
} from '../types';
import type { CalendarProtectedValue } from './protected-values';

export const calendarDomainBounds = Object.freeze({
  idCharacters: 36,
  codeCharacters: 64,
  labelCharacters: 255,
  providerKeyCharacters: 64,
  credentialReferenceCharacters: 128,
  resourceReferenceCharacters: 120,
  timezoneCharacters: 64,
  requestIdCharacters: 128,
  correlationIdCharacters: 128,
  actorIdCharacters: 128,
  safeCodeCharacters: 128,
  providerReferenceHashCharacters: 64,
  listLimit: 200,
  minimumStalenessSeconds: 300,
  maximumStalenessSeconds: 2_592_000
} as const);

export interface CalendarClock {
  now(): Date;
}

export interface CalendarIdFactory {
  next(): string;
}

export interface CalendarAdminActor {
  readonly surface: 'admin' | 'mcp';
  readonly actorId: string;
  /** API credential that acted; set only for an MCP actor. */
  readonly credentialId?: string;
  /** Set when the MCP call passed the operator attestation check. */
  readonly operatorAttested?: true;
}

export interface CalendarSystemActor {
  readonly surface: 'system';
  readonly systemActorId: string;
}

export type CalendarActor = CalendarAdminActor | CalendarSystemActor;

export interface CalendarCommandContext {
  readonly requestId: string;
  readonly requestHash: string;
  readonly correlationId: string;
  readonly actor: CalendarActor;
  readonly now: Date;
  readonly idFactory: CalendarIdFactory;
}

export interface CalendarConnectionCreateInput {
  readonly code: unknown;
  readonly label: unknown;
  readonly providerKey: unknown;
  readonly providerCalendarKey: unknown;
  readonly credentialReference: unknown;
  readonly resourceReference: unknown;
  readonly direction: unknown;
  readonly timezone: unknown;
  readonly stalenessThresholdSeconds: unknown;
}

export interface CalendarConnectionUpdateInput {
  readonly connectionId: unknown;
  readonly label: unknown;
  readonly credentialReference: unknown;
  readonly direction: unknown;
  readonly timezone: unknown;
  readonly stalenessThresholdSeconds: unknown;
  readonly lockVersion: unknown;
}

export interface CalendarConnectionSetStateInput {
  readonly connectionId: unknown;
  readonly state: unknown;
  readonly lockVersion: unknown;
}

export interface CalendarConnectionListInput {
  readonly limit?: unknown;
}

export interface CalendarConnectionReadInput {
  readonly connectionId?: unknown;
}

export interface CalendarEventListInput {
  readonly connectionId?: unknown;
  readonly limit?: unknown;
}

export interface CalendarPublicationListInput {
  readonly connectionId?: unknown;
  readonly limit?: unknown;
}

/** Operation input for creating a connection from a deployment-configured channel. */
export interface CalendarConnectionCreateOperationInput {
  readonly code: unknown;
}

export interface CalendarConnectionRefreshInput {
  readonly connectionId: unknown;
}

export interface CalendarRefreshOutcome {
  readonly syncJobs: number;
  readonly publicationJobs: number;
}

export interface CalendarNormalizedConnectionCreateInput {
  readonly code: string;
  readonly label: string;
  readonly providerKey: string;
  readonly providerCalendarKey: string;
  readonly credentialReference: string;
  readonly resourceReference: string;
  readonly direction: CalendarConnectionDirection;
  readonly timezone: string;
  readonly stalenessThresholdSeconds: number;
}

export interface CalendarNormalizedConnectionUpdateInput {
  readonly connectionId: string;
  readonly label: string;
  readonly credentialReference: string;
  readonly direction: CalendarConnectionDirection;
  readonly timezone: string;
  readonly stalenessThresholdSeconds: number;
  readonly lockVersion: number;
}

export interface CalendarNormalizedConnectionSetStateInput {
  readonly connectionId: string;
  readonly state: CalendarConnectionState;
  readonly lockVersion: number;
}

export interface CalendarConnectionDetail extends CalendarConnectionSummary {
  readonly sync: CalendarSyncStateSummary;
}

export type CalendarResult<T> =
  | { readonly ok: true; readonly value: T; readonly replayed?: boolean }
  | {
      readonly ok: false;
      readonly error: {
        readonly code:
          | 'invalid-input'
          | 'not-found'
          | 'conflict'
          | 'calendar.changed_elsewhere'
          | 'unavailable'
          | 'calendar.connection.configuration_mismatch';
        readonly field?: string;
        /** The HTTP status, where the code alone does not imply one. */
        readonly status?: number;
      };
    };

export type CalendarRepositoryResult<T> =
  | {
      readonly kind: 'ok';
      readonly value: T;
      readonly created: boolean;
      readonly replayed: boolean;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'unavailable' }
  | {
      /**
       * The record's version moved after the caller read it, while its state
       * still allowed the change. Reading again and resending can succeed,
       * unlike a `conflict`, which a refused state repeats.
       */
      readonly kind: 'changed';
    };

export interface CalendarSyncStateRecord extends CalendarSyncStateSummary {
  readonly cursor?: CalendarProtectedValue;
}

export interface CalendarNormalizedEventRecord extends CalendarEventSummary {
  readonly providerEventReference: CalendarProtectedValue;
  readonly iCalendarUid?: CalendarProtectedValue;
  readonly providerEtag?: CalendarProtectedValue;
  readonly constraintErrorCode?: string;
}

export interface CalendarNormalizedPublicationRecord extends CalendarPublicationSummary {
  readonly startDate?: string;
  readonly endDate?: string;
  readonly providerEventReference?: CalendarProtectedValue;
  readonly providerEtag?: CalendarProtectedValue;
}

export interface CalendarSyncAttemptInput {
  readonly connectionId: string;
  readonly mode: 'full' | 'incremental';
  readonly expectedVersion: number;
}

export interface CalendarSyncSuccessInput {
  readonly connectionId: string;
  readonly mode: 'full' | 'incremental';
  readonly cursor?: CalendarProtectedValue;
  readonly nextReconcileAt: Date;
  readonly expectedVersion: number;
}

export interface CalendarSyncFailureInput {
  readonly connectionId: string;
  readonly errorCode: string;
  readonly nextReconcileAt: Date;
  readonly expectedVersion: number;
}

export interface CalendarEventObservationInput {
  readonly connectionId: string;
  readonly providerEventKey: string;
  readonly providerEventReference: CalendarProtectedValue;
  readonly iCalendarUid?: CalendarProtectedValue;
  readonly providerEtag?: CalendarProtectedValue;
  readonly recurrenceKey?: string;
  readonly sequence: number;
  readonly state: CalendarEventState;
  readonly origin: CalendarEventOrigin;
  readonly startDate: string;
  readonly endDate: string;
  readonly observedAt: Date;
  readonly evidenceHash: string;
}

export interface CalendarConstraintDeliveryInput {
  readonly eventId: string;
  readonly expectedVersion: number;
  readonly deliveryState: CalendarConstraintDeliveryState;
  readonly constraintReference?: string;
  readonly constraintConsumerVersion?: number;
  readonly errorCode?: string;
}

export interface CalendarPublicationObservationInput {
  readonly connectionId: string;
  readonly publicationKeyHash: string;
  readonly sourceRevision: number;
  readonly state: CalendarPublicationState;
  readonly evidenceHash: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly providerEventReference?: CalendarProtectedValue;
  readonly providerEtag?: CalendarProtectedValue;
}

export interface CalendarRepository {
  listConnections(limit: number): Promise<readonly CalendarConnectionSummary[]>;
  readConnection(
    connectionId: string
  ): Promise<CalendarConnectionDetail | null>;
  createConnection(
    input: CalendarNormalizedConnectionCreateInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarConnectionDetail>>;
  findCompletedConnectionCreate(
    requestId: string,
    actor: CalendarActor,
    code: string
  ): Promise<CalendarRepositoryResult<CalendarConnectionDetail> | null>;
  recordConnectionRefresh(
    connectionId: string,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<{ readonly recorded: true }>>;
  updateConnection(
    input: CalendarNormalizedConnectionUpdateInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarConnectionDetail>>;
  setConnectionState(
    input: CalendarNormalizedConnectionSetStateInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarConnectionDetail>>;
  listEvents(
    connectionId: string,
    limit: number
  ): Promise<readonly CalendarEventSummary[] | null>;
  listPublications(
    connectionId: string,
    limit: number
  ): Promise<readonly CalendarPublicationSummary[] | null>;
  listActivePublicationsForSync(
    connectionId: string,
    rangeStartDate: string,
    rangeEndDate: string,
    limit: number
  ): Promise<readonly CalendarNormalizedPublicationRecord[] | null>;
  readSyncState(connectionId: string): Promise<CalendarSyncStateRecord | null>;
  readEventByProviderKey(
    connectionId: string,
    providerEventKey: string
  ): Promise<CalendarNormalizedEventRecord | null>;
  listActiveEventsForSync(
    connectionId: string,
    limit: number
  ): Promise<readonly CalendarNormalizedEventRecord[] | null>;
  beginSync(
    input: CalendarSyncAttemptInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarSyncStateRecord>>;
  completeSync(
    input: CalendarSyncSuccessInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarSyncStateRecord>>;
  failSync(
    input: CalendarSyncFailureInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarSyncStateRecord>>;
  upsertEvent(
    input: CalendarEventObservationInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarNormalizedEventRecord>>;
  recordConstraintDelivery(
    input: CalendarConstraintDeliveryInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarNormalizedEventRecord>>;
  upsertPublication(
    input: CalendarPublicationObservationInput,
    command: CalendarCommandContext
  ): Promise<CalendarRepositoryResult<CalendarNormalizedPublicationRecord>>;
}

export interface CalendarAdminService {
  listConnections(
    input: CalendarConnectionListInput,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<readonly CalendarConnectionSummary[]>>;
  readConnection(
    input: CalendarConnectionReadInput,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<CalendarConnectionDetail>>;
  createConnection(
    input: CalendarConnectionCreateInput,
    requestId: unknown,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<CalendarConnectionDetail>>;
  findCompletedConnectionCreate(
    input: CalendarConnectionCreateOperationInput,
    requestId: unknown,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<CalendarConnectionDetail> | null>;
  recordConnectionRefresh(
    input: CalendarConnectionRefreshInput,
    requestId: unknown,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<{ readonly recorded: true }>>;
  updateConnection(
    input: CalendarConnectionUpdateInput,
    requestId: unknown,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<CalendarConnectionDetail>>;
  setConnectionState(
    input: CalendarConnectionSetStateInput,
    requestId: unknown,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<CalendarConnectionDetail>>;
  listEvents(
    input: CalendarEventListInput,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<readonly CalendarEventSummary[]>>;
  listPublications(
    input: CalendarPublicationListInput,
    actor: CalendarAdminActor
  ): Promise<CalendarResult<readonly CalendarPublicationSummary[]>>;
}

export interface CalendarRepositoryStateValues {
  readonly connectionDirections: readonly CalendarConnectionDirection[];
  readonly connectionStates: readonly CalendarConnectionState[];
  readonly syncStatuses: readonly CalendarSyncStatus[];
}
