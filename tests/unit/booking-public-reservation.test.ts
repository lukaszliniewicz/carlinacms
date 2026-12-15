import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  bookingPublicReservationLegalFieldName,
  type BookingPublicReservationPolicy
} from '@carlinacms/module-booking/public';
import { bookingPublicReservationSubmitOperation } from '@carlinacms/module-booking/public/definition';
import { createBookingPublicReservationOperationRegistration } from '@carlinacms/module-booking/server/public-operation';
import type { BookingPublicReservationSubmitter } from '@carlinacms/module-booking/server/public-operation';
import {
  bookingLocaleMessageKeys,
  bookingPublicReservationMessageKeys,
  defaultBookingLocaleMessages,
  fallbackBookingLocaleMessages,
  withBookingLocaleMessages
} from '@carlinacms/module-booking';
import {
  BOOKING_PUBLIC_RESERVATION_BOUNDS,
  evaluateBookingPublicReservationNoPaymentEligibility,
  isBookingPublicReservationNoPaymentEligible,
  parseBookingPublicReservationForm
} from '@carlinacms/module-booking/server/public-reservation';
import { createBookingReservationPolicySnapshot } from '@carlinacms/module-booking/server/reservation-policy';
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

function legalEntries(
  requirement: 'terms' | 'privacy',
  documentCode = requirement === 'terms' ? 'booking-terms' : 'booking-privacy',
  versionLabel = '2026-08',
  locale = 'en',
  kind = requirement === 'terms' ? 'acknowledged' : 'presented'
): [string, string][] {
  return [
    [
      bookingPublicReservationLegalFieldName(requirement, 'document_code'),
      documentCode
    ],
    [
      bookingPublicReservationLegalFieldName(requirement, 'version_label'),
      versionLabel
    ],
    [bookingPublicReservationLegalFieldName(requirement, 'locale'), locale],
    [bookingPublicReservationLegalFieldName(requirement, 'evidence'), kind]
  ];
}

