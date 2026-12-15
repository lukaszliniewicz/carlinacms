import { describe, expect, it } from 'vitest';
import type {
  LegalReceiptContract,
  LegalReceiptRequest,
  PartyDirectoryContract,
  UpsertPartyBySourceKeyRequest
} from '@carlinacms/core/private-domain-capabilities';
import {
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  type BookingPublicCommercialTerms,
  type BookingPublicReservationIntent,
  type BookingPublicReservationPolicy
} from '@carlinacms/module-booking/public';
import type {
  BookingPublicReservationPreparationService,
  BookingReservationIntakeDetail,
  BookingReservationIntakeService
} from '@carlinacms/module-booking/server/contracts';
import { issueBookingPublicReservationResumeCarrier } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  createBookingPublicReservationConfirmCoordinator,
  createBookingPublicReservationCoordinator,
  createBookingPublicReservationOfferCoordinator,
  createFixedBookingPublicReservationResourceResolver,
  isBookingPublicReservationTransientFailure,
  projectBookingPublicReservationResumeReview
} from '@carlinacms/module-booking/server/public-reservation-coordinator';

const receivedAt = '2026-08-26T12:00:00.000Z';
const correlationId = 'booking-public-correlation-1';
const proof = Object.freeze({
  id: '11111111-1111-4111-8111-111111111111',
  kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
});
const policy = Object.freeze({
  policyVersion: 'booking-public-v1',
  requiredLegalDocuments: Object.freeze([
    Object.freeze({
      requirementCode: 'terms' as const,
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-08-01',
      locale: 'pl',
      kind: 'acknowledged' as const
    }),
    Object.freeze({
      requirementCode: 'privacy' as const,
      documentCode: 'privacy-policy',
      versionLabel: '2026-08-01',
      locale: 'pl',
      kind: 'presented' as const
    })
  ])
}) satisfies BookingPublicReservationPolicy;

function intent(): BookingPublicReservationIntent {
  return {
    locale: 'pl',
    arrival: '2026-09-02',
    departure: '2026-09-06',
    adults: 2,
    children: 1,
    pets: 1,
    givenName: 'Anna',
    familyName: 'Kowalska',
    email: 'anna@example.test',
    phone: '+48123456789',
    address: {
      streetAddress: 'Pienińska 1',
      postalCode: '00-001',
      locality: 'Warsaw',
      region: 'mazowieckie',
      countryCode: 'PL'
    },
    specialWishes: 'Late arrival',
    legalDocuments: policy.requiredLegalDocuments.map((document) => ({
      ...document
    }))
  };
}

function intake(
  state: 'draft' | 'prepared' = 'draft',
  version = state === 'draft' ? 1 : 2,
  preparedPartyVersion = 4
): BookingReservationIntakeDetail {
  return {
    id: 'intake-public-1',
    resourceId: 'resource-public-1',
    holdId: 'hold-public-1',
    quoteId: 'quote-public-1',
    quoteSnapshotHash: 'a'.repeat(64),
    arrival: '2026-09-02',
    departure: '2026-09-06',
    state,
    privacyState: 'active',
    version,
    createdAt: receivedAt,
    updatedAt: receivedAt,
    ...(state === 'prepared'
      ? {
          preparedAt: receivedAt,
          partyId: 'party-public-1',
          partyVersion: preparedPartyVersion
        }
      : {})
  };
}

interface Harness {
  readonly trace: string[];
  readonly crmRequests: UpsertPartyBySourceKeyRequest[];
  readonly legalRequests: LegalReceiptRequest[];
  readonly prepareInputs: unknown[];
  readonly intakeRequests: unknown[];
  readonly confirmRequests: unknown[];
  readonly submitter: ReturnType<
    typeof createBookingPublicReservationCoordinator
  >;
}

