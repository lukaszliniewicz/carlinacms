import { randomBytes } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CapabilityContract } from '@carlinacms/core/capabilities';
import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  legalReceiptCapability,
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability,
  paymentCancellationCompletionCapability,
  paymentCancellationInspectionCapability,
  paymentPriceAdjustmentCapability,
  paymentRefundSettlementCapability,
  paymentCollectionCapabilityV2,
  paymentCollectionPolicyCapability,
  paymentCollectionResolutionCapability,
  paymentCollectionStopCapability,
  paymentObligationProvisioningCapability,
  paymentSettlementConsumerCapability,
  type PaymentCollectionPolicySource
} from '@carlinacms/domain-contracts';
import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import {
  composeSite,
  defineContribution,
  provide,
  type SiteComposition,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import { createGuardedPublicProtocolContext } from '@carlinacms/sveltekit/server/operation-context';
import { publicProtocolAbuseProofCapability } from '@carlinacms/sveltekit/server/operations/abuse-proof';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';

import { BOOKING_CANCELLATION_HANDLER_KEY } from '../../packages/modules/booking/src/server/cancellation-delivery';
import {
  BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY,
  BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY
} from '../../packages/modules/booking/src/server/price-adjustment-delivery';
import {
  BOOKING_REFUND_NOTICE_HANDLER_KEY,
  BOOKING_REFUND_REVIEW_HANDLER_KEY
} from '../../packages/modules/booking/src/server/cancellation-refund-review';
import { BOOKING_COMMUNICATION_HANDLER_KEYS } from '../../packages/modules/booking/src/server/communication-delivery';
import { readBookingConfiguration } from '../../packages/modules/booking/src/server/configuration';
import type {
  BookingPublicReservationResumeResolution,
  BookingPublicReservationResumeService,
  BookingRepository,
  BookingResult
} from '../../packages/modules/booking/src/server/contracts';
import type {
  BookingPublicReservationResumeCarrier,
  BookingPublicReservationResumeReview
} from '../../packages/modules/booking/src/server/public-reservation-resume';
import {
  bookingAbuseProtection,
  bookingContribution,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingContributionConfiguration,
  type BookingContributionOptions,
  type BookingServices
} from '../../packages/modules/booking/src/server/contribution';
import { BOOKING_PAYMENT_PROVISIONING_HANDLER_KEY } from '../../packages/modules/booking/src/server/payment-provisioning-delivery';
import { BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS } from '../../packages/modules/booking/src/server/scheduled-communication-delivery';

/** What the wrapped production factories received, captured by the mocks. */
const captured = vi.hoisted(() => ({
  adminRepositories: [] as unknown[],
  intakeRepositories: [] as unknown[],
  resumeRepositories: [] as unknown[],
  preparationRepositories: [] as unknown[],
  cancellationOptions: [] as Record<string, unknown>[],
  resumeFactory: undefined as (() => unknown) | undefined
}));

vi.mock(
  '../../packages/modules/booking/src/server/service',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/booking/src/server/service')
      >();
    return {
      ...actual,
      createBookingAdminService: (
        options: Parameters<typeof actual.createBookingAdminService>[0]
      ) => {
        captured.adminRepositories.push(options.repository);
        return actual.createBookingAdminService(options);
      },
      createBookingReservationIntakeService: (
        options: Parameters<
          typeof actual.createBookingReservationIntakeService
        >[0]
      ) => {
        captured.intakeRepositories.push(options.repository);
        return actual.createBookingReservationIntakeService(options);
      },
      createBookingPublicReservationResumeService: (
        options: Parameters<
          typeof actual.createBookingPublicReservationResumeService
        >[0]
      ) => {
        captured.resumeRepositories.push(options.repository);
        if (captured.resumeFactory) {
          return captured.resumeFactory() as ReturnType<
            typeof actual.createBookingPublicReservationResumeService
          >;
        }
        return actual.createBookingPublicReservationResumeService(options);
      },
      createBookingPublicReservationPreparationService: (
        options: Parameters<
          typeof actual.createBookingPublicReservationPreparationService
        >[0]
      ) => {
        captured.preparationRepositories.push(options.repository);
        return actual.createBookingPublicReservationPreparationService(options);
      }
    };
  }
);

vi.mock(
  '../../packages/modules/booking/src/server/cancellation-requests',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/booking/src/server/cancellation-requests')
      >();
    return {
      ...actual,
      createBookingCancellationService: (
        options: Parameters<typeof actual.createBookingCancellationService>[0]
      ) => {
        captured.cancellationOptions.push(
          options as unknown as Record<string, unknown>
        );
        return actual.createBookingCancellationService(options);
      }
    };
  }
);

