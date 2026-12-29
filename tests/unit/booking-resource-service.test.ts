import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import {
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '@carlinacms/module-booking/public';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { bookingApplicationRuntime } from '@carlinacms/module-booking/server/runtime';
import { isRetryableBookingTransactionError } from '@carlinacms/module-booking/server/repository';
import {
  createBookingAdminService,
  createBookingPublicReservationPreparationService,
  createBookingReservationIntakeService
} from '@carlinacms/module-booking/server/service';
import { createBookingLegalReceiptSnapshot } from '@carlinacms/module-booking/server/reservation-intake';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import type {
  BookingAdminService,
  BookingNormalizedReservationIntakePrepareInput,
  BookingRepository,
  BookingResourceCreateInput,
  BookingResourceUpdateInput
} from '@carlinacms/module-booking/server/contracts';
import {
  createServerOperationRegistry,
  operationContextFromEditor,
  operationContextFromGuest,
  operationContextFromCredential
} from '@carlinacms/sveltekit/server/operations';

const at = new Date('2026-08-25T12:00:00.000Z');
const actor = {
  userId: 'staff-1',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const resource = {
  id: 'resource-1',
  code: 'seaside-villa',
  label: 'Seaside Villa',
  timezone: 'Europe/Warsaw',
  currency: 'PLN',
  state: 'active' as const,
  version: 1,
  updatedAt: at.toISOString()
};

function intakeGuest() {
  return {
    partyId: 'party-1',
    partyVersion: 3,
    preferredLocale: 'pl-PL',
    givenName: 'Anna',
    familyName: 'Kowalska',
    email: 'anna.kowalska@example.com',
    phone: '+48123456789',
    address: {
      streetAddress: 'ul. Pienińska 1',
      postalCode: '00-001',
      locality: 'Warsaw',
      region: 'mazowieckie',
      countryCode: 'PL'
    }
  };
}

const intakeEvidenceProtector = Object.freeze({
  async protect(input: {
    readonly purpose: 'reservation-intake-prepare';
    readonly canonicalEvidence: string;
  }) {
    const protect = (key: string) =>
      createHmac('sha256', key)
        .update(
          `carlinacms.booking.intake-evidence.v1\0${input.purpose}\0${input.canonicalEvidence}`,
          'utf8'
        )
        .digest('hex');
    const currentKey = protect(
      'booking-intake-current-unit-key-at-least-32-bytes'
    );
    return Object.freeze({
      currentKey,
      activeKeys: Object.freeze([
        currentKey,
        protect('booking-intake-legacy-unit-key-at-least-32-bytes')
      ])
    });
  }
});

function intakeLegalReceipt(overrides: Record<string, unknown> = {}) {
  const receipt = {
    receiptId: 'receipt-1',
    subjectId: 'intake-1',
    partyId: 'party-1',
    documentCode: 'terms-and-conditions',
    versionLabel: '2026-08-01',
    locale: 'pl-PL',
    contentHash: 'a'.repeat(64),
    kind: 'acknowledged' as const,
    channel: 'web' as const,
    requestId: 'receipt-request-1',
    occurredAt: '2026-08-26T10:20:30.000Z',
    recordedAt: '2026-08-26T10:20:31.000Z',
    correlationId: 'booking-correlation-1'
  };
  return createBookingLegalReceiptSnapshot({
    requirementCode: 'terms-and-conditions',
    receipt,
    ...overrides
  } as never);
}

function repository(
  calls: {
    resource?: unknown;
    block?: unknown;
    hold?: unknown;
    reservation?: unknown;
    intake?: unknown;
    intakeRequestHashes?: string[];
    intakeAcceptedRequestHashes?: Array<readonly string[]>;
    intakeGuestSnapshotIds?: string[];
    policy?: unknown;
    policyRequestHashes?: string[];
    publicConfirmation?: unknown;
    publicConfirmationCalls?: Array<{
      intakeId: string;
      expectedVersion: number;
      correlationId: string;
      command: unknown;
    }>;
    publicVerificationInputs?: unknown[];
    publicVerificationResult?: boolean;
    publicPreparationCalls?: Array<{ input: unknown; command: unknown }>;
    publicPreparation?: unknown;
  } = {}
): BookingRepository {
  return {
    async listResources() {
      return [resource];
    },
    async readResource() {
      return resource;
    },
    async listBlocks() {
      return [];
    },
    async createResource(input) {
      calls.resource = input;
      return { kind: 'ok', value: resource, created: true, replayed: false };
    },
    async updateResource() {
      return { kind: 'ok', value: resource, created: false, replayed: false };
    },
    async archiveResource() {
      return { kind: 'conflict' };
    },
    async createBlock(input) {
      calls.block = input;
      return {
        kind: 'ok',
        value: {
          id: 'block-1',
          resourceId: resource.id,
          origin: 'manual',
          sourceCode: 'manual',
          sourceKey: 'block-1',
          startDate: '2026-08-25',
          endDate: '2026-08-28',
          state: 'active',
          version: 1,
          updatedAt: at.toISOString()
        },
        created: true,
        replayed: false
      };
    },
    async releaseBlock() {
      return { kind: 'not-found' };
    },
    async listPricingPlans() {
      return { kind: 'ok', value: [] };
    },
    async readPricingPlan() {
      return { kind: 'not-found' };
    },
    async createPricingPlanDraft() {
      return { kind: 'conflict' };
    },
    async replacePricingPlanRules() {
      return { kind: 'conflict' };
    },
    async previewPricingPlan() {
      return { kind: 'not-found' };
    },
    async publishPricingPlan() {
      return { kind: 'conflict' };
    },
    async retirePricingPlan() {
      return { kind: 'conflict' };
    },
    async listReservationPolicies() {
      return { kind: 'ok', value: [] };
    },
    async readReservationPolicy() {
      return { kind: 'not-found' };
    },
    async createReservationPolicyDraft() {
      return { kind: 'conflict' };
    },
    async replaceReservationPolicy(policyId, input, expectedVersion, command) {
      calls.policy = { policyId, input, expectedVersion };
      calls.policyRequestHashes?.push(command.requestHash);
      return { kind: 'conflict' };
    },
    async publishReservationPolicy() {
      return { kind: 'conflict' };
    },
    async retireReservationPolicy() {
      return { kind: 'conflict' };
    },
    async listQuotes() {
      return { kind: 'ok', value: [] };
    },
    async readQuote() {
      return { kind: 'not-found' };
    },
    async issueQuote() {
      return { kind: 'conflict' };
    },
    async preparePublicReservation(input, command) {
      calls.publicPreparationCalls?.push({ input, command });
      return (calls.publicPreparation ?? { kind: 'conflict' }) as never;
    },
    async resolvePublicReservationResumeFlow() {
      return { kind: 'not-found' };
    },
    async resolvePublicReservationResumeCarrier() {
      return { kind: 'not-found' };
    },
    async recoverPublicReservationResumeCompletion() {
      return { kind: 'not-found' };
    },
    async revokePublicReservationResumeFlow() {
      return { kind: 'conflict' };
    },
    async materializeExpiredPublicReservationResumeFlows() {
      return 0;
    },
    async pruneTerminalPublicReservationResumeFlows() {
      return 0;
    },
    async verifyPublicReservationResumeHandoff() {
      return false;
    },
    async listHolds() {
      return { kind: 'ok', value: [] };
    },
    async readHold() {
      return { kind: 'not-found' };
    },
    async createHold(input) {
      calls.hold = input;
      return {
        kind: 'ok',
        value: {
          id: 'hold-1',
          resourceId: resource.id,
          quoteId: 'quote-1',
          quoteSnapshotHash: 'a'.repeat(64),
          arrival: '2026-08-25',
          departure: '2026-08-28',
          state: 'active',
          expiresAt: at.toISOString(),
          createdAt: at.toISOString(),
          version: 1,
          updatedAt: at.toISOString()
        },
        created: true,
        replayed: false
      };
    },
    async extendHold(input) {
      calls.hold = input;
      return { kind: 'conflict' };
    },
    async releaseHold() {
      return { kind: 'conflict' };
    },
    async listReservations() {
      return { kind: 'ok', value: [] };
    },
    async readReservation() {
      return { kind: 'not-found' };
    },
    async transitionReservation() {
      return { kind: 'not-found' };
    },
    async readReservationIntake() {
      return { kind: 'not-found' };
    },
    async beginReservationIntake(holdId, expectedVersion) {
      calls.intake = { holdId, expectedVersion };
      return { kind: 'conflict' };
    },
    async prepareReservationIntake(input, command) {
      calls.intake = {
        input,
        command: {
          operationId: command.operationId,
          requestHash: command.requestHash,
          actor: command.actor,
          requestId: command.requestId
        }
      };
      calls.intakeRequestHashes?.push(command.requestHash);
      calls.intakeAcceptedRequestHashes?.push(command.acceptedRequestHashes);
      calls.intakeGuestSnapshotIds?.push(input.guestSnapshot.snapshotId);
      return { kind: 'conflict' };
    },
    async confirmReservation() {
      calls.reservation = true;
      return { kind: 'conflict' };
    },
    async confirmPublicReservation(
      intakeId,
      expectedVersion,
      correlationId,
      _protocolId,
      command
    ) {
      calls.publicConfirmationCalls?.push({
        intakeId,
        expectedVersion,
        correlationId,
        command
      });
      return (calls.publicConfirmation ?? { kind: 'conflict' }) as never;
    },
    async verifyPublicReservationHandoff(input) {
      calls.publicVerificationInputs?.push(input);
      return calls.publicVerificationResult ?? true;
    }
  };
}

function bookingService() {
  const implementation = {
    listResources: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readResource: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: resource,
      replayed: false
    })),
    listBlocks: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    createResource: vi.fn(async () => ({
      ok: true as const,
      status: 201 as const,
      data: resource,
      replayed: false
    })),
    updateResource: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: resource,
      replayed: false
    })),
    archiveResource: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    createBlock: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    releaseBlock: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    listPricingPlans: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readPricingPlan: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    createPricingPlanDraft: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    replacePricingPlanRules: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    previewPricingPlan: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    publishPricingPlan: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    retirePricingPlan: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    listReservationPolicies: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readReservationPolicy: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    createReservationPolicyDraft: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    replaceReservationPolicy: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    publishReservationPolicy: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    retireReservationPolicy: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    listQuotes: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readQuote: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    issueQuote: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    listHolds: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readHold: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    createHold: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    extendHold: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    releaseHold: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    listReservations: vi.fn(async () => ({
      ok: true as const,
      status: 200 as const,
      data: [],
      replayed: false
    })),
    readReservation: vi.fn(async () => ({
      ok: false as const,
      status: 404 as const,
      code: 'not-found' as const,
      message: 'not found'
    })),
    checkInReservation: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    completeReservation: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    })),
    confirmReservation: vi.fn(async () => ({
      ok: false as const,
      status: 409 as const,
      code: 'conflict' as const,
      message: 'conflict'
    }))
  } satisfies BookingAdminService;
  return implementation;
}

