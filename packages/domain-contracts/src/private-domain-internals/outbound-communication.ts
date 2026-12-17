import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import {
  hasPrivateDomainControlCharacter,
  privateDomainBounds
} from './shared';
import type { PrivateDomainCorrelationId, PrivateDomainId } from './shared';

/**
 * Metadata-only acknowledgement that an installation accepted an outbound
 * communication for provider delivery. The contract deliberately excludes
 * recipient addresses, rendered content, provider references, and secrets:
 * the durable communication record is the source of truth for those fields.
 */
export interface OutboundCommunicationTimelineRequest {
  readonly partyId: PrivateDomainId;
  /** Stable communication dispatch identity and idempotency input. */
  readonly dispatchId: PrivateDomainId;
  /** Lowercase installation-owned capability owner identifier. */
  readonly owner: string;
  /** Lowercase installation-owned communication topic identifier. */
  readonly topic: string;
  /** BCP-47-like locale selected by the communication contract. */
  readonly locale: string;
  /** Canonical UTC ISO-8601 timestamp returned by the mail provider. */
  readonly acceptedAt: string;
  /** Non-secret caller correlation echoed in the result. */
  readonly correlationId: PrivateDomainCorrelationId;
}

export type OutboundCommunicationTimelineOutcome = 'recorded' | 'replayed';

export interface OutboundCommunicationTimelineError {
  readonly code: 'invalid-input' | 'not-found' | 'conflict' | 'unavailable';
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type OutboundCommunicationTimelineResult =
  | {
      readonly ok: true;
      readonly outcome: OutboundCommunicationTimelineOutcome;
      readonly correlationId: PrivateDomainCorrelationId;
    }
  | {
      readonly ok: false;
      readonly error: OutboundCommunicationTimelineError;
    };

/** Installation-owned server-only port for accepted outbound mail metadata. */
export interface OutboundCommunicationTimelineContract {
  recordAccepted(
    request: OutboundCommunicationTimelineRequest
  ): Promise<OutboundCommunicationTimelineResult>;
}

const outboundCommunicationRequestKeys = Object.freeze([
  'acceptedAt',
  'correlationId',
  'dispatchId',
  'locale',
  'owner',
  'partyId',
  'topic'
] as const);
const outboundCommunicationIdentifierPattern =
  /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u;
const outboundCommunicationLocalePattern =
  /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
const outboundCommunicationCorrelationPattern =
  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

function validOutboundOpaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !hasPrivateDomainControlCharacter(value)
  );
}

function exactOutboundCommunicationRequestShape(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== outboundCommunicationRequestKeys.length ||
    keys.some((key) => typeof key !== 'string')
  )
    return false;
  const sorted = [...(keys as string[])].sort();
  return (
    sorted.every(
      (key, index) => key === outboundCommunicationRequestKeys[index]
    ) &&
    sorted.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return (
        descriptor?.enumerable === true &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      );
    })
  );
}

function validOutboundAcceptedAt(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return value === new Date(value).toISOString();
  } catch {
    return false;
  }
}

/**
 * Validate the complete v1 wire shape without normalising or silently
 * discarding caller fields. Providers should reject a request when this is
 * false and return only the contract's stable invalid-input result.
 */
export function isValidOutboundCommunicationTimelineRequest(
  request: unknown
): request is OutboundCommunicationTimelineRequest {
  if (
    !request ||
    typeof request !== 'object' ||
    Array.isArray(request) ||
    !exactOutboundCommunicationRequestShape(request)
  )
    return false;
  const candidate = request as Partial<OutboundCommunicationTimelineRequest>;
  if (
    !validOutboundOpaque(
      candidate.partyId,
      privateDomainBounds.outboundCommunicationPartyIdCharacters
    ) ||
    !validOutboundOpaque(
      candidate.dispatchId,
      privateDomainBounds.outboundCommunicationDispatchIdCharacters
    ) ||
    !validOutboundOpaque(
      candidate.owner,
      privateDomainBounds.outboundCommunicationOwnerCharacters
    ) ||
    !outboundCommunicationIdentifierPattern.test(candidate.owner) ||
    !validOutboundOpaque(
      candidate.topic,
      privateDomainBounds.outboundCommunicationTopicCharacters
    ) ||
    !outboundCommunicationIdentifierPattern.test(candidate.topic) ||
    !validOutboundOpaque(
      candidate.locale,
      privateDomainBounds.outboundCommunicationLocaleCharacters
    ) ||
    !outboundCommunicationLocalePattern.test(candidate.locale) ||
    !validOutboundOpaque(
      candidate.correlationId,
      privateDomainBounds.correlationIdCharacters
    ) ||
    !outboundCommunicationCorrelationPattern.test(candidate.correlationId) ||
    !validOutboundAcceptedAt(candidate.acceptedAt)
  ) {
    return false;
  }
  return true;
}

export function validateOutboundCommunicationTimelineRequest(
  request: unknown
): asserts request is OutboundCommunicationTimelineRequest {
  if (!isValidOutboundCommunicationTimelineRequest(request)) {
    throw new TypeError('Outbound communication timeline request is invalid.');
  }
}

export const outboundCommunicationTimelineCapability =
  defineCapability<OutboundCommunicationTimelineContract>({
    id: 'crm.outbound-communication-timeline',
    version: 1,
    description:
      'Record accepted outbound communication metadata in the private CRM timeline.'
  });

export type OutboundCommunicationTimelineCapability =
  CapabilityContract<OutboundCommunicationTimelineContract>;