const site = {
  id: 'booking-test',
  name: 'Booking test',
  organization: {
    name: 'Booking test',
    countryCode: 'GB',
    logo: { path: '/logo.svg', width: 32, height: 32 },
    contactType: 'organisation'
  },
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      },
      {
        code: 'pl',
        englishName: 'Polish',
        nativeName: 'Polski',
        direction: 'ltr',
        ogLocale: 'pl_PL',
        status: 'active',
        sortOrder: 2
      }
    ]
  },
  agent: {
    serverName: 'booking-test',
    apiName: 'Booking test',
    toolPrefix: 'test',
    resourceScheme: 'test',
    appPasswordHeader: 'X-Test-App-Password'
  },
  auth: { cookiePrefix: 'test', editModeCookie: 'test-edit' },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

/** Distinct key material per claimed domain, generated once per test run. */
const keys = {
  intake: randomBytes(32).toString('base64url'),
  protocol: randomBytes(32).toString('base64url'),
  csrf: randomBytes(32).toString('base64url'),
  resume: randomBytes(32).toString('base64url')
};

function bookingEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    BOOKING_LEGAL_HOLD_REASON_CODE: 'legal-hold',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'intake',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'intake', key: keys.intake }
    ]),
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT: 'ops@example.test',
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.test',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    ...overrides
  };
}

function publicEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return bookingEnvironment({
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'test-policy-v1',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID: 'resource-1',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'system-1',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '600',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-01-01',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-01-01',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en',
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: keys.protocol,
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'csrf',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'csrf', key: keys.csrf }
    ]),
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'resume',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'resume', key: keys.resume }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    ORIGIN: 'https://example.test',
    ...overrides
  });
}

const defaultPolicySource: PaymentCollectionPolicySource = Object.freeze({
  readCollectionPolicy: () => ({
    method: 'hosted-online' as const,
    policyId: 'test-hosted-online',
    policyVersion: 1,
    paymentHoldDurationSeconds: 1_800
  }),
  readCheckoutOrigins: () => ['https://checkout.stripe.com']
});

interface PortOptions {
  readonly publicReservation?: boolean;
  readonly payments?: boolean;
  readonly hosted?: boolean;
  readonly policySource?: PaymentCollectionPolicySource;
}

/** A stub port value; these paths validate only the members named here. */
function portStub<TContract>(
  capability: CapabilityContract<TContract>,
  value: Record<string, unknown>
): CapabilityProvider<TContract> {
  return provide(capability, value as unknown as TContract);
}

function portContributions(options: PortOptions = {}): SiteContribution[] {
  const ports: CapabilityProvider[] = [
    portStub(outboundCommunicationTimelineCapability, {
      recordAccepted: vi.fn()
    })
  ];
  if (options.publicReservation) {
    ports.push(
      portStub(partyDirectoryCapability, { upsertBySourceKey: vi.fn() }),
      portStub(legalReceiptCapability, { recordReceipt: vi.fn() }),
      portStub(publicProtocolAbuseProofCapability, {
        issueChallenge: vi.fn(),
        verifyProof: vi.fn()
      })
    );
  }
  if (options.payments) {
    ports.push(
      portStub(paymentObligationProvisioningCapability, { provision: vi.fn() }),
      portStub(paymentCollectionStopCapability, { stopCollection: vi.fn() }),
      portStub(paymentCancellationInspectionCapability, {
        inspectCancellation: vi.fn()
      }),
      portStub(paymentPriceAdjustmentCapability, {
        applyPriceAdjustment: vi.fn(),
        advanceRefunds: vi.fn()
      }),
      portStub(paymentRefundSettlementCapability, {
        listUnconfirmedRefunds: vi.fn(),
        checkRefund: vi.fn(),
        settleAbsentRefund: vi.fn()
      })
    );
  }
  if (options.payments && options.hosted) {
    ports.push(
      portStub(paymentCollectionCapabilityV2, {
        initiateCollection: vi.fn()
      }),
      portStub(paymentCollectionResolutionCapability, {
        resolveCollection: vi.fn()
      }),
      portStub(paymentCancellationCompletionCapability, {
        completeCancellation: vi.fn()
      }),
      provide(
        paymentCollectionPolicyCapability,
        options.policySource ?? defaultPolicySource
      )
    );
  }
  return [
    defineContribution({
      id: 'test.ports',
      provides: ports.map((port) => port.capability),
      bind: () => ({ ports })
    })
  ];
}

function stubDatabase(): { transaction: () => void; select: () => void } {
  return { transaction: vi.fn(), select: vi.fn() };
}

interface ComposeOptions extends PortOptions {
  readonly environment?: Record<string, string | undefined>;
  readonly database?: () => unknown;
  readonly operationRegistry?: () => ServerOperationRegistry;
}

interface Composed {
  readonly contribution: SiteContribution<
    BookingContributionConfiguration,
    BookingServices
  >;
  readonly composition: SiteComposition;
}