function validEntries(
  overrides: readonly [string, string][] = []
): PublicProtocolFormEntry[] {
  const field = BOOKING_PUBLIC_RESERVATION_FORM_FIELDS;
  const base: [string, string][] = [
    [field.locale, 'en'],
    [field.arrival, '2030-06-01'],
    [field.departure, '2030-06-08'],
    [field.adults, '2'],
    [field.children, '1'],
    [field.pets, '0'],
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
  const values = new Map(base);
  for (const [name, value] of overrides) values.set(name, value);
  return entries([...values.entries()]);
}

function noPaymentPolicy() {
  return createBookingReservationPolicySnapshot({
    id: 'policy-1',
    resourceId: 'resource-1',
    version: 1,
    label: 'No payment',
    deposit: { mode: 'none' },
    balanceDue: { mode: 'on-arrival' },
    cancellation: { mode: 'non-refundable' }
  });
}

function guardedContext(
  idempotencyKey = 'booking-123456',
  receivedAt = '2026-08-24T00:00:00.123Z'
) {
  return createGuardedPublicProtocolContext(
    BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
    '127.0.0.1',
    idempotencyKey,
    'booking-correlation-123',
    receivedAt
  );
}

describe('Booking public reservation contract', () => {
  it('declares one public browser-form operation and no negative audiences/adapters', () => {
    expect(bookingPublicReservationSubmitOperation.policy).toMatchObject({
      audiences: ['public-protocol'],
      scopes: [],
      sideEffect: 'immediate-live',
      idempotency: 'required',
      optimisticLock: false,
      dataClassification: 'personal',
      automation: 'automatic',
      publicProtocol: {
        id: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
        transport: 'browser-form',
        origin: 'same-origin-required',
        csrf: 'required',
        abuseProtection: 'required',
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
    });
    expect('adapters' in bookingPublicReservationSubmitOperation).toBe(false);
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, crmCmsModule, bookingCmsModule]
    });
    const operation = registry.getOperation(
      BOOKING_PUBLIC_RESERVATION_OPERATION_ID
    );
    expect(operation).toMatchObject(bookingPublicReservationSubmitOperation);
    expect(operation?.policy?.audiences).toEqual(['public-protocol']);
    expect(BOOKING_PUBLIC_RESERVATION_LEGAL_REQUIREMENTS).toEqual([
      'terms',
      'privacy'
    ]);
  });

  it('registers a complete neutral localized reservation-form message namespace', () => {
    expect(bookingCmsModule.messageNamespaces).toHaveLength(1);
    expect(bookingCmsModule.messageNamespaces?.[0]).toMatchObject({
      id: 'booking.ui',
      moduleId: 'booking',
      keys: bookingLocaleMessageKeys,
      defaultMessages: defaultBookingLocaleMessages
    });
    expect(new Set(Object.keys(defaultBookingLocaleMessages.en))).toEqual(
      new Set(bookingLocaleMessageKeys)
    );
    expect(new Set(Object.keys(defaultBookingLocaleMessages.pl))).toEqual(
      new Set(bookingLocaleMessageKeys)
    );
    expect(new Set(Object.values(bookingPublicReservationMessageKeys))).toEqual(
      new Set(
        bookingLocaleMessageKeys.filter((key) =>
          key.startsWith('booking.publicReservation.')
        )
      )
    );
    expect(Object.isFrozen(bookingPublicReservationMessageKeys)).toBe(true);
    expect(
      fallbackBookingLocaleMessages('pl')[
        bookingPublicReservationMessageKeys.title
      ]
    ).toBe('Zapytaj o pobyt');
    expect(
      withBookingLocaleMessages({}, 'pl')[
        bookingPublicReservationMessageKeys.title
      ]
    ).toBe('Zapytaj o pobyt');
    expect(
      withBookingLocaleMessages(
        {
          [bookingPublicReservationMessageKeys.title]: 'Custom title'
        },
        'missing'
      )[bookingPublicReservationMessageKeys.title]
    ).toBe('Custom title');
  });

  it('parses a canonical form, applies NFC normalization, and keeps tokens/identities out', () => {
    const parsed = parseBookingPublicReservationForm(validEntries(), policy);
    expect(parsed).toEqual({
      ok: true,
      value: {
        locale: 'en',
        arrival: '2030-06-01',
        departure: '2030-06-08',
        adults: 2,
        children: 1,
        pets: 0,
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
      expect(JSON.stringify(parsed.value)).not.toMatch(
        /csrf|idempot|resource|quote|hold|request|correlation|party|receipt/i
      );
      expect(Object.isFrozen(parsed.value)).toBe(true);
      expect(Object.isFrozen(parsed.value.address)).toBe(true);
      expect(Object.isFrozen(parsed.value.legalDocuments)).toBe(true);
    }
  });

  it('rejects caller-controlled payment and transport/identity fields', () => {
    expect(
      parseBookingPublicReservationForm(
        validEntries([['payment', 'full']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([['booking_csrf_token', 'forged']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([['resource_id', 'forged']]),
        policy
      )
    ).toEqual({ ok: false, fields: { form: 'unknown-field' } });
  });

  it('rejects duplicates, controls, and malformed or out-of-order bounded fields', () => {
    const field = BOOKING_PUBLIC_RESERVATION_FORM_FIELDS;
    expect(
      parseBookingPublicReservationForm(
        [...validEntries(), { name: field.email, value: 'again@example.com' }],
        policy
      )
    ).toMatchObject({ ok: false, fields: { email: 'duplicate' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.familyName, 'Bad\u0000Name']]),
        policy
      )
    ).toMatchObject({
      ok: false,
      fields: { family_name: 'control-character' }
    });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.arrival, '2030-02-30']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { arrival: 'invalid' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.departure, '2030-05-31']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { departure: 'invalid' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.departure, '2041-01-01']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { departure: 'out-of-range' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.adults, '0']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { adults: 'out-of-range' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([
          [
            field.children,
            String(BOOKING_PUBLIC_RESERVATION_BOUNDS.children + 1)
          ]
        ]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { children: 'out-of-range' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.pets, '3']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { pets: 'out-of-range' } });
  });

  it('rejects malformed email, phone, country, postal address, and oversized wishes', () => {
    const field = BOOKING_PUBLIC_RESERVATION_FORM_FIELDS;
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.email, 'not-an-email']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { email: 'invalid' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.phone, '48123456789']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { phone: 'invalid' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.countryCode, 'POL']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { country_code: 'out-of-range' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[field.postalCode, '']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { postal_code: 'required' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([
          [
            field.specialWishes,
            'x'.repeat(
              BOOKING_PUBLIC_RESERVATION_BOUNDS.specialWishesCharacters + 1
            )
          ]
        ]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { special_wishes: 'out-of-range' } });
  });

  it('requires exact, unique terms/privacy document tuples and evidence kinds', () => {
    const termsDocument = bookingPublicReservationLegalFieldName(
      'terms',
      'document_code'
    );
    const privacyEvidence = bookingPublicReservationLegalFieldName(
      'privacy',
      'evidence'
    );
    expect(
      parseBookingPublicReservationForm(
        validEntries([[termsDocument, 'wrong']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { [termsDocument]: 'mismatch' } });
    expect(
      parseBookingPublicReservationForm(
        validEntries([[privacyEvidence, 'acknowledged']]),
        policy
      )
    ).toMatchObject({ ok: false, fields: { [privacyEvidence]: 'mismatch' } });
    const missingPrivacy = validEntries().filter(
      ({ name }) => !name.startsWith('legal.privacy.')
    );
    expect(
      parseBookingPublicReservationForm(missingPrivacy, policy)
    ).toMatchObject({ ok: false, fields: { [privacyEvidence]: 'required' } });
    expect(
      parseBookingPublicReservationForm(
        [...validEntries(), { name: privacyEvidence, value: 'presented' }],
        policy
      )
    ).toMatchObject({ ok: false, fields: { [privacyEvidence]: 'duplicate' } });
  });

  it('allows only an immutable no-payment reservation policy', () => {
    const eligible = noPaymentPolicy();
    expect(
      evaluateBookingPublicReservationNoPaymentEligibility(eligible)
    ).toEqual({
      ok: true,
      paymentMode: 'none'
    });
    expect(isBookingPublicReservationNoPaymentEligible(eligible)).toBe(true);
    const depositRequired = createBookingReservationPolicySnapshot({
      ...eligible,
      deposit: { mode: 'basis-points', basisPoints: 1, dueWithinHours: 24 }
    });
    expect(
      evaluateBookingPublicReservationNoPaymentEligibility(depositRequired)
    ).toEqual({ ok: false, code: 'payment-required' });
    expect(
      evaluateBookingPublicReservationNoPaymentEligibility({ ...eligible })
    ).toEqual({ ok: false, code: 'invalid-policy' });
  });

  it('requires a genuinely guarded context and returns only a safe handoff result', async () => {
    const submit = vi.fn<BookingPublicReservationSubmitter['submit']>(
      async (_intent, context) => {
        expect(context).toEqual({
          correlationId: 'booking-correlation-123',
          idempotencyKey: 'booking-123456',
          receivedAt: '2026-08-24T00:00:00.123Z'
        });
        expect(Object.isFrozen(context)).toBe(true);
        return {
          ok: true as const,
          data: {
            code: BOOKING_PUBLIC_RESERVATION_COMPLETION_CODE,
            durableHandoffProof: {
              id: '11111111-1111-4111-8111-111111111111',
              kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
            }
          }
        };
      }
    );
    const registration = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: { submit }
    });
    await expect(
      registration.handler(
        { entries: validEntries() },
        {
          surface: 'public-protocol',
          principal: {
            kind: 'public-protocol',
            protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
            correlationId: 'forged',
            ipAddress: '127.0.0.1'
          },
          idempotencyKey: 'booking-123456'
        }
      )
    ).rejects.toThrow(/guarded public-protocol context/i);

    for (const mutate of [
      (context: Record<string, unknown>) => {
        delete context.receivedAt;
      },
      (context: Record<string, unknown>) => {
        context.receivedAt = '2026-08-24T00:00:00+00:00';
      },
      (context: Record<string, unknown>) => {
        context.unexpected = true;
      },
      (context: Record<string, unknown>) => {
        (context.principal as Record<string, unknown>).unexpected = true;
      }
    ]) {
      const forged = guardedContext() as unknown as Record<string, unknown>;
      mutate(forged);
      await expect(
        registration.handler({ entries: validEntries() }, forged as never)
      ).rejects.toThrow(/guarded public-protocol context/i);
    }

    await expect(
      registration.handler(
        { entries: validEntries() },
        createGuardedPublicProtocolContext(
          BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          '127.0.0.1',
          'booking-123456',
          'booking/correlation'
        )
      )
    ).rejects.toThrow(/guarded public-protocol context/i);
    const result = await registration.handler(
      { entries: validEntries() },
      guardedContext()
    );
    expect(result).toEqual({
      ok: true,
      data: {
        code: 'reservation_confirmed',
        durableHandoffProof: {
          id: '11111111-1111-4111-8111-111111111111',
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      }
    });
    expect(submit).toHaveBeenCalledTimes(1);
    const unsafe = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: {
        submit: async () => ({
          ok: true as const,
          data: {
            code: 'reservation_confirmed',
            durableHandoffProof: {
              id: '22222222-2222-4222-8222-222222222222',
              kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
              reservationId: 'must-not-cross'
            }
          } as never
        })
      }
    });
    await expect(
      unsafe.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
    const wrongProof = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: {
        submit: async () => ({
          ok: true as const,
          data: {
            code: 'reservation_confirmed',
            durableHandoffProof: {
              id: 'not-a-uuid',
              kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
            }
          }
        })
      }
    });
    await expect(
      wrongProof.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
    const unsafeFields = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: {
        submit: async () => ({
          ok: false as const,
          fields: { secret_provider_field: 'invalid' as const }
        })
      }
    });
    await expect(
      unsafeFields.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
    const failing = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: {
        submit: async () => {
          throw new Error('provider detail');
        }
      }
    });
    await expect(
      failing.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
  });

  it('keeps the default inert and resolves a lazy policy/submitter tuple once per invocation', async () => {
    const submitA = vi.fn(async () => ({
      ok: true as const,
      data: {
        code: 'reservation_confirmed' as const,
        durableHandoffProof: {
          id: '33333333-3333-4333-8333-333333333333',
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      }
    }));
    const submitB = vi.fn(async () => ({
      ok: true as const,
      data: {
        code: 'reservation_confirmed' as const,
        durableHandoffProof: {
          id: '44444444-4444-4444-8444-444444444444',
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      }
    }));
    const resolver = vi
      .fn()
      .mockReturnValueOnce({ policy, submitter: { submit: submitA } })
      .mockReturnValueOnce(
        Promise.resolve({ policy, submitter: { submit: submitB } })
      );
    const registration = createBookingPublicReservationOperationRegistration({
      resolveBinding: resolver
    });

    expect(resolver).not.toHaveBeenCalled();
    const first = await registration.handler(
      { entries: validEntries() },
      guardedContext()
    );
    const second = await registration.handler(
      { entries: validEntries() },
      guardedContext()
    );
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(resolver).toHaveBeenNthCalledWith(1, { entries: validEntries() });
    expect(resolver).toHaveBeenNthCalledWith(2, { entries: validEntries() });
    expect(submitA).toHaveBeenCalledTimes(1);
    expect(submitB).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({
      ok: true,
      data: {
        durableHandoffProof: { id: '33333333-3333-4333-8333-333333333333' }
      }
    });
    expect(second).toMatchObject({
      ok: true,
      data: {
        durableHandoffProof: { id: '44444444-4444-4444-8444-444444444444' }
      }
    });

    const inert = createBookingPublicReservationOperationRegistration();
    await expect(
      inert.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
  });

  it('rethrows only a classifier-approved opaque failure and contains all other failures', async () => {
    const transientCause = new Error('site-owned transient failure');
    const transient = createBookingPublicReservationOperationRegistration({
      resolveBinding: () => ({
        policy,
        submitter: {
          submit: async () => {
            throw transientCause;
          }
        },
        isTransientFailure: (cause) => cause === transientCause
      })
    });
    await expect(
      transient.handler({ entries: validEntries() }, guardedContext())
    ).rejects.toBe(transientCause);

    const ordinary = createBookingPublicReservationOperationRegistration({
      policy,
      submitter: {
        submit: async () => {
          throw new Error('ordinary failure');
        }
      },
      isTransientFailure: () => false
    });
    await expect(
      ordinary.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });

    const classifierFailure =
      createBookingPublicReservationOperationRegistration({
        policy,
        submitter: {
          submit: async () => {
            throw new Error('provider failure');
          }
        },
        isTransientFailure: () => {
          throw new Error('classifier failure');
        }
      });
    await expect(
      classifierFailure.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
  });

  it('fails closed for resolver errors and malformed binding tuples', async () => {
    const resolverFailure = createBookingPublicReservationOperationRegistration(
      {
        resolveBinding: () => {
          throw new Error('configuration failure');
        }
      }
    );
    await expect(
      resolverFailure.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });

    const malformed = createBookingPublicReservationOperationRegistration({
      resolveBinding: () =>
        ({
          policy,
          submitter: { submit: 'not-a-function' }
        }) as never
    });
    await expect(
      malformed.handler({ entries: validEntries() }, guardedContext())
    ).resolves.toEqual({ ok: false });
  });
});
