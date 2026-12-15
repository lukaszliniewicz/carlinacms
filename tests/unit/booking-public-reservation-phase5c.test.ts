import { describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  bookingPublicReservationLegalFieldName,
  type BookingPublicReservationPolicy
} from '@carlinacms/module-booking/public';
import {
  bookingPublicReservationConfirmOperation,
  bookingPublicReservationOfferOperation
} from '@carlinacms/module-booking/public/definition';
import {
  createBookingPublicReservationConfirmOperationRegistration,
  createBookingPublicReservationOfferOperationRegistration
} from '@carlinacms/module-booking/server/public-operation';
import { issueBookingPublicReservationResumeCarrier } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  parseBookingPublicReservationConfirmForm,
  parseBookingPublicReservationOfferForm
} from '@carlinacms/module-booking/server/public-reservation';
import { createGuardedPublicProtocolContext } from '@carlinacms/sveltekit/server/operation-context';
import type { PublicProtocolFormEntry } from '@carlinacms/sveltekit/server/operations/public-protocol';

const policy: BookingPublicReservationPolicy = Object.freeze({
  policyVersion: '2026-08',
  requiredLegalDocuments: Object.freeze([
    Object.freeze({
      requirementCode: 'terms',
      documentCode: 'booking-terms',
      versionLabel: '2026-08',
      locale: 'en',
      kind: 'acknowledged'
    }),
    Object.freeze({
      requirementCode: 'privacy',
      documentCode: 'booking-privacy',
      versionLabel: '2026-08',
      locale: 'en',
      kind: 'presented'
    })
  ])
});

const entries = (
  values: readonly [string, string][]
): PublicProtocolFormEntry[] =>
  values.map(([name, value]) => ({ name, value }));

function legalEntries(requirement: 'terms' | 'privacy'): [string, string][] {
  const documentCode =
    requirement === 'terms' ? 'booking-terms' : 'booking-privacy';
  const kind = requirement === 'terms' ? 'acknowledged' : 'presented';
  return [
    [
      bookingPublicReservationLegalFieldName(requirement, 'document_code'),
      documentCode
    ],
    [
      bookingPublicReservationLegalFieldName(requirement, 'version_label'),
      '2026-08'
    ],
    [bookingPublicReservationLegalFieldName(requirement, 'locale'), 'en'],
    [bookingPublicReservationLegalFieldName(requirement, 'evidence'), kind]
  ];
}

function offerEntries(
  overrides: readonly [string, string][] = []
): PublicProtocolFormEntry[] {
  const field = BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS;
  const values = new Map<string, string>([
    [field.locale, 'en'],
    [field.arrival, '2030-06-01'],
    [field.departure, '2030-06-08'],
    [field.adults, '2'],
    [field.children, '1'],
    [field.pets, '0']
  ]);
  for (const [name, value] of overrides) values.set(name, value);
  return entries([...values.entries()]);
}

function confirmEntries(
  overrides: readonly [string, string][] = []
): PublicProtocolFormEntry[] {
  const field = BOOKING_PUBLIC_RESERVATION_CONFIRM_FORM_FIELDS;
  const values: [string, string][] = [
    [field.locale, 'en'],
    [field.givenName, 'Jose\u0301'],
    [field.familyName, 'Nowak'],
    [field.email, 'Guest@Example.COM'],
    [field.phone, '+48123456789'],
    [field.streetAddress, 'ul. Główna 1'],
    [field.postalCode, '00-001'],
    [field.locality, 'Warsaw'],
    [field.region, 'Mazowieckie'],
    [field.countryCode, 'pl'],
    [field.specialWishes, '  Prosimy o późny przyjazd.  '],
    ...legalEntries('terms'),
    ...legalEntries('privacy')
  ];
  const merged = new Map(values);
  for (const [name, value] of overrides) merged.set(name, value);
  return entries([...merged.entries()]);
}

function context(operationId: string) {
  return createGuardedPublicProtocolContext(
    operationId,
    '127.0.0.1',
    'booking-123456',
    'booking-phase5c-correlation',
    '2026-08-28T00:00:00.123Z'
  );
}

const carrier = issueBookingPublicReservationResumeCarrier({
  flowId: 'flow-1',
  resourceId: 'resource-1',
  quoteId: 'quote-1',
  quoteSnapshotHash: 'a'.repeat(64),
  holdId: 'hold-1',
  intakeId: 'intake-1',
  correlationId: 'booking-phase5c-correlation',
  locale: 'en',
  lockVersion: 1
});