function composeBooking(
  contributionOptions: BookingContributionOptions | undefined,
  options: ComposeOptions = {}
): Composed {
  const contribution = bookingContribution(contributionOptions);
  const environment = options.environment ?? bookingEnvironment();
  const composition = composeSite({
    site,
    registry: { hasModule: () => true },
    database: options.database ?? (() => stubDatabase()),
    contributions: [contribution, ...portContributions(options)],
    environment: () => environment,
    ...(options.operationRegistry
      ? { operationRegistry: options.operationRegistry }
      : {})
  });
  return { contribution, composition };
}

function guestFlowOf(services: BookingServices) {
  const guestFlow = services.publicReservation;
  if (!guestFlow)
    throw new Error('the contribution did not compose the guest flow');
  return guestFlow;
}

function paymentsOf(services: BookingServices) {
  const payments = services.payments;
  if (!payments) throw new Error('the contribution did not compose payments');
  return payments;
}

function operationOf(composition: SiteComposition, id: string) {
  const registration = composition.operations.find(
    (operation) => operation.id === id
  );
  if (!registration) throw new Error(`the composition did not register ${id}`);
  return registration;
}

/**
 * The storage probes in the order the Booking configuration probe and its
 * dispatch probe visit them, rendered by the dialect a MySQL database would
 * use so no test opens a connection.
 */
const bookingStorageProbes = [
  'select 1 from `booking_resources` limit 1',
  'select 1 from `booking_availability_blocks` limit 1',
  'select 1 from `booking_pricing_plans` limit 1',
  'select 1 from `booking_pricing_rules` limit 1',
  'select 1 from `booking_command_receipts` limit 1',
  'select 1 from `booking_quotes` limit 1',
  'select 1 from `booking_holds` limit 1',
  'select 1 from `booking_reservations` limit 1',
  'select 1 from `booking_reservation_adjustments` limit 1',
  'select 1 from `booking_reservation_policies` limit 1',
  'select 1 from `booking_reservation_intakes` limit 1',
  'select 1 from `booking_reservation_guest_snapshots` limit 1',
  'select 1 from `booking_reservation_special_wishes` limit 1',
  'select 1 from `booking_reservation_legal_receipt_snapshots` limit 1',
  'select 1 from `booking_privacy_actions` limit 1',
  'select 1 from `booking_privacy_action_blockers` limit 1',
  'select 1 from `booking_party_legal_hold_states` limit 1',
  'select 1 from `booking_reservation_retained_legal_evidence` limit 1',
  'select 1 from `booking_public_reservation_completion_proofs` limit 1',
  'select 1 from `booking_public_reservation_resume_flows` limit 1',
  'select 1 from `booking_payment_holds` limit 1',
  'select 1 from `booking_payment_schedules` limit 1',
  'select 1 from `booking_payment_schedule_items` limit 1',
  'select 1 from `booking_payment_settlement_receipts` limit 1',
  'select 1 from `booking_payment_reconciliation_cases` limit 1',
  'select 1 from `booking_cancellation_requests` limit 1',
  'select 1 from `booking_communication_dispatches` limit 1'
];

function probeSql(query: SQL): string {
  return new MySqlDialect().sqlToQuery(query).sql;
}

async function storageHealth(composition: SiteComposition, moduleId: string) {
  const runtime = composition.runtimes.find(
    (candidate) => candidate.moduleId === moduleId
  );
  const health = runtime?.health;
  if (!health) throw new Error(`The composition has no ${moduleId} runtime.`);
  return health();
}

const token = Object.freeze({ keyId: 'resume', hash: 'a'.repeat(64) });

function reviewFor(
  nextAction: BookingPublicReservationResumeReview['nextAction']
): BookingPublicReservationResumeReview {
  return {
    state: 'active',
    expiresAt: '2026-12-31T00:00:00.000Z',
    locale: 'en',
    nextAction,
    stay: {
      arrival: '2026-12-20',
      departure: '2026-12-22',
      adults: 2,
      children: 0,
      pets: 0
    },
    quote: {
      currency: 'PLN',
      accommodationTotalMinor: 1_000,
      mandatoryFeesTotalMinor: 0,
      discountTotalMinor: 0,
      grandTotalMinor: 1_000
    }
  };
}

/** The guard reads only data.review.nextAction; the rest stays unread. */
function resolution(
  nextAction: BookingPublicReservationResumeReview['nextAction']
): BookingResult<BookingPublicReservationResumeResolution> {
  return {
    ok: true,
    status: 200,
    replayed: false,
    data: { review: reviewFor(nextAction) }
  } as unknown as BookingResult<BookingPublicReservationResumeResolution>;
}