function harness(
  options: {
    readonly progress?: 'draft' | 'prepared' | 'confirmed';
    readonly failAt?: string;
    readonly failOnceAt?: string;
    readonly throwAt?: string;
    readonly terminalAt?: string;
    readonly preparedPartyVersion?: number;
    readonly malformedAt?: string;
    readonly malformedResult?: unknown;
  } = {}
): Harness {
  const trace: string[] = [];
  const crmRequests: UpsertPartyBySourceKeyRequest[] = [];
  const legalRequests: LegalReceiptRequest[] = [];
  const prepareInputs: unknown[] = [];
  const intakeRequests: unknown[] = [];
  const confirmRequests: unknown[] = [];
  let failedOnce = false;
  const fails = (stage: string) => {
    if (options.failAt === stage) return true;
    if (options.failOnceAt === stage && !failedOnce) {
      failedOnce = true;
      return true;
    }
    return false;
  };
  const throws = (stage: string) => {
    if (options.throwAt === stage) throw new Error(`private ${stage} error`);
  };
  const malformed = (stage: string): unknown | undefined =>
    options.malformedAt === stage ? options.malformedResult : undefined;
  const partyDirectory: PartyDirectoryContract = {
    async resolveCanonicalParty() {
      throw new Error('not used');
    },
    async readPartySnapshot() {
      throw new Error('not used');
    },
    async findCandidates() {
      throw new Error('not used');
    },
    async upsertBySourceKey(request) {
      trace.push('crm');
      crmRequests.push(request);
      throws('crm');
      if (options.malformedAt === 'crm') return malformed('crm') as never;
      if (options.terminalAt === 'crm')
        return {
          ok: false,
          error: {
            code: 'conflict',
            retryable: false,
            correlationId: request.correlationId
          }
        };
      if (fails('crm'))
        return {
          ok: false,
          error: {
            code: 'unavailable',
            retryable: true,
            correlationId: request.correlationId
          }
        };
      return {
        ok: true,
        value: {
          outcome: 'unchanged',
          partyId: 'party-public-1',
          version: 4,
          source: request.source,
          sourceKey: request.sourceKey,
          correlationId: request.correlationId
        }
      };
    }
  };
  const preparation: BookingPublicReservationPreparationService = {
    async preparePublicReservation(input) {
      trace.push('prepare');
      prepareInputs.push(input);
      throws('prepare');
      if (options.malformedAt === 'prepare')
        return malformed('prepare') as never;
      if (options.terminalAt === 'prepare')
        return { ok: false, status: 409, code: 'conflict', message: 'private' };
      if (fails('prepare'))
        return {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: 'private'
        };
      if (options.progress === 'confirmed')
        return {
          ok: true,
          status: 200,
          replayed: true,
          data: {
            state: 'confirmed',
            confirmation: {
              reservation: {} as never,
              durableHandoffProof: proof
            }
          }
        };
      const state = options.progress === 'prepared' ? 'prepared' : 'draft';
      return {
        ok: true,
        status: 200,
        replayed: state === 'prepared',
        data: {
          state,
          intake: intake(
            state,
            state === 'draft' ? 1 : 2,
            options.preparedPartyVersion
          ),
          hold: {
            id: 'hold-public-1',
            version: 1,
            expiresAt: '2026-08-26T12:02:00.000Z'
          }
        }
      };
    }
  };
  const legalReceipts: LegalReceiptContract = {
    async recordReceipt(request) {
      trace.push(
        request.documentCode === 'terms-and-conditions' ? 'terms' : 'privacy'
      );
      legalRequests.push(request);
      throws(request.documentCode);
      const legalStage =
        request.documentCode === 'terms-and-conditions' ? 'terms' : 'privacy';
      if (options.malformedAt === legalStage)
        return malformed(legalStage) as never;
      if (options.terminalAt === legalStage)
        return {
          ok: false,
          error: {
            code: 'conflict',
            retryable: false,
            correlationId: request.correlationId
          }
        };
      if (fails(request.documentCode))
        return {
          ok: false,
          error: {
            code: 'unavailable',
            retryable: true,
            correlationId: request.correlationId
          }
        };
      return {
        ok: true,
        outcome: 'replayed',
        value: {
          receiptId: request.receiptId,
          subjectId: request.subjectId,
          partyId: request.partyId,
          documentCode: request.documentCode,
          versionLabel: request.versionLabel,
          locale: request.locale,
          contentHash:
            request.documentCode === 'terms-and-conditions'
              ? 'b'.repeat(64)
              : 'c'.repeat(64),
          kind: request.kind,
          channel: request.channel,
          requestId: request.requestId,
          occurredAt: request.occurredAt.toISOString(),
          recordedAt: receivedAt,
          correlationId: request.correlationId
        }
      };
    }
  };
  const intakeService: BookingReservationIntakeService = {
    async readReservationIntake() {
      throw new Error('not used');
    },
    async beginReservationIntake() {
      throw new Error('not used');
    },
    async prepareReservationIntake(request) {
      trace.push('intake');
      intakeRequests.push(request);
      throws('intake');
      if (options.malformedAt === 'intake') return malformed('intake') as never;
      if (options.terminalAt === 'intake')
        return { ok: false, status: 409, code: 'conflict', message: 'private' };
      if (fails('intake'))
        return {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: 'private'
        };
      return {
        ok: true,
        status: 200,
        replayed: false,
        data: intake('prepared')
      };
    },
    async confirmReservation() {
      throw new Error('not used');
    },
    async confirmPublicReservation(request) {
      trace.push('confirm');
      confirmRequests.push(request);
      throws('confirm');
      if (options.malformedAt === 'confirm')
        return malformed('confirm') as never;
      if (options.terminalAt === 'confirm')
        return { ok: false, status: 409, code: 'conflict', message: 'private' };
      if (fails('confirm'))
        return {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: 'private'
        };
      return {
        ok: true,
        status: 201,
        replayed: false,
        data: { reservation: {} as never, durableHandoffProof: proof }
      };
    },
    async verifyPublicReservationHandoff() {
      return false;
    }
  };
  return {
    trace,
    crmRequests,
    legalRequests,
    prepareInputs,
    intakeRequests,
    confirmRequests,
    submitter: createBookingPublicReservationCoordinator({
      policy,
      resourceResolver: Object.freeze({
        resolveResourceId() {
          throws('resource');
          return 'resource-public-1';
        }
      }),
      partyDirectory,
      legalReceipts,
      preparation,
      intake: intakeService,
      systemActor: {
        surface: 'system',
        systemActorId: 'booking-public-coordinator-v1'
      }
    })
  };
}