function registryFor(service: BookingAdminService) {
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, crmCmsModule, bookingCmsModule]
  });
  return createServerOperationRegistry(cmsRegistry, [
    ...cmsRegistry.operations
      .filter((operation) => operation.moduleId !== 'booking')
      .map((operation) => ({
        id: operation.id,
        handler: async () => ({ ok: true })
      })),
    ...createBookingOperationRegistrations(service)
  ]);
}

/** Public-protocol policies carry no attestation, so the union lacks the key. */
const attestationOf = (operation: { readonly policy: object }) =>
  (operation.policy as { readonly attestation?: string }).attestation;

describe('Booking resource foundation', () => {
  it('keeps trusted intake server-only, exact-keyed, and system-audited', async () => {
    const calls: {
      intake?: unknown;
      intakeRequestHashes: string[];
      intakeAcceptedRequestHashes: (readonly string[])[];
      intakeGuestSnapshotIds: string[];
    } = {
      intakeRequestHashes: [],
      intakeAcceptedRequestHashes: [],
      intakeGuestSnapshotIds: []
    };
    const service = createBookingReservationIntakeService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' },
      evidenceProtector: intakeEvidenceProtector
    });
    const system = {
      surface: 'system' as const,
      systemActorId: 'crm-consent-booking'
    };
    expect(
      await service.beginReservationIntake(
        { holdId: 'hold-1', lockVersion: 1 },
        'intake-begin-1',
        system
      )
    ).toMatchObject({ ok: false, code: 'conflict' });
    expect(calls.intake).toEqual({ holdId: 'hold-1', expectedVersion: 1 });
    expect(
      await service.beginReservationIntake(
        {
          holdId: 'hold-1',
          lockVersion: 1,
          resourceId: 'caller-controlled'
        } as never,
        'intake-begin-2',
        system
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.beginReservationIntake(
        { holdId: 'hold-1', lockVersion: 1 },
        'intake-begin-3',
        { surface: 'admin', systemActorId: 'forged' } as never
      )
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await service.beginReservationIntake(
        { holdId: 'hold-1', lockVersion: 1 },
        'intake-begin-4',
        { ...system, extra: true } as never
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });

    const callerGuest = {
      ...intakeGuest(),
      address: { ...intakeGuest().address }
    };
    const callerLegal = {
      ...intakeLegalReceipt(),
      receipt: { ...intakeLegalReceipt().receipt }
    };
    const prepare = {
      intakeId: 'intake-1',
      lockVersion: 1,
      partyId: 'party-1',
      partyVersion: 3,
      guestSnapshot: callerGuest,
      legalReceipts: [callerLegal],
      specialWishes: 'No feather pillows'
    };
    expect(
      await service.prepareReservationIntake(
        prepare,
        'intake-prepare-1',
        system
      )
    ).toMatchObject({ ok: false, code: 'conflict' });
    const captured = calls.intake as {
      input: BookingNormalizedReservationIntakePrepareInput;
      command: Record<string, unknown>;
    };
    expect(captured.input.guestSnapshot).not.toBe(callerGuest);
    expect(captured.input.legalReceipts[0]).not.toBe(callerLegal);
    expect(Object.isFrozen(captured.input.guestSnapshot)).toBe(true);
    expect(Object.isFrozen(captured.input.guestSnapshot.address)).toBe(true);
    expect(captured.input.guestSnapshot.snapshotId).toMatch(
      /^[A-Za-z0-9_-]{32}$/u
    );
    expect(JSON.stringify(captured.command)).not.toContain('Anna');
    expect(JSON.stringify(captured.command)).not.toContain(
      'anna.kowalska@example.com'
    );
    expect(JSON.stringify(captured.command)).not.toContain('Pienińska');
    expect(JSON.stringify(captured.command)).not.toContain(
      'No feather pillows'
    );
    await service.prepareReservationIntake(prepare, 'intake-prepare-2', system);
    await service.prepareReservationIntake(
      { ...prepare, specialWishes: 'Late arrival' },
      'intake-prepare-3',
      system
    );
    await service.prepareReservationIntake(
      {
        ...prepare,
        guestSnapshot: { ...callerGuest, givenName: 'Joanna' }
      },
      'intake-prepare-4',
      system
    );
    expect(calls.intakeRequestHashes[0]).toBe(calls.intakeRequestHashes[1]);
    expect(calls.intakeRequestHashes[1]).not.toBe(calls.intakeRequestHashes[2]);
    expect(calls.intakeRequestHashes[2]).not.toBe(calls.intakeRequestHashes[3]);
    expect(new Set(calls.intakeGuestSnapshotIds).size).toBe(
      calls.intakeGuestSnapshotIds.length
    );
    expect(
      calls.intakeAcceptedRequestHashes.every((hashes) => hashes.length === 2)
    ).toBe(true);
    expect(calls.intakeAcceptedRequestHashes[0][0]).toBe(
      calls.intakeRequestHashes[0]
    );
    expect(
      await service.prepareReservationIntake(
        {
          ...prepare,
          guestSnapshot: {
            ...callerGuest,
            snapshotId: 'caller-controlled-salt'
          }
        },
        'caller-salt',
        system
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });

    const invalidLegal = (receipt: unknown) =>
      service.prepareReservationIntake(
        { ...prepare, legalReceipts: [receipt] },
        'invalid-legal',
        system
      );
    expect(
      await invalidLegal({
        ...callerLegal,
        receipt: { ...callerLegal.receipt, subjectId: 'wrong-intake' }
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await invalidLegal({
        ...callerLegal,
        receipt: { ...callerLegal.receipt, partyId: 'wrong-party' }
      })
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    const second = createBookingLegalReceiptSnapshot({
      requirementCode: 'privacy-notice',
      receipt: {
        ...callerLegal.receipt,
        receiptId: 'receipt-2',
        requestId: 'receipt-request-2',
        correlationId: 'different-correlation'
      }
    });
    expect(
      await service.prepareReservationIntake(
        { ...prepare, legalReceipts: [callerLegal, second] },
        'invalid-correlation',
        system
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    const duplicate = createBookingLegalReceiptSnapshot({
      requirementCode: callerLegal.requirementCode,
      receipt: {
        ...callerLegal.receipt,
        receiptId: 'receipt-2',
        requestId: 'receipt-request-2'
      }
    });
    expect(
      await service.prepareReservationIntake(
        { ...prepare, legalReceipts: [callerLegal, duplicate] },
        'invalid-duplicate',
        system
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });
  it('keeps domain management private while exposing only the guarded public reservation protocol', async () => {
    expect(bookingCmsModule.dependencies).toEqual([
      { id: 'core', version: '^1.0.0' },
      { id: 'crm', version: '^1.0.0' }
    ]);
    expect(bookingCmsModule.operations).toHaveLength(50);
    expect(
      bookingCmsModule.operations
        .filter((operation) =>
          operation.id.startsWith('booking.reservation-policy.')
        )
        .map((operation) => operation.id)
    ).toEqual([
      'booking.reservation-policy.list',
      'booking.reservation-policy.read',
      'booking.reservation-policy.create-draft',
      'booking.reservation-policy.replace',
      'booking.reservation-policy.publish',
      'booking.reservation-policy.retire'
    ]);
    expect(bookingCmsModule.contributions.map((item) => item.path)).toEqual([
      '/admin/booking/reservations',
      '/admin/booking/reservations'
    ]);
    const publicOperationIds = new Set<string>([
      BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
    ]);
    const privateOperations = bookingCmsModule.operations.filter(
      (operation) => !publicOperationIds.has(operation.id)
    );
    expect(
      privateOperations.every((operation) => {
        const adapters =
          'adapters' in operation ? operation.adapters : undefined;
        const adapterMap = adapters ?? {};
        const policy = operation.policy;
        if (!policy || !('role' in policy)) return false;
        return (
          policy.audiences.length === 2 &&
          policy.audiences[0] === 'staff' &&
          policy.audiences[1] === 'api' &&
          policy.role === 'admin' &&
          policy.scopes.length === 1 &&
          policy.scopes[0] ===
            (operation.kind === 'command'
              ? policy.attestation === 'operator'
                ? 'booking:attest'
                : 'booking:write'
              : 'booking:read') &&
          policy.automation ===
            (operation.kind === 'command' ? 'human-confirmed' : 'automatic') &&
          adapters?.ui &&
          adapters.mcp?.name === operation.id.replace(/[.-]/gu, '_') &&
          !('rest' in adapterMap) &&
          'mcp' in adapterMap
        );
      })
    ).toBe(true);
    expect(
      bookingCmsModule.operations.filter((operation) =>
        publicOperationIds.has(operation.id)
      )
    ).toHaveLength(5);
    for (const operationId of publicOperationIds) {
      expect(
        bookingCmsModule.operations.find(
          (operation) => operation.id === operationId
        )
      ).toMatchObject({ policy: { audiences: ['public-protocol'] } });
    }
    expect(bookingApplicationRuntime.adminNavigation).toBeTypeOf('function');
  });

  it('puts the operator-attested commands behind booking:attest alone', () => {
    const attested = bookingCmsModule.operations.filter(
      (operation) => attestationOf(operation) === 'operator'
    );
    expect(attested.map((operation) => operation.id).sort()).toEqual([
      'booking.reservation-policy.publish',
      'booking.reservation.cancellation.request',
      'booking.reservation.check-in',
      'booking.reservation.complete',
      'booking.reservation.price.adjust',
      'booking.reservation.refund.settle'
    ]);
    for (const operation of attested) {
      expect(operation.policy).toMatchObject({
        scopes: ['booking:attest'],
        automation: 'human-confirmed'
      });
    }
    expect(
      bookingCmsModule.operations.filter(
        (operation) =>
          attestationOf(operation) !== 'operator' &&
          (operation.policy.scopes as readonly string[]).includes(
            'booking:attest'
          )
      )
    ).toEqual([]);
  });

  it('keeps holds and reservations private and validates their command boundaries', async () => {
    const holdOperations = bookingCmsModule.operations.filter((operation) =>
      operation.id.startsWith('booking.hold.')
    );
    const reservationOperations = bookingCmsModule.operations.filter(
      (operation) => operation.id.startsWith('booking.reservation.')
    );
    expect(holdOperations.map((operation) => operation.id)).toEqual([
      'booking.hold.list',
      'booking.hold.read',
      'booking.hold.create',
      'booking.hold.extend',
      'booking.hold.release'
    ]);
    expect(reservationOperations.map((operation) => operation.id)).toEqual([
      'booking.reservation.cancellation.read',
      'booking.reservation.cancellation.preview',
      'booking.reservation.cancellation.request',
      'booking.reservation.awaiting.list',
      'booking.reservation.price.read',
      'booking.reservation.price.preview',
      'booking.reservation.price.adjust',
      'booking.reservation.refund.unconfirmed.list',
      'booking.reservation.refund.check',
      'booking.reservation.refund.settle',
      'booking.reservation.check-in',
      'booking.reservation.complete',
      'booking.reservation.list',
      'booking.reservation.read',
      'booking.reservation.confirm'
    ]);
    for (const operation of [...holdOperations, ...reservationOperations]) {
      const adapters = 'adapters' in operation ? operation.adapters : undefined;
      expect(operation.policy).toMatchObject({
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: [
          operation.kind === 'command'
            ? attestationOf(operation) === 'operator'
              ? 'booking:attest'
              : 'booking:write'
            : 'booking:read'
        ],
        dataClassification: 'restricted',
        automation:
          operation.kind === 'command' ? 'human-confirmed' : 'automatic'
      });
      expect(adapters?.ui).toEqual(expect.any(Object));
      expect(adapters?.mcp?.name).toBe(operation.id.replace(/[.-]/gu, '_'));
      expect('rest' in (adapters ?? {})).toBe(false);
      expect('mcp' in (adapters ?? {})).toBe(true);
    }
    const calls: { hold?: unknown } = {};
    const service = createBookingAdminService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' }
    });
    expect(
      await service.createHold(
        { quoteId: 'quote-1', expiresAt: '2026-08-25T13:00:00.000Z' },
        'hold-request',
        actor
      )
    ).toMatchObject({ ok: true, status: 201 });
    expect(calls.hold).toEqual({
      quoteId: 'quote-1',
      expiresAt: new Date('2026-08-25T13:00:00.000Z')
    });
    expect(
      await service.createHold(
        {
          quoteId: 'quote-1',
          expiresAt: '2026-08-25T13:00:00.000Z',
          id: 'caller'
        } as never,
        'hold-invalid',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.extendHold(
        { holdId: 'hold-1', lockVersion: 1, expiresAt: '2026-08-25' },
        'extend-invalid',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.releaseHold(
        { holdId: 'hold-1', lockVersion: 0 },
        'release-invalid',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.confirmReservation(
        { holdId: 'hold-1', lockVersion: 1 } as never,
        'confirm-invalid',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('returns the same opaque public completion proof on replay and verifies only exact proof metadata', async () => {
    const proofId = '11111111-1111-4111-8111-111111111111';
    const publicConfirmation = {
      kind: 'ok' as const,
      value: {
        reservation: {
          id: 'reservation-public-1',
          resourceId: resource.id,
          holdId: 'hold-public-1',
          quoteId: 'quote-public-1',
          quoteSnapshotHash: 'a'.repeat(64),
          arrival: '2027-08-01',
          departure: '2027-08-03',
          intakeId: 'intake-public-1',
          intakeSnapshotHash: 'b'.repeat(64),
          state: 'confirmed' as const,
          confirmedAt: at.toISOString(),
          createdAt: at.toISOString(),
          version: 1,
          updatedAt: at.toISOString()
        },
        durableHandoffProof: {
          id: proofId,
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      },
      created: true,
      replayed: false
    };
    const calls: {
      publicConfirmation: typeof publicConfirmation;
      publicConfirmationCalls: Array<{
        intakeId: string;
        expectedVersion: number;
        correlationId: string;
        command: unknown;
      }>;
      publicVerificationInputs: unknown[];
    } = {
      publicConfirmation,
      publicConfirmationCalls: [],
      publicVerificationInputs: []
    };
    const service = createBookingReservationIntakeService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' },
      evidenceProtector: intakeEvidenceProtector
    });
    const system = {
      surface: 'system' as const,
      systemActorId: 'booking-public-test'
    };
    const input = {
      intakeId: 'intake-public-1',
      lockVersion: 1,
      correlationId: 'public-correlation-1'
    };
    const first = await service.confirmPublicReservation(
      input,
      'public-confirm-1',
      system
    );
    expect(first).toMatchObject({
      ok: true,
      status: 201,
      data: publicConfirmation.value,
      replayed: false
    });
    const firstCommand = calls.publicConfirmationCalls[0]?.command as {
      operationId: string;
      requestHash: string;
    };
    expect(firstCommand.operationId).toBe(
      BOOKING_PUBLIC_RESERVATION_OPERATION_ID
    );
    expect(firstCommand.requestHash).not.toContain(proofId);

    calls.publicConfirmation = {
      ...publicConfirmation,
      created: false,
      replayed: true
    };
    const replay = await service.confirmPublicReservation(
      input,
      'public-confirm-1',
      system
    );
    expect(replay).toMatchObject({
      ok: true,
      status: 200,
      data: publicConfirmation.value,
      replayed: true
    });
    expect(calls.publicConfirmationCalls).toHaveLength(2);
    expect(
      (calls.publicConfirmationCalls[1]?.command as { requestHash: string })
        .requestHash
    ).toBe(firstCommand.requestHash);

    expect(
      await service.verifyPublicReservationHandoff(
        {
          proofId,
          proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
          protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          correlationId: input.correlationId
        },
        system
      )
    ).toBe(true);
    expect(calls.publicVerificationInputs).toEqual([
      {
        proofId,
        proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
        protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
        correlationId: input.correlationId
      }
    ]);
    expect(
      await service.verifyPublicReservationHandoff(
        {
          proofId: 'not-a-uuid',
          proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
          protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          correlationId: input.correlationId
        },
        system
      )
    ).toBe(false);
    expect(
      await service.verifyPublicReservationHandoff(
        {
          proofId,
          proofKind: 'wrong-kind',
          protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          correlationId: input.correlationId
        },
        system
      )
    ).toBe(false);
    expect(
      await service.verifyPublicReservationHandoff(
        {
          proofId,
          proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
          protocolId: 'wrong-protocol',
          correlationId: input.correlationId
        },
        system
      )
    ).toBe(false);
    expect(
      await service.verifyPublicReservationHandoff(
        {
          proofId,
          proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
          protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          correlationId: 'bad correlation'
        },
        system
      )
    ).toBe(false);
    expect(
      await service.confirmPublicReservation(
        { ...input, correlationId: 'bad correlation' },
        'public-invalid',
        system
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.confirmPublicReservation(input, 'public-forbidden', {
        surface: 'admin',
        systemActorId: 'forged'
      } as never)
    ).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('prepares a public reservation through one closed, server-owned command and replays its opaque artifacts', async () => {
    const draftIntake = {
      id: 'intake-prepared-1',
      resourceId: resource.id,
      holdId: 'hold-prepared-1',
      quoteId: 'quote-prepared-1',
      quoteSnapshotHash: 'a'.repeat(64),
      arrival: '2027-08-01',
      departure: '2027-08-03',
      state: 'draft' as const,
      privacyState: 'active' as const,
      version: 1,
      createdAt: at.toISOString(),
      updatedAt: at.toISOString()
    };
    const prepared = {
      kind: 'ok' as const,
      value: {
        state: 'draft' as const,
        intake: draftIntake,
        hold: {
          id: 'hold-prepared-1',
          version: 1,
          expiresAt: '2026-08-25T12:02:00.000Z'
        }
      },
      created: true,
      replayed: false
    };
    const calls: {
      publicPreparation: unknown;
      publicPreparationCalls: Array<{ input: unknown; command: unknown }>;
    } = { publicPreparation: prepared, publicPreparationCalls: [] };
    const system = {
      surface: 'system' as const,
      systemActorId: 'booking-public-preparer'
    };
    const service = createBookingPublicReservationPreparationService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' },
      systemActor: system,
      pricingPaymentMode: 'full',
      publicHoldDurationSeconds: 120
    });
    const input = {
      resourceId: resource.id,
      correlationId: 'public-preparation-1',
      arrival: '2027-08-01',
      departure: '2027-08-03',
      adults: 2,
      children: 1,
      pets: 0
    };
    const first = await service.preparePublicReservation(input);
    expect(first).toMatchObject({
      ok: true,
      status: 201,
      data: prepared.value,
      replayed: false
    });
    expect(calls.publicPreparationCalls).toHaveLength(1);
    const firstCommand = calls.publicPreparationCalls[0]?.command as {
      operationId: string;
      requestId: string;
      requestHash: string;
      actor: unknown;
    };
    expect(firstCommand.operationId).toBe('booking.public-reservation.prepare');
    expect(firstCommand.requestId).toMatch(
      /^booking\.public-reservation\.prepare:[0-9a-f]{64}$/u
    );
    expect(firstCommand.requestId).not.toContain(input.correlationId);
    expect(firstCommand.actor).toEqual(system);
    expect(firstCommand.requestHash).not.toContain('hold-prepared-1');
    expect(firstCommand.requestHash).not.toContain('quote-prepared-1');

    calls.publicPreparation = { ...prepared, created: false, replayed: true };
    const replay = await service.preparePublicReservation(input);
    expect(replay).toMatchObject({
      ok: true,
      status: 200,
      data: prepared.value,
      replayed: true
    });
    expect(calls.publicPreparationCalls).toHaveLength(2);
    expect(
      (calls.publicPreparationCalls[1]?.command as { requestHash: string })
        .requestHash
    ).toBe(firstCommand.requestHash);

    const preparedProgress = {
      state: 'prepared' as const,
      intake: {
        ...draftIntake,
        state: 'prepared' as const,
        version: 2,
        partyId: 'party-1',
        partyVersion: 1
      },
      hold: prepared.value.hold
    };
    calls.publicPreparation = {
      kind: 'ok',
      value: preparedProgress,
      created: false,
      replayed: true
    };
    expect(await service.preparePublicReservation(input)).toMatchObject({
      ok: true,
      status: 200,
      data: preparedProgress,
      replayed: true
    });
    const confirmedProgress = {
      state: 'confirmed' as const,
      confirmation: {
        reservation: {
          id: 'reservation-prepared-1',
          resourceId: resource.id,
          holdId: 'hold-prepared-1',
          quoteId: 'quote-prepared-1',
          quoteSnapshotHash: 'a'.repeat(64),
          arrival: '2027-08-01',
          departure: '2027-08-03',
          intakeId: draftIntake.id,
          intakeSnapshotHash: 'b'.repeat(64),
          state: 'confirmed' as const,
          confirmedAt: at.toISOString(),
          createdAt: at.toISOString(),
          version: 1,
          updatedAt: at.toISOString()
        },
        durableHandoffProof: {
          id: '11111111-1111-4111-8111-111111111111',
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      }
    };
    calls.publicPreparation = {
      kind: 'ok',
      value: confirmedProgress,
      created: false,
      replayed: true
    };
    expect(await service.preparePublicReservation(input)).toMatchObject({
      ok: true,
      status: 200,
      data: confirmedProgress,
      replayed: true
    });

    const changedInput = { ...input, adults: 3 };
    calls.publicPreparation = { kind: 'conflict' } as never;
    expect(await service.preparePublicReservation(changedInput)).toMatchObject({
      ok: false,
      code: 'conflict'
    });
    expect(
      (calls.publicPreparationCalls.at(-1)?.command as { requestHash: string })
        .requestHash
    ).not.toBe(firstCommand.requestHash);
    const callCount = calls.publicPreparationCalls.length;
    expect(
      await service.preparePublicReservation({
        ...input,
        pricingPaymentMode: 'deposit'
      } as never)
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(calls.publicPreparationCalls).toHaveLength(callCount);

    expect(() =>
      createBookingPublicReservationPreparationService({
        database: {} as never,
        repository: repository(),
        systemActor: { surface: 'admin', systemActorId: 'forged' } as never,
        pricingPaymentMode: 'full',
        publicHoldDurationSeconds: 120
      })
    ).toThrow();
    for (const duration of [59, 901, 120.5]) {
      expect(() =>
        createBookingPublicReservationPreparationService({
          database: {} as never,
          repository: repository(),
          systemActor: system,
          pricingPaymentMode: 'full',
          publicHoldDurationSeconds: duration
        })
      ).toThrow();
    }
  });

  it('accepts the exact replacement envelope and keeps policy content separate from its lock', async () => {
    const calls: { policy?: unknown; policyRequestHashes: string[] } = {
      policyRequestHashes: []
    };
    const service = createBookingAdminService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' }
    });
    const result = await service.replaceReservationPolicy(
      {
        policyId: 'policy-1',
        label: 'Direct booking',
        deposit: {
          mode: 'basis-points',
          basisPoints: 3000,
          dueWithinHours: 24
        },
        balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [
            { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
            { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
          ]
        },
        lockVersion: 4
      },
      'policy-replace-1',
      actor
    );
    expect(result).toMatchObject({ ok: false, code: 'conflict' });
    expect(calls.policy).toEqual({
      policyId: 'policy-1',
      expectedVersion: 4,
      input: {
        label: 'Direct booking',
        deposit: {
          mode: 'basis-points',
          basisPoints: 3000,
          dueWithinHours: 24
        },
        balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
        cancellation: {
          mode: 'tiered',
          refundBasis: 'amount-paid',
          tiers: [
            { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
            { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
          ]
        }
      }
    });
    await service.replaceReservationPolicy(
      {
        policyId: 'policy-1',
        label: 'Direct booking',
        deposit: {
          dueWithinHours: 24,
          basisPoints: 3000,
          mode: 'basis-points'
        },
        balanceDue: { daysBeforeArrival: 7, mode: 'days-before-arrival' },
        cancellation: {
          tiers: [
            { refundBasisPoints: 10000, minimumDaysBeforeArrival: 30 },
            { refundBasisPoints: 0, minimumDaysBeforeArrival: 0 }
          ],
          refundBasis: 'amount-paid',
          mode: 'tiered'
        },
        lockVersion: 4
      },
      'policy-replace-1',
      actor
    );
    expect(calls.policyRequestHashes).toHaveLength(2);
    expect(new Set(calls.policyRequestHashes).size).toBe(1);
  });

  it('validates canonical resource, currency, and half-open Gregorian inputs before repository mutation', async () => {
    const calls: { resource?: unknown; block?: unknown } = {};
    const service = createBookingAdminService({
      database: {} as never,
      repository: repository(calls),
      clock: { now: () => at },
      idFactory: { next: () => 'server-id-1' }
    });
    const good = {
      code: resource.code,
      label: resource.label,
      timezone: resource.timezone,
      currency: resource.currency
    } satisfies BookingResourceCreateInput;
    expect(
      await service.createResource(good, 'request-1', actor)
    ).toMatchObject({ ok: true, status: 201 });
    expect(calls.resource).toEqual(good);
    expect(
      await service.createResource(
        { ...good, id: 'client-chosen' } as BookingResourceCreateInput,
        'request-2',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.updateResource(
        resource.id,
        { ...good, id: 'client-chosen' } as BookingResourceUpdateInput,
        1,
        'request-3',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.createResource(
        { ...good, timezone: 'Europe/Not-A-Timezone' },
        'request-4',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.createResource(
        { ...good, currency: 'pln' },
        'request-5',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.createBlock(
        {
          resourceId: resource.id,
          origin: 'manual',
          sourceCode: 'manual',
          sourceKey: 'block-1',
          startDate: '2026-02-29',
          endDate: '2026-03-01'
        },
        'request-6',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(
      await service.createBlock(
        {
          resourceId: resource.id,
          origin: 'manual',
          sourceCode: 'manual',
          sourceKey: 'block-1',
          startDate: '2028-02-29',
          endDate: '2028-03-01'
        },
        'request-7',
        actor
      )
    ).toMatchObject({ ok: true });
    expect(calls.block).toEqual({
      resourceId: resource.id,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'block-1',
      startDate: '2028-02-29',
      endDate: '2028-03-01'
    });
    expect(
      await service.createBlock(
        {
          resourceId: resource.id,
          origin: 'manual',
          sourceCode: 'manual',
          sourceKey: 'block-2',
          startDate: '2028-03-01',
          endDate: '2028-03-02',
          id: 'client-chosen'
        } as never,
        'request-8',
        actor
      )
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('maps administration and state failures to closed neutral results', async () => {
    const service = createBookingAdminService({
      database: {} as never,
      repository: repository()
    });
    expect(
      await service.readResource(
        { resourceId: resource.id },
        { ...actor, surface: 'other' as never }
      )
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await service.archiveResource(resource.id, 1, 'request-archive', actor)
    ).toMatchObject({ ok: false, code: 'conflict' });
  });

  it('recognizes only bounded transient database causes and opts into duplicate race retries', () => {
    expect(
      isRetryableBookingTransactionError({
        code: 'ER_LOCK_DEADLOCK',
        errno: 1213
      })
    ).toBe(true);
    expect(
      isRetryableBookingTransactionError({
        name: 'DrizzleQueryError',
        cause: { code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205 }
      })
    ).toBe(true);
    expect(
      isRetryableBookingTransactionError({ code: 'ER_DUP_ENTRY', errno: 1062 })
    ).toBe(false);
    expect(
      isRetryableBookingTransactionError(
        { code: 'ER_DUP_ENTRY', errno: 1062 },
        { allowDuplicateRace: true }
      )
    ).toBe(true);
    expect(
      isRetryableBookingTransactionError(
        { code: 'ER_CONSTRAINT', errno: 1451, sqlState: '23000' },
        { allowDuplicateRace: true }
      )
    ).toBe(false);
  });

  it('rejects non-admin staff and guests before invoking Booking handlers', async () => {
    const implementation = bookingService();
    const registry = registryFor(implementation);
    await expect(
      registry.invoke(
        'booking.resource.list',
        {},
        operationContextFromEditor(
          { user: { id: 'editor-1' }, isAdmin: false },
          '127.0.0.1'
        )
      )
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      registry.invoke(
        'booking.resource.list',
        {},
        operationContextFromGuest({
          guestId: 'guest-1',
          sessionId: 'session-1',
          entitlements: [],
          ipAddress: '127.0.0.1'
        })
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(implementation.listResources).not.toHaveBeenCalled();
  });

  it('adapts registry lockVersion into stay lifecycle service expectedVersion', async () => {
    const implementation = bookingService();
    const registry = registryFor(implementation);
    const context = operationContextFromEditor(
      { user: { id: 'admin-1' }, isAdmin: true },
      '2001:db8::1'
    );

    await expect(
      registry.invoke(
        'booking.reservation.check-in',
        {
          reservationId: 'reservation-1',
          requestId: 'stay-check-in-missing-lock'
        },
        context
      )
    ).rejects.toMatchObject({ status: 400, code: 'missing_lock_version' });
    await expect(
      registry.invoke(
        'booking.reservation.complete',
        {
          reservationId: 'reservation-1',
          requestId: 'stay-complete-missing-lock'
        },
        context
      )
    ).rejects.toMatchObject({ status: 400, code: 'missing_lock_version' });
    expect(implementation.checkInReservation).not.toHaveBeenCalled();
    expect(implementation.completeReservation).not.toHaveBeenCalled();

    await registry.invoke(
      'booking.reservation.check-in',
      {
        reservationId: 'reservation-1',
        lockVersion: 2,
        requestId: 'stay-check-in-1'
      },
      context
    );
    await registry.invoke(
      'booking.reservation.complete',
      {
        reservationId: 'reservation-2',
        lockVersion: 3,
        requestId: 'stay-complete-1'
      },
      context
    );

    const trustedActor = {
      userId: 'admin-1',
      ipAddress: '2001:db8::1',
      surface: 'admin'
    };
    expect(implementation.checkInReservation).toHaveBeenCalledWith(
      { reservationId: 'reservation-1', expectedVersion: 2 },
      'stay-check-in-1',
      trustedActor
    );
    expect(implementation.completeReservation).toHaveBeenCalledWith(
      { reservationId: 'reservation-2', expectedVersion: 3 },
      'stay-complete-1',
      trustedActor
    );
  });

  it('rejects direct frontend adapter calls and derives the administrator actor server-side', async () => {
    const implementation = bookingService();
    const registrations = createBookingOperationRegistrations(implementation);
    const listHandler = registrations.find(
      (registration) => registration.id === 'booking.resource.list'
    )!;
    expect(() =>
      listHandler.handler(
        {},
        operationContextFromEditor(
          { user: { id: 'admin-1' }, isAdmin: true },
          '127.0.0.1',
          'frontend'
        )
      )
    ).toThrow();

    await listHandler.handler(
      {},
      operationContextFromCredential(
        {
          id: 'mcp-credential',
          kind: 'app-password',
          userId: 'admin-1',
          clientId: 'client-1',
          name: 'Booking MCP test',
          roles: ['admin'],
          isAdmin: true,
          canPublish: true,
          scopes: ['booking:read'],
          ipAddress: '2001:db8::2',
          token: 'test-token'
        },
        'mcp'
      )
    );
    expect(implementation.listResources).toHaveBeenLastCalledWith(
      {},
      { userId: 'admin-1', ipAddress: '2001:db8::2', surface: 'mcp' }
    );

    const registry = registryFor(implementation);
    await registry.invoke(
      'booking.resource.create',
      {
        input: {
          code: 'seaside-villa',
          label: 'Seaside Villa',
          timezone: 'Europe/Warsaw',
          currency: 'PLN'
        },
        requestId: 'request-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.createResource).toHaveBeenCalledWith(
      {
        code: 'seaside-villa',
        label: 'Seaside Villa',
        timezone: 'Europe/Warsaw',
        currency: 'PLN'
      },
      'request-1',
      { userId: 'admin-1', ipAddress: '2001:db8::1', surface: 'admin' }
    );
    await registry.invoke(
      'booking.hold.create',
      {
        quoteId: 'quote-1',
        expiresAt: '2099-01-01T13:00:00.000Z',
        requestId: 'hold-create-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.createHold).toHaveBeenCalledWith(
      { quoteId: 'quote-1', expiresAt: '2099-01-01T13:00:00.000Z' },
      'hold-create-1',
      { userId: 'admin-1', ipAddress: '2001:db8::1', surface: 'admin' }
    );
    await registry.invoke(
      'booking.hold.extend',
      {
        holdId: 'hold-1',
        lockVersion: 1,
        expiresAt: '2026-08-25T13:00:00.000Z',
        requestId: 'hold-extend-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.extendHold).toHaveBeenCalledWith(
      {
        holdId: 'hold-1',
        lockVersion: 1,
        expiresAt: '2026-08-25T13:00:00.000Z'
      },
      'hold-extend-1',
      { userId: 'admin-1', ipAddress: '2001:db8::1', surface: 'admin' }
    );
  });
});