/** Only the two resolve methods are exercised by the confirm-only guard. */
function fakeResume(
  nextAction: BookingPublicReservationResumeReview['nextAction']
): BookingPublicReservationResumeService {
  const result = resolution(nextAction);
  return {
    preparePublicReservationResume: vi.fn(),
    resolvePublicReservationResume: vi.fn(async () => result),
    resolvePublicReservationResumeCarrier: vi.fn(async () => result),
    recoverPublicReservationResumeCompletion: vi.fn(),
    verifyPublicReservationResumeHandoff: vi.fn(),
    revokePublicReservationResume: vi.fn(),
    materializeExpiredPublicReservationResumes: vi.fn(),
    pruneTerminalPublicReservationResumes: vi.fn()
  } as unknown as BookingPublicReservationResumeService;
}

const notFound = Object.freeze({
  ok: false,
  status: 404,
  code: 'not-found',
  message: 'Booking record was not found.'
});

afterEach(() => {
  captured.adminRepositories.length = 0;
  captured.intakeRepositories.length = 0;
  captured.resumeRepositories.length = 0;
  captured.preparationRepositories.length = 0;
  captured.cancellationOptions.length = 0;
  captured.resumeFactory = undefined;
});

describe('Booking contribution declarations', () => {
  it('declares the base surface with no options', () => {
    const contribution = bookingContribution();
    expect(contribution.id).toBe('@carlinacms/module-booking');
    expect(contribution.moduleId).toBe('booking');
    expect(contribution.provides?.map((capability) => capability.id)).toEqual([
      availabilityConstraintConsumerCapability.id,
      availabilityPublicationSourceCapability.id
    ]);
    expect(contribution.adds?.map((collection) => collection.id)).toEqual([
      dataSubjectRetentionParticipantCollection.id,
      durableWorkHandlerCollection.id
    ]);
    expect(
      contribution.requires?.map((requirement) => [
        requirement.capability.id,
        requirement.required
      ])
    ).toEqual([[outboundCommunicationTimelineCapability.id, true]]);
  });

  it('adds the CRM, Consent and abuse-proof requirements for the guest flow', () => {
    const contribution = bookingContribution({ publicReservation: true });
    expect(
      contribution.requires?.map((requirement) => [
        requirement.capability.id,
        requirement.required
      ])
    ).toEqual([
      [outboundCommunicationTimelineCapability.id, true],
      [partyDirectoryCapability.id, true],
      [legalReceiptCapability.id, true],
      [publicProtocolAbuseProofCapability.id, true]
    ]);
  });

  it('declares the settlement consumer and payment ports with payments', () => {
    const contribution = bookingContribution({ payments: true });
    expect(contribution.provides?.map((capability) => capability.id)).toEqual([
      availabilityConstraintConsumerCapability.id,
      availabilityPublicationSourceCapability.id,
      paymentSettlementConsumerCapability.id
    ]);
    expect(
      contribution.requires?.map((requirement) => [
        requirement.capability.id,
        requirement.required
      ])
    ).toEqual([
      [outboundCommunicationTimelineCapability.id, true],
      [paymentObligationProvisioningCapability.id, true],
      [paymentCollectionStopCapability.id, true],
      [paymentCancellationInspectionCapability.id, true],
      [paymentPriceAdjustmentCapability.id, true],
      [paymentRefundSettlementCapability.id, true],
      [paymentCollectionCapabilityV2.id, false],
      [paymentCollectionResolutionCapability.id, false],
      [paymentCancellationCompletionCapability.id, false],
      [paymentCollectionPolicyCapability.id, false]
    ]);
  });

  it('declares both surfaces together', () => {
    const contribution = bookingContribution({
      publicReservation: true,
      payments: true
    });
    expect(contribution.requires).toHaveLength(13);
    expect(contribution.provides).toHaveLength(3);
  });
});