function context(idempotencyKey: string) {
  return { correlationId, idempotencyKey, receivedAt };
}

describe('Booking public reservation coordinator', () => {
  it('orders Booking preparation, CRM, legal evidence, intake, and atomic completion with stable non-browser identities', async () => {
    const current = harness();
    const first = await current.submitter.submit(
      intent(),
      context('browser-token-one')
    );
    const second = await current.submitter.submit(
      intent(),
      context('browser-token-two')
    );
    expect(first).toEqual({
      ok: true,
      data: { code: 'reservation_confirmed', durableHandoffProof: proof }
    });
    expect(second).toEqual(first);
    expect(current.trace).toEqual([
      'prepare',
      'crm',
      'terms',
      'privacy',
      'intake',
      'confirm',
      'prepare',
      'crm',
      'terms',
      'privacy',
      'intake',
      'confirm'
    ]);
    expect(current.crmRequests.map((request) => request.source)).toEqual([
      'booking.public-reservation.v1',
      'booking.public-reservation.v1'
    ]);
    expect(current.crmRequests[0]?.sourceKey).toMatch(/^[a-f0-9]{64}$/u);
    expect(current.crmRequests[1]?.sourceKey).toBe(
      current.crmRequests[0]?.sourceKey
    );
    expect(JSON.stringify(current.crmRequests)).not.toContain('browser-token');
    expect(current.legalRequests.map((request) => request.receiptId)).toEqual([
      current.legalRequests[2]?.receiptId,
      current.legalRequests[3]?.receiptId,
      current.legalRequests[0]?.receiptId,
      current.legalRequests[1]?.receiptId
    ]);
    expect(
      current.legalRequests.every((request) =>
        request.receiptId.match(/^[0-9a-f-]{36}$/u)
      )
    ).toBe(true);
    expect(
      current.legalRequests.every(
        (request) => request.occurredAt.toISOString() === receivedAt
      )
    ).toBe(true);
    expect(current.intakeRequests[0]).toMatchObject({
      partyId: 'party-public-1',
      partyVersion: 4,
      legalReceipts: [
        { requirementCode: 'terms' },
        { requirementCode: 'privacy' }
      ]
    });
    expect(current.confirmRequests[0]).toEqual({
      intakeId: 'intake-public-1',
      lockVersion: 2,
      correlationId
    });
  });

  it('resumes prepared work, returns durable confirmed work early, and never trusts a browser resource', async () => {
    const prepared = harness({ progress: 'prepared' });
    expect(
      await prepared.submitter.submit(intent(), context('browser-token'))
    ).toMatchObject({ ok: true });
    expect(prepared.trace).toEqual([
      'prepare',
      'crm',
      'terms',
      'privacy',
      'confirm'
    ]);
    const confirmed = harness({ progress: 'confirmed' });
    expect(
      await confirmed.submitter.submit(intent(), context('browser-token'))
    ).toMatchObject({ ok: true });
    expect(confirmed.trace).toEqual(['prepare']);
    expect(confirmed.prepareInputs[0]).toMatchObject({
      resourceId: 'resource-public-1'
    });
    expect(
      JSON.stringify(
        await confirmed.submitter.submit(intent(), context('browser-token'))
      )
    ).not.toContain('party-public-1');
  });

  it.each([
    'crm',
    'prepare',
    'terms-and-conditions',
    'privacy-policy',
    'intake',
    'confirm'
  ])(
    'throws an opaque authenticated marker for a partial-stage failure at %s',
    async (failAt) => {
      const failed = harness({ failAt });
      let cause: unknown;
      try {
        await failed.submitter.submit(intent(), context('browser-token'));
      } catch (error) {
        cause = error;
      }
      expect(isBookingPublicReservationTransientFailure(cause)).toBe(true);
      expect(JSON.stringify(cause)).toBe('{}');
    }
  );

  it.each([
    'resource',
    'crm',
    'prepare',
    'terms-and-conditions',
    'privacy-policy',
    'intake',
    'confirm'
  ])(
    'contains an untyped %s dependency exception as a terminal failure',
    async (throwAt) => {
      const failed = harness({ throwAt });
      await expect(
        failed.submitter.submit(intent(), context('browser-token'))
      ).resolves.toEqual({ ok: false });
      expect(isBookingPublicReservationTransientFailure(undefined)).toBe(false);
    }
  );

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty object', {}],
    ['bare success', { ok: true }],
    ['bare failure', { ok: false }],
    ['missing data', { ok: true, status: 200, replayed: false }],
    ['missing value', { ok: true, outcome: 'recorded' }]
  ])(
    'contains malformed %s envelopes at every module boundary',
    async (_label, malformedResult) => {
      const expectedTrace: Readonly<Record<string, readonly string[]>> = {
        prepare: ['prepare'],
        crm: ['prepare', 'crm'],
        terms: ['prepare', 'crm', 'terms'],
        privacy: ['prepare', 'crm', 'terms', 'privacy'],
        intake: ['prepare', 'crm', 'terms', 'privacy', 'intake'],
        confirm: ['prepare', 'crm', 'terms', 'privacy', 'intake', 'confirm']
      };
      for (const boundary of Object.keys(expectedTrace)) {
        const current = harness({ malformedAt: boundary, malformedResult });
        const result = await current.submitter.submit(
          intent(),
          context('browser-token')
        );
        expect(result).toEqual({ ok: false });
        expect(current.trace).toEqual(expectedTrace[boundary]);
        expect(JSON.stringify(result)).not.toMatch(
          /Anna|Kowalska|private|party-public|intake-public|browser-token/u
        );
      }
    }
  );

  it('does not create CRM data when Booking preparation rejects availability', async () => {
    const failed = harness({ failAt: 'prepare' });
    let cause: unknown;
    try {
      await failed.submitter.submit(intent(), context('browser-token'));
    } catch (error) {
      cause = error;
    }
    expect(isBookingPublicReservationTransientFailure(cause)).toBe(true);
    expect(failed.trace).toEqual(['prepare']);
    expect(failed.crmRequests).toEqual([]);
  });

  it.each(['crm', 'prepare', 'terms', 'privacy', 'intake', 'confirm'])(
    'keeps a terminal conflict at %s as a bounded result',
    async (terminalAt) => {
      const failed = harness({ terminalAt });
      await expect(
        failed.submitter.submit(intent(), context('browser-token'))
      ).resolves.toEqual({ ok: false });
    }
  );

  it('refuses a prepared replay whose CRM party revision no longer matches its trusted intake', async () => {
    const mismatched = harness({
      progress: 'prepared',
      preparedPartyVersion: 3
    });
    expect(
      await mismatched.submitter.submit(intent(), context('browser-token'))
    ).toEqual({ ok: false });
    expect(mismatched.trace).toEqual(['prepare', 'crm']);
    expect(mismatched.legalRequests).toEqual([]);
  });

  it.each([
    'crm',
    'prepare',
    'terms-and-conditions',
    'privacy-policy',
    'intake',
    'confirm'
  ])(
    'preserves stable identities across trusted same-correlation re-entry after a partial %s failure',
    async (failOnceAt) => {
      const retried = harness({ failOnceAt });
      // These are direct trusted-coordinator calls. They deliberately vary the
      // guard token only to prove it cannot influence durable identities; they
      // are not browser/public-protocol retries, which remain blocked until
      // retryable-claim infrastructure exists.
      let cause: unknown;
      try {
        await retried.submitter.submit(intent(), context('browser-token-one'));
      } catch (error) {
        cause = error;
      }
      expect(isBookingPublicReservationTransientFailure(cause)).toBe(true);
      expect(
        await retried.submitter.submit(intent(), context('browser-token-two'))
      ).toMatchObject({ ok: true });
      expect(
        new Set(retried.crmRequests.map((request) => request.sourceKey)).size
      ).toBe(1);
      expect(
        new Set(retried.legalRequests.map((request) => request.receiptId)).size
      ).toBeLessThanOrEqual(2);
      expect(
        new Set(retried.legalRequests.map((request) => request.requestId)).size
      ).toBeLessThanOrEqual(2);
      expect(
        JSON.stringify({
          crm: retried.crmRequests,
          legal: retried.legalRequests
        })
      ).not.toContain('browser-token');
    }
  );

  it('rejects policy/locale drift before any provider and keeps configuration server-only', async () => {
    const current = harness();
    const drifted = intent();
    const legalDocuments = [...drifted.legalDocuments];
    legalDocuments[1] = { ...legalDocuments[1]!, locale: 'en' };
    const result = await current.submitter.submit(
      { ...drifted, legalDocuments },
      context('browser-token')
    );
    expect(result).toEqual({ ok: false, fields: { form: 'invalid' } });
    expect(current.trace).toEqual([]);
    expect(() =>
      createFixedBookingPublicReservationResourceResolver('x'.repeat(37))
    ).toThrow();
  });

  it('maps malformed trusted context to a generic result before any provider', async () => {
    const current = harness();
    expect(
      await current.submitter.submit(intent(), {
        ...context('browser-token'),
        receivedAt: 'not-a-timestamp'
      })
    ).toEqual({ ok: false });
    expect(current.trace).toEqual([]);
  });

  it('accepts the parser-valid omission of optional wishes and address region', async () => {
    const current = harness({ progress: 'confirmed' });
    const value = intent();
    const { specialWishes: _specialWishes, address } = value;
    const { region: _region, ...addressWithoutRegion } = address;
    expect(
      await current.submitter.submit(
        { ...value, address: addressWithoutRegion },
        context('browser-token')
      )
    ).toMatchObject({ ok: true });
  });
});

