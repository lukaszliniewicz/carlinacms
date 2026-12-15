import { randomUUID } from 'node:crypto';
import type { PublicProtocolAbuseProofProvider } from '@carlinacms/sveltekit/server/operations/abuse-proof';
import type { PublicProtocolGuardPorts } from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '../public/contracts';
import type { BookingPublicReservationConfiguration } from './public-reservation-configuration';

const CHALLENGE_RATE_PROTOCOL_ID = 'booking.abuse-challenge.issue';
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;

/** The public Booking protocols whose browser form carries an abuse proof. */
export const BOOKING_ABUSE_PROTOCOL_IDS = Object.freeze([
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
] as const);

export type BookingAbuseProtocolId =
  (typeof BOOKING_ABUSE_PROTOCOL_IDS)[number];

const protocolSet = new Set<string>(BOOKING_ABUSE_PROTOCOL_IDS);

export type BookingAbuseChallengeIssueResult =
  | { readonly kind: 'issued'; readonly response: Response }
  | { readonly kind: 'rate-limited'; readonly retryAfterSeconds: number };

/** Everything the guest routes and the public guard need from one provider. */
export interface BookingAbuseProtection {
  readonly proofVerifier: NonNullable<PublicProtocolGuardPorts['abuseProof']>;
  fallbackHref(locale: string): string;
  challengeUrl(locale: string, protocolId: string): string;
  isProtocolId(value: unknown): value is BookingAbuseProtocolId;
  isChallengeRequest(request: Request): boolean;
  issueChallenge(input: {
    readonly protocolId: BookingAbuseProtocolId;
    readonly partition: string;
  }): Promise<BookingAbuseChallengeIssueResult>;
}

/**
 * Booking's abuse protection: it owns the fallback destinations, the challenge
 * route contract and the challenge-issuing rate limit, and forwards proofs to
 * the one provider the installation composed.
 */
export function createBookingAbuseProtection(input: {
  readonly configuration: BookingPublicReservationConfiguration;
  readonly database: PublicProtocolDatabase;
  readonly provider: PublicProtocolAbuseProofProvider;
}): BookingAbuseProtection {
  const { configuration, database, provider } = input;
  const proofVerifier: NonNullable<PublicProtocolGuardPorts['abuseProof']> =
    Object.freeze({
      verify: (
        proof: Parameters<PublicProtocolAbuseProofProvider['verifyProof']>[0]
      ) => provider.verifyProof(proof)
    });
  let challengePorts:
    ReturnType<typeof createDatabaseBackedPublicProtocolGuardPorts> | undefined;

  function getChallengePorts() {
    if (challengePorts) return challengePorts;
    challengePorts = createDatabaseBackedPublicProtocolGuardPorts({
      database,
      canonicalOrigin: configuration.publicCanonicalOrigin,
      allowLoopbackHttpDevelopment:
        configuration.publicAllowsLoopbackHttpDevelopment,
      policies: {
        [CHALLENGE_RATE_PROTOCOL_ID]: {
          windowSeconds: 60,
          maxRequests: 60,
          idempotencyTtlSeconds: 60,
          maxRetryAfterSeconds: 60
        }
      },
      keyedProtector: configuration.publicProtocolKeyedProtector,
      durableHandoffVerifier: () => false
    });
    return challengePorts;
  }

  function fallbackHref(locale: string): string {
    const href = configuration.abuseFallbackUrls[locale];
    if (!href)
      throw new Error(
        'Booking abuse-protection fallback is not configured for this locale.'
      );
    return href;
  }

  function challengeUrl(locale: string, protocolId: string): string {
    if (!LOCALE.test(locale) || !protocolSet.has(protocolId)) {
      throw new Error('Booking abuse challenge request is invalid.');
    }
    return `/${encodeURIComponent(locale)}/booking/abuse-challenge?protocol=${encodeURIComponent(protocolId)}`;
  }

  function isProtocolId(value: unknown): value is BookingAbuseProtocolId {
    return typeof value === 'string' && protocolSet.has(value);
  }

  function isChallengeRequest(request: Request): boolean {
    if (
      request.method !== 'GET' ||
      request.headers.get('sec-fetch-site') !== 'same-origin'
    )
      return false;
    const canonicalOrigin = configuration.publicCanonicalOrigin;
    const suppliedOrigin = request.headers.get('origin');
    if (suppliedOrigin !== null && suppliedOrigin !== canonicalOrigin)
      return false;
    const referrer = request.headers.get('referer');
    if (!referrer) return false;
    try {
      return new URL(referrer).origin === canonicalOrigin;
    } catch {
      return false;
    }
  }

  async function issueChallenge(
    challenge: Parameters<BookingAbuseProtection['issueChallenge']>[0]
  ): Promise<BookingAbuseChallengeIssueResult> {
    const limited = await getChallengePorts().abuseLimiter.check({
      protocolId: CHALLENGE_RATE_PROTOCOL_ID,
      partition: challenge.partition,
      correlationId: randomUUID()
    });
    if (!limited.allowed) {
      return Object.freeze({
        kind: 'rate-limited',
        retryAfterSeconds: limited.retryAfterSeconds ?? 60
      });
    }
    return Object.freeze({
      kind: 'issued',
      response: await provider.issueChallenge(challenge)
    });
  }

  return Object.freeze({
    proofVerifier,
    fallbackHref,
    challengeUrl,
    isProtocolId,
    isChallengeRequest,
    issueChallenge
  });
}