describe('Booking contribution composition', () => {
  it('composes without binding or reading the environment', () => {
    const environment = vi.fn(() => bookingEnvironment());
    const database = vi.fn(() => stubDatabase());
    const contribution = bookingContribution();
    const composition = composeSite({
      site,
      registry: { hasModule: () => true },
      database,
      contributions: [contribution, ...portContributions()],
      environment
    });

    expect(environment).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
    expect(captured.adminRepositories).toEqual([]);
    expect(composition.operations.map((operation) => operation.id)).toEqual(
      expect.arrayContaining([
        'booking.communication.status.list',
        'booking.public-reservation.submit',
        'booking.public-reservation.offer',
        'booking.public-reservation.confirm',
        'booking.public-reservation.payment',
        'booking.public-reservation.prepare-payment-details'
      ])
    );
    expect(composition.runtimes.map((runtime) => runtime.moduleId)).toEqual([
      'booking',
      'booking-storage'
    ]);
    expect(
      composition.adminScreens.map((screen) => screen.contribution)
    ).toEqual(['booking.admin.reservations.screen']);
    expect(Object.isFrozen(composition.operations)).toBe(true);
  });

  it('probes every Booking schema table through its storage runtime', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(
      async () => undefined
    );
    const { composition } = composeBooking(undefined, {
      database: () => ({ execute })
    });

    await expect(
      storageHealth(composition, 'booking-storage')
    ).resolves.toEqual([
      {
        id: 'booking.health.storage',
        status: 'ok',
        summary: 'Booking storage is available.'
      }
    ]);
    expect(execute.mock.calls.map(([query]) => probeSql(query))).toEqual(
      bookingStorageProbes
    );
  });

  it('stops the Booking probe at the first missing table', async () => {
    const failing = bookingStorageProbes[14];
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(async (query) => {
      if (probeSql(query) === failing) {
        throw new Error('booking_privacy_actions is missing');
      }
      return undefined;
    });
    const { composition } = composeBooking(undefined, {
      database: () => ({ execute })
    });

    const contributions = await storageHealth(composition, 'booking-storage');
    expect(contributions).toEqual([
      {
        id: 'booking.health.storage',
        status: 'error',
        summary: 'Booking storage is unavailable.'
      }
    ]);
    expect(execute.mock.calls.map(([query]) => probeSql(query))).toEqual(
      bookingStorageProbes.slice(0, 15)
    );
    expect(JSON.stringify(contributions)).not.toContain(
      'booking_privacy_actions'
    );
  });

  it('claims the Booking key domains while configuring', () => {
    const rival = defineContribution({
      id: 'test.rival',
      configure: (context) => {
        context.claimKeys('booking.intake-evidence', [
          Buffer.from(keys.intake, 'base64url')
        ]);
        return undefined;
      },
      bind: () => ({})
    });
    const composition = composeSite({
      site,
      registry: { hasModule: () => true },
      database: () => stubDatabase(),
      contributions: [bookingContribution(), rival, ...portContributions()],
      environment: () => bookingEnvironment()
    });
    expect(
      composition.readiness().configuration.map((issue) => issue.message)
    ).toEqual([
      'Key domain "booking.intake-evidence" is already claimed by "@carlinacms/module-booking".'
    ]);
  });

  it('keeps the guest resume cookie strict until hosted collection is provided', () => {
    const strict = composeBooking(
      { publicReservation: true },
      { publicReservation: true, environment: publicEnvironment() }
    );
    const strictServices = strict.composition.services(strict.contribution);
    expect(
      guestFlowOf(strictServices).configuration.publicResume.cookie.sameSite
    ).toBe('strict');

    const stopped = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        environment: publicEnvironment()
      }
    );
    expect(
      guestFlowOf(stopped.composition.services(stopped.contribution))
        .configuration.publicResume.cookie.sameSite
    ).toBe('strict');

    const lax = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        hosted: true,
        environment: publicEnvironment()
      }
    );
    const laxServices = lax.composition.services(lax.contribution);
    expect(
      guestFlowOf(laxServices).configuration.publicResume.cookie.sameSite
    ).toBe('lax');
  });

  it('enables staff cancellation only with payments and the exact flag', () => {
    const offFlag = composeBooking(
      { payments: true },
      { payments: true, environment: bookingEnvironment() }
    );
    expect(
      paymentsOf(offFlag.composition.services(offFlag.contribution))
        .staffCancellation
    ).toBeUndefined();

    const upperCase = composeBooking(
      { payments: true },
      {
        payments: true,
        environment: bookingEnvironment({
          BOOKING_STAFF_CANCELLATION_ENABLED: 'TRUE'
        })
      }
    );
    expect(
      paymentsOf(upperCase.composition.services(upperCase.contribution))
        .staffCancellation
    ).toBeUndefined();

    const enabled = composeBooking(
      { payments: true },
      {
        payments: true,
        environment: bookingEnvironment({
          BOOKING_STAFF_CANCELLATION_ENABLED: 'true'
        })
      }
    );
    const binding = paymentsOf(
      enabled.composition.services(enabled.contribution)
    ).staffCancellation;
    expect(binding && Object.keys(binding)).toEqual([
      'preview',
      'request',
      'read'
    ]);
  });
});