function legacyReview(nextAction = 'confirm') {
  return {
    state: 'active',
    expiresAt: '2026-10-14T12:00:00.000Z',
    locale: 'pl',
    nextAction,
    stay: {
      arrival: '2026-12-01',
      departure: '2026-12-08',
      adults: 2,
      children: 0,
      pets: 0
    },
    quote: {
      currency: 'PLN',
      accommodationTotalMinor: 100000,
      mandatoryFeesTotalMinor: 0,
      discountTotalMinor: 0,
      grandTotalMinor: 100000
    }
  };
}
function commercialTerms() {
  return {
    kind: 'booking-commercial-terms-v1',
    currency: 'PLN',
    timezone: 'Europe/Warsaw',
    payment: 'deposit',
    totalMinor: 100000,
    depositMinor: 20000,
    confirmationPaymentMinor: 20000,
    balanceMinor: 80000,
    depositDueWithinHours: 48,
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'retain-confirmation-deposit' }
  } satisfies BookingPublicCommercialTerms;
}

describe('public resume review projection', () => {
  const project = projectBookingPublicReservationResumeReview;
  it('accepts legacy reviews with identical serialized shape and no commercial terms key', () => {
    const input = legacyReview();
    const projected = project(input);
    expect(projected).toEqual(input);
    expect(JSON.stringify(projected)).toBe(JSON.stringify(input));
    expect(Object.hasOwn(projected!, 'commercialTerms')).toBe(false);
  });
  it('accepts a fixed 200 PLN deposit and retained cancellation with fresh frozen nested objects', () => {
    const terms = commercialTerms();
    const input = { ...legacyReview(), commercialTerms: terms };
    const projected = project(input);
    expect(projected?.commercialTerms).toEqual(terms);
    expect(projected?.commercialTerms).not.toBe(terms);
    expect(projected?.commercialTerms?.balanceDue).not.toBe(terms.balanceDue);
    expect(projected?.commercialTerms?.cancellation).not.toBe(
      terms.cancellation
    );
    for (const value of [
      projected,
      projected?.commercialTerms,
      projected?.commercialTerms?.balanceDue,
      projected?.commercialTerms?.cancellation,
      projected?.stay,
      projected?.quote
    ])
      expect(Object.isFrozen(value)).toBe(true);
    terms.depositMinor = 1;
    if (terms.balanceDue.mode === 'on-arrival')
      Reflect.set(terms.balanceDue, 'mode', 'on-confirmation');
    expect(projected?.commercialTerms?.depositMinor).toBe(20000);
    expect(projected?.commercialTerms?.balanceDue).toEqual({
      mode: 'on-arrival'
    });
    expect(
      Reflect.set(
        projected!.commercialTerms!.cancellation,
        'mode',
        'non-refundable'
      )
    ).toBe(false);
  });
  it('clones and deeply freezes tiered cancellation and date-offset balance rules', () => {
    const terms = {
      ...commercialTerms(),
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 3 },
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 7, refundBasisPoints: 5000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    } satisfies BookingPublicCommercialTerms;
    const projected = project({
      ...legacyReview(),
      commercialTerms: terms
    });
    const projectedTerms = projected!.commercialTerms!;
    expect(projectedTerms).toEqual(terms);
    expect(projectedTerms.balanceDue).not.toBe(terms.balanceDue);
    expect(projectedTerms.cancellation).not.toBe(terms.cancellation);
    expect(projectedTerms.cancellation.mode).toBe('tiered');
    if (projectedTerms.cancellation.mode !== 'tiered')
      throw new Error('Expected tiered cancellation.');
    const tiers = projectedTerms.cancellation.tiers;
    expect(tiers).not.toBe(terms.cancellation.tiers);
    expect(Object.isFrozen(tiers)).toBe(true);
    expect(Object.isFrozen(projectedTerms.balanceDue)).toBe(true);
    for (let index = 0; index < tiers.length; index += 1) {
      expect(tiers[index]).not.toBe(terms.cancellation.tiers[index]);
      expect(Object.isFrozen(tiers[index])).toBe(true);
    }
    terms.cancellation.tiers[0]!.refundBasisPoints = 10000;
    if (terms.balanceDue.mode === 'days-before-arrival')
      terms.balanceDue.daysBeforeArrival = 5;
    expect(tiers[0]!.refundBasisPoints).toBe(5000);
    expect(projectedTerms.balanceDue).toEqual({
      mode: 'days-before-arrival',
      daysBeforeArrival: 3
    });
  });
  it.each([
    ['explicit undefined', undefined],
    ['null', null],
    ['malformed kind', { ...commercialTerms(), kind: 'unknown' }],
    [
      'private terms field',
      { ...commercialTerms(), providerAttemptReference: 'private' }
    ],
    [
      'private balance field',
      {
        ...commercialTerms(),
        balanceDue: { mode: 'on-arrival', obligationId: 'private' }
      }
    ],
    [
      'private cancellation field',
      {
        ...commercialTerms(),
        cancellation: {
          mode: 'retain-confirmation-deposit',
          partyId: 'private'
        }
      }
    ],
    ['currency mismatch', { ...commercialTerms(), currency: 'EUR' }],
    [
      'valid terms total mismatches quote',
      { ...commercialTerms(), totalMinor: 100001, balanceMinor: 80001 }
    ],
    ['unbalanced terms', { ...commercialTerms(), balanceMinor: 1 }]
  ])('rejects %s', (_case, terms) => {
    expect(
      project({ ...legacyReview(), commercialTerms: terms })
    ).toBeUndefined();
  });
  it('rejects unknown fields in the review, stay, quote and cancellation tiers', () => {
    const input = {
      ...legacyReview(),
      commercialTerms: commercialTerms()
    };
    for (const invalid of [
      { ...input, intakeId: 'private' },
      { ...input, stay: { ...input.stay, email: 'private' } },
      { ...input, quote: { ...input.quote, obligationId: 'private' } },
      {
        ...input,
        commercialTerms: {
          ...commercialTerms(),
          cancellation: {
            mode: 'tiered',
            refundBasis: 'amount-paid',
            tiers: [
              {
                minimumDaysBeforeArrival: 0,
                refundBasisPoints: 0,
                refundId: 'private'
              }
            ]
          }
        }
      }
    ])
      expect(project(invalid)).toBeUndefined();
  });
});

