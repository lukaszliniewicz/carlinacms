import type { OutboundCommunicationTimelineRequest } from '@carlinacms/core/private-domain-capabilities';
import type {
  CrmAuditCorrelationIdFactory,
  CrmClock,
  CrmIdFactory,
  CrmSystemAuditMetadata
} from './contracts';

/** Normalized server input used after the Core wire contract has been checked. */
export interface CrmOutboundCommunicationTimelineRequest extends Omit<
  OutboundCommunicationTimelineRequest,
  'acceptedAt'
> {
  readonly acceptedAt: Date;
}

export interface CrmOutboundCommunicationTimelineContext {
  readonly now: Date;
  readonly idFactory: CrmIdFactory;
  readonly auditCorrelationIdFactory: CrmAuditCorrelationIdFactory;
  /** The provider-owned actor persisted on the interaction/audit row. */
  readonly systemActorId: string;
}

export type CrmOutboundCommunicationTimelineRepositoryResult =
  | { readonly outcome: 'recorded' | 'replayed' }
  | { readonly outcome: 'not-found' | 'conflict' };

export interface CrmOutboundCommunicationTimelineRepository {
  recordAccepted(
    request: CrmOutboundCommunicationTimelineRequest,
    context: CrmOutboundCommunicationTimelineContext
  ): Promise<CrmOutboundCommunicationTimelineRepositoryResult>;
}

export interface CrmOutboundCommunicationTimelineProviderOptions {
  readonly database: import('./database').CrmDatabase;
  readonly clock?: CrmClock;
  readonly idFactory?: CrmIdFactory;
  readonly auditCorrelationIdFactory?: CrmAuditCorrelationIdFactory;
  readonly systemAuditMetadata?: CrmSystemAuditMetadata;
  /** Injection seam for focused provider tests; production uses the DB repository. */
  readonly repository?: CrmOutboundCommunicationTimelineRepository;
}