describe('Booking contribution bind', () => {
  it('passes one decorated repository to every service', () => {
    const decorated = { readResource: vi.fn() } as unknown as BookingRepository;
    const decorateRepository = vi.fn(() => decorated);
    const { contribution, composition } = composeBooking(
      { publicReservation: true, decorateRepository },
      { publicReservation: true, environment: publicEnvironment() }
    );
    const services = composition.services(contribution);

    expect(decorateRepository).toHaveBeenCalledTimes(1);
    expect(services.repository).toBe(decorated);
    expect(captured.adminRepositories).toEqual([decorated]);
    expect(captured.intakeRepositories).toEqual([decorated]);

    guestFlowOf(services).runtime();
    expect(captured.resumeRepositories).toEqual([decorated]);
    expect(captured.preparationRepositories).toEqual([decorated]);
  });

  it('exposes the communication settings Booking read', () => {
    const environment = bookingEnvironment();
    const { contribution, composition } = composeBooking(undefined, {
      environment
    });
    const services = composition.services(contribution);
    expect(services.communication).toEqual(
      readBookingConfiguration(environment).communication
    );
    expect(services.communication).toEqual({
      internalRecipient: 'ops@example.test',
      internalLocale: 'en',
      messageIdDomain: 'example.test',
      retentionDays: 30
    });
  });

  it('adds the retention participant and the worker registries in order', () => {
    const { contribution, composition } = composeBooking(
      {
        payments: true,
        scheduledCommunication: { isPolicyEnabled: vi.fn() }
      },
      { payments: true }
    );
    composition.services(contribution);

    expect(
      composition.collect(dataSubjectRetentionParticipantCollection)
    ).toHaveLength(1);
    const registries = composition.collect(durableWorkHandlerCollection);
    expect(registries.map((registry) => Object.keys(registry))).toEqual([
      [...BOOKING_COMMUNICATION_HANDLER_KEYS],
      [...BOOKING_SCHEDULED_COMMUNICATION_HANDLER_KEYS],
      [BOOKING_CANCELLATION_HANDLER_KEY],
      [
        BOOKING_PRICE_ADJUSTMENT_HANDLER_KEY,
        BOOKING_PRICE_REFUND_NOTICE_HANDLER_KEY
      ],
      [BOOKING_PAYMENT_PROVISIONING_HANDLER_KEY]
    ]);
  });

  it('provides the settlement consumer with payments', () => {
    const { contribution, composition } = composeBooking(
      { payments: true },
      { payments: true }
    );
    const services = composition.services(contribution);
    const consumer = composition.container.resolve(
      paymentSettlementConsumerCapability
    );
    expect(typeof consumer.consumeSettlement).toBe('function');
    expect(
      typeof paymentsOf(services).settlementConsumer.consumeSettlement
    ).toBe('function');
  });

  it('adds collection resolution only with hosted collection', () => {
    const hosted = composeBooking(
      { payments: true },
      { payments: true, hosted: true }
    );
    hosted.composition.services(hosted.contribution);
    expect(Object.keys(captured.cancellationOptions[0])).toEqual([
      'database',
      'communication',
      'priceAdjustments',
      'collectionStop',
      'collectionResolution',
      'cancellationCompletion',
      'refundReview'
    ]);
    expect(
      hosted.composition
        .collect(durableWorkHandlerCollection)
        .flatMap((registry) => Object.keys(registry))
    ).toEqual(
      expect.arrayContaining([
        BOOKING_REFUND_REVIEW_HANDLER_KEY,
        BOOKING_REFUND_NOTICE_HANDLER_KEY
      ])
    );

    captured.cancellationOptions.length = 0;
    const stopped = composeBooking({ payments: true }, { payments: true });
    stopped.composition.services(stopped.contribution);
    expect(Object.keys(captured.cancellationOptions[0])).toEqual([
      'database',
      'communication',
      'priceAdjustments',
      'collectionStop'
    ]);
  });
});