describe('public resume actions remain closed', () => {
  it('requires the three route actions and keeps them on the projection', () => {
    for (const nextAction of [
      'confirm',
      'provide-payment-details',
      'begin-payment'
    ]) {
      expect(
        projectBookingPublicReservationResumeReview(legacyReview(nextAction))
          ?.nextAction
      ).toBe(nextAction);
    }
    expect(
      projectBookingPublicReservationResumeReview({
        ...legacyReview(),
        nextAction: undefined
      })
    ).toBeUndefined();
    expect(
      projectBookingPublicReservationResumeReview(legacyReview('unknown'))
    ).toBeUndefined();
  });
});

const phase5cCorrelationId = 'phase5c-generated-correlation-1';
const phase5cContext = Object.freeze({
  correlationId: phase5cCorrelationId,
  idempotencyKey: 'f58c6315-c399-4a62-b5dc-33aa777c741d',
  receivedAt: '2026-08-28T10:00:00.000Z'
});
const phase5cCarrier = issueBookingPublicReservationResumeCarrier({
  flowId: '11111111-1111-4111-8111-111111111111',
  resourceId: 'resource-public-1',
  quoteId: '22222222-2222-4222-8222-222222222222',
  quoteSnapshotHash: 'a'.repeat(64),
  holdId: '33333333-3333-4333-8333-333333333333',
  intakeId: '44444444-4444-4444-8444-444444444444',
  correlationId: 'offer-correlation-1',
  locale: 'pl',
  lockVersion: 2
});
const phase5cPolicy = Object.freeze({
  policyVersion: 'phase5c-v1',
  requiredLegalDocuments: Object.freeze([
    Object.freeze({
      requirementCode: 'terms' as const,
      documentCode: 'terms',
      versionLabel: '2026-08',
      locale: 'pl',
      kind: 'acknowledged' as const
    }),
    Object.freeze({
      requirementCode: 'privacy' as const,
      documentCode: 'privacy',
      versionLabel: '2026-08',
      locale: 'pl',
      kind: 'presented' as const
    })
  ])
}) satisfies BookingPublicReservationPolicy;

