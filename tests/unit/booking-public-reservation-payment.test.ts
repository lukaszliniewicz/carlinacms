import { describe, expect, it, vi } from 'vitest';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
  bookingPublicReservationPreparePaymentDetailsOperation,
  bookingPublicReservationPaymentOperation
} from '@carlinacms/module-booking/public';
import {
  createBookingPublicReservationPaymentOperationRegistration,
  createBookingPublicReservationPreparePaymentDetailsOperationRegistration
} from '@carlinacms/module-booking/server/public-operation';
import {
  createBookingPublicReservationPaymentDetailsHandoffProof,
  createBookingPublicReservationPaymentHandoffProof,
  issueBookingPublicReservationResumeCarrier
} from '@carlinacms/module-booking/server/public-reservation-resume';
import { issueBookingPaymentCollectionSelection } from '@carlinacms/module-booking/server/payment-collection';
import { createGuardedPublicProtocolContext } from '@carlinacms/sveltekit/server/operation-context';

const carrier = issueBookingPublicReservationResumeCarrier({
  flowId: '11111111-1111-4111-8111-111111111111',
  resourceId: 'resource-1',
  quoteId: 'quote-1',
  quoteSnapshotHash: 'a'.repeat(64),
  holdId: 'hold-1',
  intakeId: 'intake-1',
  correlationId: 'booking-payment-correlation',
  locale: 'en',
  lockVersion: 2
});
const collection = issueBookingPaymentCollectionSelection({
  method: 'hosted-online',
  policyId: 'hosted-online-villa',
  policyVersion: 1,
  policyHash: 'b'.repeat(64),
  paymentHoldDurationSeconds: 2 * 60 * 60
});

function context() {
  return createGuardedPublicProtocolContext(
    BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
    '127.0.0.1',
    'booking-payment-idempotency',
    'booking-payment-correlation',
    '2026-08-29T00:00:00.123Z'
  );
}

