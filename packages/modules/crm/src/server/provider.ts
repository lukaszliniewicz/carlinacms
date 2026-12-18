import {
  dataSubjectIdentityCapability,
  type DataSubjectIdentityResolver
} from '@carlinacms/core/data-subject-retention';
import {
  isValidOutboundCommunicationTimelineRequest,
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability,
  type OutboundCommunicationTimelineRequest,
  type OutboundCommunicationTimelineContract,
  type OutboundCommunicationTimelineResult,
  type PartyDirectoryContract
} from '@carlinacms/core/private-domain-capabilities';
import { randomUUID } from 'node:crypto';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import type { CrmOutboundCommunicationTimelineProviderOptions } from './communication-timeline-contracts';
import type { CrmProviderOptions, CrmSystemAuditMetadata } from './contracts';
import { createCrmPartyDirectoryRepository } from './repository';
import { createCrmPartyDirectoryService } from './service';
import type { CrmIdentityProviderOptions } from './identity-contracts';
import { createCrmIdentityFamilyRepository } from './identity-repository';
import { createCrmOutboundCommunicationTimelineRepository } from './communication-timeline-repository';

const fallbackClock = Object.freeze({ now: () => new Date() });
const fallbackIdFactory = Object.freeze({ next: randomUUID });
const fallbackAuditCorrelationIdFactory = Object.freeze({ next: randomUUID });
const correlationPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

function correlationFor(request: unknown): string {
  if (!request || typeof request !== 'object') return 'invalid-input';
  try {
    const value = (request as { correlationId?: unknown }).correlationId;
    return typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 128 &&
      value.trim() === value &&
      correlationPattern.test(value) &&
      // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
      !/[\u0000-\u001f\u007f]/u.test(value)
      ? value
      : 'invalid-input';
  } catch {
    return 'invalid-input';
  }
}

function resultError(
  correlationId: string,
  code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable'
): OutboundCommunicationTimelineResult {
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code,
      retryable: code === 'unavailable',
      correlationId
    })
  });
}

function systemActorId(metadata: CrmSystemAuditMetadata | undefined): string {
  const actorId = metadata?.systemActorId ?? 'system';
  if (
    typeof actorId !== 'string' ||
    actorId.length < 1 ||
    // Shared audit_events.actor_id is the narrower persistence boundary.
    actorId.length > 36 ||
    actorId.trim() !== actorId ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(actorId)
  )
    throw new Error('CRM system actor id is invalid.');
  return actorId;
}

function createOutboundCommunicationTimelineValue(
  options: CrmOutboundCommunicationTimelineProviderOptions
): OutboundCommunicationTimelineContract {
  const repository =
    options.repository ??
    createCrmOutboundCommunicationTimelineRepository(options.database);
  const clock = options.clock ?? fallbackClock;
  const idFactory = options.idFactory ?? fallbackIdFactory;
  const auditCorrelationIdFactory =
    options.auditCorrelationIdFactory ?? fallbackAuditCorrelationIdFactory;
  const actorId = systemActorId(options.systemAuditMetadata);
  return Object.freeze({
    async recordAccepted(
      request: OutboundCommunicationTimelineRequest
    ): Promise<OutboundCommunicationTimelineResult> {
      const correlationId = correlationFor(request);
      let validRequest: boolean;
      try {
        validRequest = isValidOutboundCommunicationTimelineRequest(request);
      } catch {
        validRequest = false;
      }
      if (!validRequest) {
        return resultError(correlationId, 'invalid-input');
      }
      try {
        const now = clock.now();
        if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
          return resultError(correlationId, 'unavailable');
        }
        const acceptedAt = new Date(request.acceptedAt);
        if (acceptedAt.getTime() > now.getTime()) {
          return resultError(correlationId, 'invalid-input');
        }
        const result = await repository.recordAccepted(
          Object.freeze({
            ...request,
            acceptedAt
          }),
          Object.freeze({
            now: new Date(now.getTime()),
            idFactory,
            auditCorrelationIdFactory,
            systemActorId: actorId
          })
        );
        if (result.outcome === 'recorded' || result.outcome === 'replayed') {
          return Object.freeze({
            ok: true as const,
            outcome: result.outcome,
            correlationId
          });
        }
        return resultError(correlationId, result.outcome);
      } catch {
        // Keep database, provider, and configuration diagnostics outside the
        // neutral port. Callers receive only a safe retryable outcome.
        return resultError(correlationId, 'unavailable');
      }
    }
  });
}

/**
 * Compose the CRM provider explicitly in an installation's server runtime.
 * The returned token is the exact core capability definition; no browser
 * import can reach the database, protector, or provider implementation.
 */
export function createCrmPartyDirectoryProvider(
  options: CrmProviderOptions
): CapabilityProvider<PartyDirectoryContract> {
  const repository = createCrmPartyDirectoryRepository({
    database: options.database
  });
  return {
    capability: partyDirectoryCapability,
    value: createCrmPartyDirectoryService({
      repository,
      lookupProtector: options.lookupProtector,
      defaultPhoneCountry: options.defaultPhoneCountry,
      clock: options.clock,
      idFactory: options.idFactory,
      auditCorrelationIdFactory: options.auditCorrelationIdFactory,
      systemAuditMetadata: options.systemAuditMetadata
    })
  };
}

/**
 * Compose the CRM identity-family participant explicitly in an installation's
 * server runtime. It is intentionally separate from the party-directory
 * provider so installations may opt into privacy coordination independently.
 */
export function createCrmDataSubjectIdentityProvider(
  options: CrmIdentityProviderOptions
): CapabilityProvider<DataSubjectIdentityResolver> {
  return {
    capability: dataSubjectIdentityCapability,
    value: createCrmIdentityFamilyRepository({ database: options.database })
  };
}

/**
 * Compose the CRM metadata-only outbound communication timeline capability.
 * The implementation stores only a code-owned interaction summary after a
 * provider has accepted delivery; no mail content or recipient crosses this
 * boundary.
 */
export function createCrmOutboundCommunicationTimelineProvider(
  options: CrmOutboundCommunicationTimelineProviderOptions
): CapabilityProvider<OutboundCommunicationTimelineContract> {
  return Object.freeze({
    capability: outboundCommunicationTimelineCapability,
    value: createOutboundCommunicationTimelineValue(options)
  });
}