describe('Booking contribution runtime', () => {
  it('selects the legal-document policy per locale and caches each runtime', () => {
    const { contribution, composition } = composeBooking(
      { publicReservation: true },
      {
        publicReservation: true,
        environment: publicEnvironment({
          BOOKING_PUBLIC_RESERVATION_LOCALES: 'en,pl'
        })
      }
    );
    const guestFlow = guestFlowOf(composition.services(contribution));
    const base = guestFlow.runtime();
    expect(base.configuration.policy).toBe(guestFlow.configuration.policy);
    expect(guestFlow.runtime()).toBe(base);

    const polish = guestFlow.runtime('pl');
    expect(
      polish.configuration.policy.requiredLegalDocuments.map(
        (document) => document.locale
      )
    ).toEqual(['pl', 'pl']);
    expect(guestFlow.runtime('pl')).toBe(polish);
    expect(() => guestFlow.runtime('fr')).toThrow(
      'Booking public reservation locale is not configured.'
    );
  });

  it('resolves the guest runtime and abuse protection for routes and refuses without the guest flow', () => {
    const { contribution, composition } = composeBooking(
      { publicReservation: true },
      {
        publicReservation: true,
        environment: publicEnvironment({
          BOOKING_PUBLIC_RESERVATION_LOCALES: 'en,pl'
        })
      }
    );
    const services = composition.services(contribution);
    const guestFlow = guestFlowOf(services);
    expect(bookingPublicReservationRuntime(services)).toBe(guestFlow.runtime());
    expect(bookingPublicReservationRuntime(services, 'pl')).toBe(
      guestFlow.runtime('pl')
    );
    expect(bookingAbuseProtection(services)).toBe(guestFlow.abuse);

    const withoutGuestFlow = composeBooking(undefined);
    expect(() =>
      bookingPublicReservationRuntime(
        withoutGuestFlow.composition.services(withoutGuestFlow.contribution)
      )
    ).toThrow('Booking is listed without its public reservation flow.');
    expect(() =>
      bookingAbuseProtection(
        withoutGuestFlow.composition.services(withoutGuestFlow.contribution)
      )
    ).toThrow('Booking is listed without its public reservation flow.');
  });

  it('resolves the payment repository for routes and refuses without payments', () => {
    const { contribution, composition } = composeBooking(
      { payments: true },
      { payments: true, environment: bookingEnvironment() }
    );
    const services = composition.services(contribution);
    expect(bookingPaymentRepository(services)).toBe(
      paymentsOf(services).repository
    );

    const withoutPayments = composeBooking(undefined);
    expect(() =>
      bookingPaymentRepository(
        withoutPayments.composition.services(withoutPayments.contribution)
      )
    ).toThrow('Booking is listed without payments.');
  });

  it('shares the base runtime across every locale the base policy serves', () => {
    const { contribution, composition } = composeBooking(
      { publicReservation: true },
      { publicReservation: true, environment: publicEnvironment() }
    );
    const guestFlow = guestFlowOf(composition.services(contribution));
    const base = guestFlow.runtime();
    // Without a locale list any guest-supplied locale gets the base policy,
    // and must not add a runtime of its own.
    expect(guestFlow.runtime('de')).toBe(base);
    expect(guestFlow.runtime('xx-unlisted')).toBe(base);

    const listed = composeBooking(
      { publicReservation: true },
      {
        publicReservation: true,
        environment: publicEnvironment({
          BOOKING_PUBLIC_RESERVATION_LOCALES: 'en,pl'
        })
      }
    );
    const listedFlow = guestFlowOf(
      listed.composition.services(listed.contribution)
    );
    // The legal documents' own locale is the base runtime too.
    expect(listedFlow.runtime('en')).toBe(listedFlow.runtime());
  });

  it('composes the payment steps only with payments and hosted collection', () => {
    const guestOnly = composeBooking(
      { publicReservation: true },
      { publicReservation: true, environment: publicEnvironment() }
    );
    const guestRuntime = guestFlowOf(
      guestOnly.composition.services(guestOnly.contribution)
    ).runtime();
    expect(guestRuntime.payment).toBeUndefined();

    const stopped = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        environment: publicEnvironment()
      }
    );
    expect(
      guestFlowOf(stopped.composition.services(stopped.contribution)).runtime()
        .payment
    ).toBeUndefined();

    const hosted = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        hosted: true,
        environment: publicEnvironment()
      }
    );
    const payment = guestFlowOf(
      hosted.composition.services(hosted.contribution)
    ).runtime().payment;
    expect(payment?.binding.submitter).toBeDefined();
    expect(payment?.detailsBinding.policy.policyVersion).toBe('test-policy-v1');
    expect(payment?.coordinator).toBeDefined();
    expect(payment?.collectionSelection).toMatchObject({
      method: 'hosted-online',
      policyId: 'test-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds: 1_800
    });
  });

  it('leaves the collection selection undefined when the provider has none', () => {
    const { contribution, composition } = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        hosted: true,
        environment: publicEnvironment(),
        policySource: Object.freeze({
          readCollectionPolicy: () => undefined,
          readCheckoutOrigins: () => []
        })
      }
    );
    const payment = guestFlowOf(composition.services(contribution)).runtime()
      .payment;
    expect(payment).toBeDefined();
    expect(payment?.collectionSelection).toBeUndefined();
  });
});

describe('Booking contribution confirm-only guest flow', () => {
  it('refuses a payment continuation without hosted collection', async () => {
    for (const nextAction of [
      'provide-payment-details',
      'begin-payment'
    ] as const) {
      captured.resumeFactory = () => fakeResume(nextAction);
      const { contribution, composition } = composeBooking(
        { publicReservation: true },
        { publicReservation: true, environment: publicEnvironment() }
      );
      const resume = guestFlowOf(composition.services(contribution)).runtime()
        .resume;
      await expect(
        resume.resolvePublicReservationResume(token, 'en')
      ).resolves.toEqual(notFound);
      await expect(
        // The fake resume service ignores its arguments; only the guard runs.
        resume.resolvePublicReservationResumeCarrier(
          token as unknown as BookingPublicReservationResumeCarrier,
          'en'
        )
      ).resolves.toEqual(notFound);
    }

    captured.resumeFactory = () => fakeResume('confirm');
    const confirmed = composeBooking(
      { publicReservation: true },
      { publicReservation: true, environment: publicEnvironment() }
    );
    const resume = guestFlowOf(
      confirmed.composition.services(confirmed.contribution)
    ).runtime().resume;
    await expect(
      resume.resolvePublicReservationResume(token, 'en')
    ).resolves.toEqual(resolution('confirm'));
  });

  it('passes every continuation through when hosted collection is composed', async () => {
    for (const nextAction of [
      'confirm',
      'provide-payment-details',
      'begin-payment'
    ] as const) {
      captured.resumeFactory = () => fakeResume(nextAction);
      const { contribution, composition } = composeBooking(
        { publicReservation: true, payments: true },
        {
          publicReservation: true,
          payments: true,
          hosted: true,
          environment: publicEnvironment()
        }
      );
      const resume = guestFlowOf(composition.services(contribution)).runtime()
        .resume;
      await expect(
        resume.resolvePublicReservationResume(token, 'en')
      ).resolves.toEqual(resolution(nextAction));
    }
  });
});