describe('Booking public reservation payment operation', () => {
  it('keeps payment details as a separate parser-equivalent public operation', async () => {
    expect(
      bookingPublicReservationPreparePaymentDetailsOperation
    ).toMatchObject({
      id: BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
      policy: {
        audiences: ['public-protocol'],
        dataClassification: 'personal',
        publicProtocol: {
          browserForm: {
            honeypotField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.honeypot,
            abuseProofField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.abuseProof
          }
        }
      }
    });
    const operationContext = createGuardedPublicProtocolContext(
      BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
      '127.0.0.1',
      'booking-details-idempotency',
      'booking-details-correlation',
      '2026-08-29T00:00:00.123Z'
    );
    const submit = vi.fn(async (_intent, received, submittedCarrier) => {
      expect(received.correlationId).toBe('booking-details-correlation');
      expect(submittedCarrier).toBe(carrier);
      return {
        ok: true as const,
        data: {
          code: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
          durableHandoffProof:
            createBookingPublicReservationPaymentDetailsHandoffProof(carrier)
        }
      };
    });
    const registration =
      createBookingPublicReservationPreparePaymentDetailsOperationRegistration({
        policy: {
          policyVersion: 'v1',
          requiredLegalDocuments: [
            {
              requirementCode: 'terms',
              documentCode: 'terms',
              versionLabel: '1',
              locale: 'en',
              kind: 'acknowledged'
            },
            {
              requirementCode: 'privacy',
              documentCode: 'privacy',
              versionLabel: '1',
              locale: 'en',
              kind: 'presented'
            }
          ]
        },
        submitter: { submit }
      });
    const entries = [
      ['locale', 'en'],
      ['given_name', 'Alicja'],
      ['family_name', 'Guest'],
      ['email', 'guest@example.com'],
      ['phone', '+48123456789'],
      ['street_address', '1 Test Street'],
      ['postal_code', '00-001'],
      ['locality', 'Warsaw'],
      ['country_code', 'PL'],
      ['legal.terms.document_code', 'terms'],
      ['legal.terms.version_label', '1'],
      ['legal.terms.locale', 'en'],
      ['legal.terms.evidence', 'acknowledged'],
      ['legal.privacy.document_code', 'privacy'],
      ['legal.privacy.version_label', '1'],
      ['legal.privacy.locale', 'en'],
      ['legal.privacy.evidence', 'presented']
    ].map(([name, value]) => ({ name, value }));
    await expect(
      registration.handler({ entries, carrier }, operationContext)
    ).resolves.toEqual({
      ok: true,
      data: {
        code: 'payment_details_ready',
        durableHandoffProof: {
          id: carrier.flowId,
          kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
        }
      }
    });
    await expect(
      registration.handler({ entries: [], carrier }, operationContext)
    ).resolves.toEqual({
      ok: false,
      fields: { locale: 'required' }
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('declares an internal guarded browser-form operation and registers it', () => {
    expect(bookingPublicReservationPaymentOperation).toMatchObject({
      id: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
      moduleId: 'booking',
      kind: 'command',
      policy: {
        audiences: ['public-protocol'],
        scopes: [],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'internal',
        automation: 'automatic',
        publicProtocol: {
          id: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
          transport: 'browser-form',
          origin: 'same-origin-required',
          csrf: 'required',
          abuseProtection: 'required',
          errorDisclosure: 'field-validation-only',
          externalEffects: 'durable-required',
          browserForm: {
            csrfField: BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.csrf,
            idempotencyKeyField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.idempotencyKey,
            honeypotField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.honeypot,
            abuseProofField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.abuseProof
          }
        }
      }
    });
    expect('adapters' in bookingPublicReservationPaymentOperation).toBe(false);
    expect(bookingCmsModule.operations).toContain(
      bookingPublicReservationPaymentOperation
    );
    expect(
      JSON.stringify(bookingPublicReservationPaymentOperation)
    ).not.toMatch(/provider|schedule|hold|resource|amount|currency/i);
  });

  it('creates a flow-bound payment proof and rejects an unbranded carrier', () => {
    expect(createBookingPublicReservationPaymentHandoffProof(carrier)).toEqual({
      id: carrier.flowId,
      kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
    });
    expect(() =>
      createBookingPublicReservationPaymentHandoffProof({ ...carrier })
    ).toThrow();
  });

  it('accepts only an empty guarded form, the exact branded carrier, and a nominal collection policy', async () => {
    const submit = vi.fn(
      async (commandContext, submittedCarrier, submittedCollection) => {
        expect(commandContext).toEqual({
          correlationId: 'booking-payment-correlation',
          idempotencyKey: 'booking-payment-idempotency',
          receivedAt: '2026-08-29T00:00:00.123Z'
        });
        expect(Object.keys(commandContext)).toEqual([
          'correlationId',
          'idempotencyKey',
          'receivedAt'
        ]);
        expect(submittedCarrier).toBe(carrier);
        expect(submittedCollection).toBe(collection);
        return {
          ok: true as const,
          data: {
            code: BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
            durableHandoffProof:
              createBookingPublicReservationPaymentHandoffProof(carrier)
          }
        };
      }
    );
    const registration =
      createBookingPublicReservationPaymentOperationRegistration({
        submitter: { submit }
      });

    await expect(
      registration.handler({ entries: [], carrier, collection }, context())
    ).resolves.toEqual({
      ok: true,
      data: {
        code: 'payment_ready',
        durableHandoffProof: {
          id: carrier.flowId,
          kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
        }
      }
    });
    expect(submit).toHaveBeenCalledTimes(1);

    for (const input of [
      { entries: [{ name: 'provider', value: 'stripe' }], carrier },
      { entries: [], carrier: { ...carrier }, collection },
      { entries: [], carrier, collection: { ...collection } },
      { entries: [], carrier, collection, extra: true },
      { entries: [] },
      { entries: [], carrier: undefined, collection }
    ]) {
      await expect(
        registration.handler(input as never, context())
      ).resolves.toEqual({ ok: false });
    }
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('requires the exact guarded context and fails closed for unsafe results', async () => {
    const registration =
      createBookingPublicReservationPaymentOperationRegistration({
        submitter: {
          submit: async () => ({
            ok: true as const,
            data: {
              code: BOOKING_PUBLIC_RESERVATION_PAYMENT_COMPLETION_CODE,
              durableHandoffProof: {
                id: carrier.flowId,
                kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
                providerAttemptId: 'must-not-cross'
              }
            } as never
          })
        }
      });
    await expect(
      registration.handler({ entries: [], carrier, collection }, {
        surface: 'public-protocol',
        principal: {
          kind: 'public-protocol',
          protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
          correlationId: carrier.correlationId,
          ipAddress: '127.0.0.1'
        },
        idempotencyKey: 'booking-payment-idempotency'
      } as never)
    ).rejects.toThrow(/guarded public-protocol context/i);
    await expect(
      registration.handler({ entries: [], carrier, collection }, context())
    ).resolves.toEqual({ ok: false });

    for (const result of [
      {
        ok: true,
        data: {
          code: 'payment_ready',
          durableHandoffProof: {
            id: 'not-a-uuid',
            kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
          }
        }
      },
      {
        ok: true,
        data: {
          code: 'payment_ready',
          durableHandoffProof: { id: carrier.flowId, kind: 'wrong-kind' }
        }
      },
      {
        ok: true,
        data: {
          code: 'payment_ready',
          durableHandoffProof: {
            id: carrier.flowId,
            kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND
          }
        },
        provider: 'stripe'
      },
      { ok: false, fields: { provider: 'invalid' } },
      null
    ]) {
      const unsafe = createBookingPublicReservationPaymentOperationRegistration(
        {
          submitter: { submit: async () => result as never }
        }
      );
      await expect(
        unsafe.handler({ entries: [], carrier, collection }, context())
      ).resolves.toEqual({ ok: false });
    }
  });

  it('rethrows only classifier-approved transient failures', async () => {
    const transientCause = new Error('retryable provider failure');
    const transient =
      createBookingPublicReservationPaymentOperationRegistration({
        submitter: {
          submit: async () => {
            throw transientCause;
          }
        },
        isTransientFailure: (cause) => cause === transientCause
      });
    await expect(
      transient.handler({ entries: [], carrier, collection }, context())
    ).rejects.toBe(transientCause);

    const ordinary = createBookingPublicReservationPaymentOperationRegistration(
      {
        submitter: {
          submit: async () => {
            throw new Error('provider detail');
          }
        },
        isTransientFailure: () => false
      }
    );
    await expect(
      ordinary.handler({ entries: [], carrier, collection }, context())
    ).resolves.toEqual({ ok: false });

    const classifierFailure =
      createBookingPublicReservationPaymentOperationRegistration({
        submitter: {
          submit: async () => {
            throw new Error('provider detail');
          }
        },
        isTransientFailure: () => {
          throw new Error('classifier detail');
        }
      });
    await expect(
      classifierFailure.handler({ entries: [], carrier, collection }, context())
    ).resolves.toEqual({ ok: false });
  });
});