describe('Phase 5C booking coordinators', () => {
  it('fails closed when a previously resolved carrier loses its revoke race', async () => {
    let prepared = 0;
    const submitter = createBookingPublicReservationOfferCoordinator({
      resourceResolver: { resolveResourceId: () => 'resource-public-1' },
      resume: {
        async revokePublicReservationResume() {
          return {
            ok: false as const,
            status: 404,
            code: 'not-found',
            message: 'private'
          };
        },
        async preparePublicReservationResume() {
          prepared += 1;
          throw new Error('must not prepare after stale revoke');
        },
        async resolvePublicReservationResume() {
          throw new Error('not used');
        }
      } as never,
      resumeTokenIssuer: {
        issue() {
          return {
            token: 'resume.current-token',
            keyId: 'resume',
            hash: 'b'.repeat(64)
          };
        }
      }
    });

    await expect(
      submitter.submit(
        {
          locale: 'pl',
          arrival: '2026-09-10',
          departure: '2026-09-12',
          adults: 2,
          children: 0,
          pets: 0
        },
        phase5cContext,
        phase5cCarrier
      )
    ).resolves.toEqual({ ok: false });
    expect(prepared).toBe(0);
  });

  it('confirms an exact server-owned prepared intake without replaying CRM or consent writes', async () => {
    let confirms = 0;
    const submitter = createBookingPublicReservationConfirmCoordinator({
      policy: phase5cPolicy,
      resourceResolver: { resolveResourceId: () => 'resource-public-1' },
      partyDirectory: {
        upsertBySourceKey: () => {
          throw new Error('CRM must not replay');
        }
      } as never,
      legalReceipts: {
        recordReceipt: () => {
          throw new Error('legal evidence must not replay');
        }
      } as never,
      resume: {
        async resolvePublicReservationResumeCarrier() {
          return {
            ok: true as const,
            status: 200 as const,
            replayed: false,
            data: {
              carrier: phase5cCarrier,
              review: {
                state: 'active' as const,
                locale: 'pl',
                expiresAt: '2026-08-28T10:10:00.000Z',
                nextAction: 'confirm' as const,
                stay: {
                  arrival: '2026-09-10',
                  departure: '2026-09-12',
                  adults: 2,
                  children: 0,
                  pets: 0
                },
                quote: {
                  currency: 'PLN',
                  accommodationTotalMinor: 10000,
                  mandatoryFeesTotalMinor: 0,
                  discountTotalMinor: 0,
                  grandTotalMinor: 10000
                }
              },
              preparation: {
                state: 'prepared' as const,
                intake: {
                  id: phase5cCarrier.intakeId,
                  resourceId: phase5cCarrier.resourceId,
                  holdId: phase5cCarrier.holdId,
                  quoteId: phase5cCarrier.quoteId,
                  quoteSnapshotHash: phase5cCarrier.quoteSnapshotHash,
                  arrival: '2026-09-10',
                  departure: '2026-09-12',
                  state: 'prepared' as const,
                  privacyState: 'active' as const,
                  version: 2,
                  createdAt: '2026-08-28T10:00:00.000Z',
                  updatedAt: '2026-08-28T10:00:00.000Z',
                  preparedAt: '2026-08-28T10:00:00.000Z',
                  partyId: 'party-public-1',
                  partyVersion: 1
                },
                hold: {
                  id: phase5cCarrier.holdId,
                  version: 1,
                  expiresAt: '2026-08-28T10:10:00.000Z'
                }
              }
            }
          };
        }
      } as never,
      intake: {
        async confirmPublicReservation(
          input: Parameters<
            BookingReservationIntakeService['confirmPublicReservation']
          >[0]
        ) {
          confirms += 1;
          expect(input).toEqual({
            intakeId: phase5cCarrier.intakeId,
            lockVersion: 2,
            correlationId: phase5cCorrelationId,
            protocolId: BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID
          });
          return {
            ok: true as const,
            status: 201 as const,
            replayed: false,
            data: {
              reservation: {} as never,
              durableHandoffProof: {
                id: '55555555-5555-4555-8555-555555555555',
                kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
              }
            }
          };
        }
      } as never,
      systemActor: { surface: 'system', systemActorId: 'phase5c-system' }
    });

    await expect(
      submitter.submit(
        {
          locale: 'pl',
          givenName: 'Anna',
          familyName: 'Kowalska',
          email: 'anna@example.test',
          phone: '+48123456789',
          address: {
            streetAddress: 'Pienińska 1',
            postalCode: '00-001',
            locality: 'Warsaw',
            countryCode: 'PL'
          },
          legalDocuments: phase5cPolicy.requiredLegalDocuments
        },
        phase5cContext,
        phase5cCarrier
      )
    ).resolves.toEqual({
      ok: true,
      data: {
        code: 'reservation_confirmed',
        durableHandoffProof: {
          id: '55555555-5555-4555-8555-555555555555',
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      }
    });
    expect(confirms).toBe(1);
  });
});

describe('starter security projection', () => {
  const review = {
    state: 'active',
    expiresAt: '2030-01-01T12:00:00.000Z',
    locale: 'pl',
    nextAction: 'confirm',
    stay: {
      arrival: '2030-02-01',
      departure: '2030-02-04',
      adults: 2,
      children: 0,
      pets: 0
    },
    quote: {
      currency: 'PLN',
      accommodationTotalMinor: 120000,
      mandatoryFeesTotalMinor: 0,
      discountTotalMinor: 0,
      grandTotalMinor: 120000
    }
  };
  it('preserves legacy unspecified terms and the independently accepted security choice', () => {
    expect(
      projectBookingPublicReservationResumeReview(review)
    ).not.toHaveProperty('securityDeposit');
    for (const securityDeposit of [
      { mode: 'none' },
      {
        mode: 'fixed-minor',
        amountMinor: 50000,
        collection: 'manual-on-arrival',
        returnWithinDays: 7
      }
    ]) {
      const result = projectBookingPublicReservationResumeReview({
        ...review,
        securityDeposit
      });
      expect(result?.quote).toEqual(review.quote);
      expect(result?.securityDeposit).toEqual(securityDeposit);
      expect(Object.isFrozen(result?.securityDeposit)).toBe(true);
    }
  });
  it('rejects extra private fields and unsupported collection modes', () => {
    expect(
      projectBookingPublicReservationResumeReview({
        ...review,
        securityDeposit: { mode: 'none', privateToken: 'SYNTHETIC' }
      })
    ).toBeUndefined();
    expect(
      projectBookingPublicReservationResumeReview({
        ...review,
        securityDeposit: {
          mode: 'fixed-minor',
          amountMinor: 50000,
          collection: 'automatic',
          returnWithinDays: 7
        }
      })
    ).toBeUndefined();
  });
});