describe('Booking contribution operations', () => {
  it('resolves the public binding for a valid locale entry', async () => {
    const { composition } = composeBooking(
      { publicReservation: true },
      {
        publicReservation: true,
        environment: publicEnvironment({
          BOOKING_PUBLIC_RESERVATION_LOCALES: 'en,pl'
        })
      }
    );
    const operation = operationOf(
      composition,
      'booking.public-reservation.submit'
    );
    const context = createGuardedPublicProtocolContext(
      'booking.public-reservation.submit',
      '127.0.0.1',
      'idempotency-1',
      'booking.correlation',
      '2026-12-01T00:00:00.000Z'
    );
    // The resolved binding parses the form, so the locale entry reaches the
    // policy and the missing arrival is reported against it.
    await expect(
      operation.handler({ entries: [{ name: 'locale', value: 'pl' }] }, context)
    ).resolves.toEqual({ ok: false, fields: { arrival: 'required' } });
  });

  it('leaves the public operations inert without the guest flow', async () => {
    const { composition } = composeBooking(undefined, {});
    const operation = operationOf(
      composition,
      'booking.public-reservation.submit'
    );
    const context = createGuardedPublicProtocolContext(
      'booking.public-reservation.submit',
      '127.0.0.1',
      'idempotency-1',
      'booking.correlation',
      '2026-12-01T00:00:00.000Z'
    );
    await expect(
      operation.handler({ entries: [{ name: 'locale', value: 'pl' }] }, context)
    ).resolves.toEqual({ ok: false });
  });

  it('exposes the payment binding only with hosted collection', () => {
    const stopped = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        environment: publicEnvironment()
      }
    );
    expect(
      guestFlowOf(stopped.composition.services(stopped.contribution)).runtime()
        .payment?.binding
    ).toBeUndefined();

    const hosted = composeBooking(
      { publicReservation: true, payments: true },
      {
        publicReservation: true,
        payments: true,
        hosted: true,
        environment: publicEnvironment()
      }
    );
    expect(
      guestFlowOf(hosted.composition.services(hosted.contribution)).runtime()
        .payment?.binding.submitter
    ).toBeDefined();
  });
});

describe('Booking contribution reservation screen', () => {
  function registry(): ServerOperationRegistry {
    const invoke = vi.fn(async (id: string) => {
      if (id === 'booking.reservation.list') {
        return { ok: true, status: 200, replayed: false, data: [] };
      }
      return { ok: true, available: false, value: [] };
    });
    return { invoke } as unknown as ServerOperationRegistry;
  }

  function event() {
    return {
      locals: {
        user: { id: 'admin-1', role: 'admin' },
        session: { id: 'session-1' }
      },
      getClientAddress: () => '127.0.0.1',
      url: new URL('https://example.test/admin/booking/reservations'),
      setHeaders: vi.fn()
    };
  }

  it('merges the communication delivery into the reservations data', async () => {
    const { composition } = composeBooking(undefined, {
      operationRegistry: registry
    });
    const screen = composition.adminScreens[0];
    const data = (await screen.load?.(event() as never)) as {
      readonly communicationDelivery: unknown;
    };
    expect(data.communicationDelivery).toEqual({
      items: [],
      unavailable: true
    });
  });

  it('registers the stay actions and, with payments, the cancellation and refund actions', () => {
    const guestOnly = composeBooking(undefined, {});
    expect(
      Object.keys(guestOnly.composition.adminScreens[0].actions ?? {})
    ).toEqual(['checkIn', 'complete', 'previewPrice', 'adjustPrice']);

    const paying = composeBooking({ payments: true }, { payments: true });
    expect(
      Object.keys(paying.composition.adminScreens[0].actions ?? {})
    ).toEqual([
      'checkIn',
      'complete',
      'previewPrice',
      'adjustPrice',
      'previewCancellation',
      'cancelReservation',
      'checkRefund',
      'settleRefund'
    ]);
  });
});