describe('Booking Phase 5C public reservation contracts', () => {
  it('declares separate stay-only offer and details-only confirmation protocols', () => {
    expect(bookingPublicReservationOfferOperation).toMatchObject({
      id: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
      moduleId: 'booking',
      kind: 'command',
      policy: {
        audiences: ['public-protocol'],
        dataClassification: 'internal',
        sideEffect: 'immediate-live',
        idempotency: 'required',
        publicProtocol: {
          id: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
          transport: 'browser-form',
          externalEffects: 'durable-required',
          browserForm: {
            honeypotField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.honeypot,
            abuseProofField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.abuseProof
          }
        }
      }
    });
    expect(bookingPublicReservationConfirmOperation).toMatchObject({
      id: BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
      moduleId: 'booking',
      kind: 'command',
      policy: {
        audiences: ['public-protocol'],
        dataClassification: 'personal',
        publicProtocol: {
          id: BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
          transport: 'browser-form',
          externalEffects: 'durable-required',
          browserForm: {
            honeypotField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.honeypot,
            abuseProofField:
              BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.abuseProof
          }
        }
      }
    });
    expect('adapters' in bookingPublicReservationOfferOperation).toBe(false);
    expect('adapters' in bookingPublicReservationConfirmOperation).toBe(false);
    expect(BOOKING_PUBLIC_RESERVATION_OFFER_COMPLETION_CODE).toBe(
      'offer_ready'
    );
  });

  it('parses only the six stay facts for an offer and keeps the result immutable', () => {
    const parsed = parseBookingPublicReservationOfferForm(offerEntries());
    expect(parsed).toEqual({
      ok: true,
      value: {
        locale: 'en',
        arrival: '2030-06-01',
        departure: '2030-06-08',
        adults: 2,
        children: 1,
        pets: 0
      }
    });
    if (parsed.ok) {
      expect(Object.isFrozen(parsed.value)).toBe(true);
      expect(JSON.stringify(parsed.value)).not.toMatch(
        /amount|csrf|id|quote|hold|token|resource/i
      );
    }
    expect(
      parseBookingPublicReservationOfferForm(
        offerEntries([['given_name', 'forbidden']])
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationOfferForm(
        offerEntries([['booking_csrf_token', 'forbidden']])
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationOfferForm([
        ...offerEntries(),
        { name: 'adults', value: '3', extra: true } as never
      ])
    ).toEqual({ ok: false, fields: { form: 'invalid' } });
    expect(
      parseBookingPublicReservationOfferForm([
        ...offerEntries(),
        { name: 'adults', value: '3' }
      ])
    ).toEqual({ ok: false, fields: { adults: 'duplicate' } });
  });

  it('retains one-shot-compatible normalization while parsing confirmation details only', () => {
    const parsed = parseBookingPublicReservationConfirmForm(
      confirmEntries(),
      policy
    );
    expect(parsed).toEqual({
      ok: true,
      value: {
        locale: 'en',
        givenName: 'José',
        familyName: 'Nowak',
        email: 'Guest@example.com',
        phone: '+48123456789',
        address: {
          streetAddress: 'ul. Główna 1',
          postalCode: '00-001',
          locality: 'Warsaw',
          region: 'Mazowieckie',
          countryCode: 'PL'
        },
        specialWishes: 'Prosimy o późny przyjazd.',
        legalDocuments: [
          {
            requirementCode: 'terms',
            documentCode: 'booking-terms',
            versionLabel: '2026-08',
            locale: 'en',
            kind: 'acknowledged'
          },
          {
            requirementCode: 'privacy',
            documentCode: 'booking-privacy',
            versionLabel: '2026-08',
            locale: 'en',
            kind: 'presented'
          }
        ]
      }
    });
    if (parsed.ok) {
      expect(Object.isFrozen(parsed.value)).toBe(true);
      expect(Object.isFrozen(parsed.value.address)).toBe(true);
      expect(Object.isFrozen(parsed.value.legalDocuments)).toBe(true);
      expect(JSON.stringify(parsed.value)).not.toMatch(
        /amount|csrf|idempot|quote|hold|reservation|token/i
      );
    }
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['arrival', '2030-06-01']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['adults', '2']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['booking_idempotency_key', 'forbidden']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    const termsEvidence = bookingPublicReservationLegalFieldName(
      'terms',
      'evidence'
    );
    expect(
      parseBookingPublicReservationConfirmForm(
        [...confirmEntries(), { name: termsEvidence, value: 'acknowledged' }],
        policy
      )
    ).toEqual({ ok: false, fields: { [termsEvidence]: 'duplicate' } });
  });

  it('requires exact legal evidence and bounded manual address fields', () => {
    const privacyEvidence = bookingPublicReservationLegalFieldName(
      'privacy',
      'evidence'
    );
    const missingPrivacy = confirmEntries().filter(
      ({ name }) => !name.startsWith('legal.privacy.')
    );
    expect(
      parseBookingPublicReservationConfirmForm(missingPrivacy, policy)
    ).toEqual({ ok: false, fields: { [privacyEvidence]: 'required' } });
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['country_code', 'POL']]),
        policy
      )
    ).toEqual({ ok: false, fields: { country_code: 'out-of-range' } });
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['email', 'not-an-email']]),
        policy
      )
    ).toEqual({ ok: false, fields: { email: 'invalid' } });
    expect(
      parseBookingPublicReservationConfirmForm(
        confirmEntries([['special_wishes', 'x'.repeat(4_001)]]),
        policy
      )
    ).toEqual({ ok: false, fields: { special_wishes: 'out-of-range' } });
  });

  it('returns narrow offer_ready and reservation_confirmed results from trusted bindings', async () => {
    const offerSubmit = vi.fn(async (intent, commandContext) => {
      expect(intent).toEqual({
        locale: 'en',
        arrival: '2030-06-01',
        departure: '2030-06-08',
        adults: 2,
        children: 1,
        pets: 0
      });
      expect(commandContext.correlationId).toBe('booking-phase5c-correlation');
      return {
        ok: true as const,
        data: {
          code: 'offer_ready' as const,
          durableHandoffProof: {
            id: '11111111-1111-4111-8111-111111111111',
            kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
          }
        }
      };
    });
    const offerResolver = vi.fn((input) => {
      expect(input).toEqual({
        entries: offerEntries(),
        previousCarrier: carrier
      });
      return { submitter: { submit: offerSubmit } };
    });
    const offerRegistration =
      createBookingPublicReservationOfferOperationRegistration({
        resolveBinding: offerResolver
      });
    await expect(
      offerRegistration.handler(
        { entries: offerEntries(), previousCarrier: carrier },
        context(BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID)
      )
    ).resolves.toEqual({
      ok: true,
      data: {
        code: 'offer_ready',
        durableHandoffProof: {
          id: '11111111-1111-4111-8111-111111111111',
          kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
        }
      }
    });

    const confirmSubmit = vi.fn(async (intent, _context, submittedCarrier) => {
      expect(intent.locale).toBe('en');
      expect(intent).not.toHaveProperty('arrival');
      expect(submittedCarrier).toBe(carrier);
      return {
        ok: true as const,
        data: {
          code: 'reservation_confirmed' as const,
          durableHandoffProof: {
            id: '22222222-2222-4222-8222-222222222222',
            kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
          }
        }
      };
    });
    const confirmResolver = vi.fn((input) => {
      expect(input).toEqual({ entries: confirmEntries(), carrier });
      return { policy, submitter: { submit: confirmSubmit } };
    });
    const confirmRegistration =
      createBookingPublicReservationConfirmOperationRegistration({
        resolveBinding: confirmResolver
      });
    await expect(
      confirmRegistration.handler(
        { entries: confirmEntries(), carrier },
        context(BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID)
      )
    ).resolves.toMatchObject({
      ok: true,
      data: {
        code: 'reservation_confirmed',
        durableHandoffProof: { id: '22222222-2222-4222-8222-222222222222' }
      }
    });
    expect(offerSubmit).toHaveBeenCalledTimes(1);
    expect(confirmSubmit).toHaveBeenCalledTimes(1);
    expect(offerResolver).toHaveBeenCalledTimes(1);
    expect(confirmResolver).toHaveBeenCalledTimes(1);
  });

  it('fails closed when operation bindings are absent or return unsafe proof/errors', async () => {
    const inertOffer =
      createBookingPublicReservationOfferOperationRegistration();
    await expect(
      inertOffer.handler(
        { entries: offerEntries() },
        context(BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID)
      )
    ).resolves.toEqual({ ok: false });
    const unsafeConfirm =
      createBookingPublicReservationConfirmOperationRegistration({
        policy,
        submitter: {
          submit: async () => ({
            ok: true as const,
            data: {
              code: 'reservation_confirmed' as const,
              durableHandoffProof: {
                id: 'not-a-uuid',
                kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
              }
            }
          })
        }
      });
    await expect(
      unsafeConfirm.handler(
        { entries: confirmEntries(), carrier },
        context(BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID)
      )
    ).resolves.toEqual({ ok: false });
    const unsafeFields =
      createBookingPublicReservationOfferOperationRegistration({
        submitter: {
          submit: async () => ({
            ok: false as const,
            fields: { resource_id: 'invalid' as const }
          })
        }
      });
    await expect(
      unsafeFields.handler(
        { entries: offerEntries() },
        context(BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID)
      )
    ).resolves.toEqual({ ok: false });
    await expect(
      unsafeConfirm.handler(
        { entries: confirmEntries(), carrier: { ...carrier } },
        context(BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID)
      )
    ).resolves.toEqual({ ok: false });
  });
});
