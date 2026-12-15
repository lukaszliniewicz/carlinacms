import { describe, expect, it } from 'vitest';
import {
  BOOKING_GUEST_SNAPSHOT_VERSION,
  BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION,
  BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION,
  bookingGuestSnapshotHash,
  bookingReservationIntakeSnapshotHash,
  bookingSpecialWishesHash,
  canonicalizeBookingGuestSnapshot,
  canonicalizeBookingReservationIntakeValue,
  createBookingGuestSnapshot,
  createBookingLegalReceiptSnapshot,
  createBookingReservationIntakeBundle,
  createBookingReservationIntakeSnapshot,
  isBookingGuestSnapshot,
  isBookingLegalReceiptSnapshot,
  isBookingReservationIntakeSnapshot,
  normalizeBookingSpecialWishes,
  rehydrateBookingGuestSnapshot,
  rehydrateBookingLegalReceiptSnapshot,
  rehydrateBookingReservationIntakeSnapshot,
  serializeBookingGuestSnapshot,
  serializeBookingLegalReceiptSnapshot,
  serializeBookingReservationIntakeSnapshot,
  serializeBookingSpecialWishes
} from '@carlinacms/module-booking/server/reservation-intake';

function guestInput(overrides: Record<string, unknown> = {}) {
  return {
    snapshotId: 'guest-snapshot-random-01',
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
    },
    ...overrides
  };
}

function guest() {
  return createBookingGuestSnapshot(guestInput());
}

function receiptInput(overrides: Record<string, unknown> = {}) {
  return {
    requirementCode: 'terms-and-conditions',
    receipt: {
      receiptId: 'receipt-1',
      subjectId: 'reservation-1',
      partyId: 'party-1',
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-08-01',
      locale: 'pl-PL',
      contentHash: 'a'.repeat(64),
      kind: 'acknowledged',
      channel: 'web',
      requestId: 'receipt-request-1',
      occurredAt: '2026-08-26T10:20:30.000Z',
      recordedAt: '2026-08-26T10:20:31.000Z',
      correlationId: 'booking-correlation-1'
    },
    ...overrides
  };
}

function legalReceipt(overrides: Record<string, unknown> = {}) {
  const input = receiptInput(overrides);
  return createBookingLegalReceiptSnapshot(input as never);
}

function identity(overrides: Record<string, unknown> = {}) {
  return {
    id: 'reservation-1',
    resourceId: 'resource-1',
    holdId: 'hold-1',
    quoteId: 'quote-1',
    quoteSnapshotHash: 'b'.repeat(64),
    arrival: '2026-09-01',
    departure: '2026-09-05',
    partyId: 'party-1',
    partyVersion: 3,
    ...overrides
  };
}

function bundleInput(overrides: Record<string, unknown> = {}) {
  return {
    ...identity(),
    guestSnapshot: guest(),
    legalReceipts: [legalReceipt()],
    ...overrides
  };
}

describe('booking reservation intake snapshot contracts', () => {
  it('canonicalizes keys recursively while preserving array order', () => {
    const first = { z: 1, a: { y: 2, x: [3, 2] } };
    const second = { a: { x: [3, 2], y: 2 }, z: 1 };
    expect(canonicalizeBookingGuestSnapshot(guest())).toContain(
      `"${BOOKING_GUEST_SNAPSHOT_VERSION}"`
    );
    expect(canonicalizeBookingReservationIntakeValue(first)).toBe(
      canonicalizeBookingReservationIntakeValue(second)
    );
    expect(
      canonicalizeBookingReservationIntakeValue({
        ...first,
        a: { ...first.a, x: [2, 3] }
      })
    ).not.toBe(canonicalizeBookingReservationIntakeValue(second));
    expect(() =>
      createBookingGuestSnapshot({
        ...guestInput(),
        address: { ...guestInput().address, extra: true }
      } as never)
    ).toThrow();
    expect(bookingSpecialWishesHash('first')).not.toBe(
      bookingSpecialWishesHash('second')
    );
  });

  it('freezes every returned and rehydrated child', () => {
    const currentGuest = guest();
    const guestSerialized = serializeBookingGuestSnapshot(currentGuest);
    const guestRoundTrip = rehydrateBookingGuestSnapshot(
      JSON.parse(guestSerialized.json),
      guestSerialized.hash
    );
    const currentLegal = legalReceipt();
    const legalSerialized = serializeBookingLegalReceiptSnapshot(currentLegal);
    const legalRoundTrip = rehydrateBookingLegalReceiptSnapshot(
      JSON.parse(legalSerialized.json),
      legalSerialized.hash
    );
    const bundle = createBookingReservationIntakeBundle(bundleInput());
    const rootSerialized = bundle.serializations.root;
    const rootRoundTrip = rehydrateBookingReservationIntakeSnapshot(
      JSON.parse(rootSerialized.json),
      rootSerialized.hash
    );
    expect(Object.isFrozen(currentGuest)).toBe(true);
    expect(Object.isFrozen(currentGuest.address)).toBe(true);
    expect(Object.isFrozen(guestRoundTrip.address)).toBe(true);
    expect(Object.isFrozen(currentLegal)).toBe(true);
    expect(Object.isFrozen(legalRoundTrip.receipt)).toBe(true);
    expect(Object.isFrozen(bundle.root.legalReceiptReferences)).toBe(true);
    expect(Object.isFrozen(rootRoundTrip.legalReceiptReferences)).toBe(true);
    expect(Object.isFrozen(bundle.serializations.legalReceipts)).toBe(true);
  });

  it('rejects tampered hashes and malformed canonical values on rehydration', () => {
    const currentGuest = guest();
    const serialized = serializeBookingGuestSnapshot(currentGuest);
    expect(() =>
      rehydrateBookingGuestSnapshot(JSON.parse(serialized.json), '0'.repeat(64))
    ).toThrow();
    expect(() =>
      rehydrateBookingGuestSnapshot(
        { ...JSON.parse(serialized.json), givenName: 'Tampered' },
        serialized.hash
      )
    ).toThrow();
    expect(() =>
      serializeBookingGuestSnapshot({
        ...currentGuest,
        email: undefined
      } as never)
    ).toThrow();
    expect(() => serializeBookingSpecialWishes(BigInt(1))).toThrow();
  });

  it('rejects guest bounds, controls, malformed contact data, and address extras', () => {
    const invalid = [
      { snapshotId: '' },
      { partyId: 'p'.repeat(121) },
      { partyVersion: 0 },
      { partyVersion: 2_147_483_648 },
      { preferredLocale: 'pl/PL' },
      { preferredLocale: 'p' },
      { givenName: 'Anna\u0000' },
      { familyName: ' Kowalska' },
      { email: 'not-an-email' },
      { email: 'anna..kowalska@example.com' },
      { email: 'a'.repeat(321) + '@example.com' },
      { phone: '+48 123456789' },
      { phone: '+0123456789' },
      { address: { ...guestInput().address, countryCode: 'pl' } },
      { address: { ...guestInput().address, countryCode: 'POL' } },
      { address: { ...guestInput().address, extra: 'nope' } },
      {
        address: {
          streetAddress: 'a',
          postalCode: 'b',
          locality: 'c',
          countryCode: 'PL',
          region: undefined
        }
      }
    ];
    for (const item of invalid)
      expect(() =>
        createBookingGuestSnapshot({ ...guestInput(), ...item } as never)
      ).toThrow();
    expect(isBookingGuestSnapshot({ ...guest(), unexpected: true })).toBe(
      false
    );
  });

  it('validates legal wrapper fields independently of Consent', () => {
    const current = legalReceipt();
    expect(current.snapshotVersion).toBe(
      BOOKING_LEGAL_RECEIPT_SNAPSHOT_VERSION
    );
    expect(isBookingLegalReceiptSnapshot(current)).toBe(true);
    const invalid: unknown[] = [
      { ...current, requirementCode: 'Not-route-safe' },
      {
        ...current,
        receipt: { ...current.receipt, contentHash: 'A'.repeat(64) }
      },
      { ...current, receipt: { ...current.receipt, channel: 'whatsapp' } },
      {
        ...current,
        receipt: { ...current.receipt, occurredAt: '2026-08-26T10:20:30Z' }
      },
      {
        ...current,
        receipt: { ...current.receipt, occurredAt: '0999-12-31T23:59:59.999Z' }
      },
      {
        ...current,
        receipt: { ...current.receipt, recordedAt: '0000-01-01T00:00:00.000Z' }
      },
      {
        ...current,
        receipt: { ...current.receipt, recordedAt: '2026-08-26T10:20:29.000Z' }
      },
      {
        ...current,
        receipt: { ...current.receipt, documentCode: 'terms code' }
      },
      { ...current, receipt: { ...current.receipt, extra: true } }
    ];
    for (const item of invalid)
      expect(() =>
        serializeBookingLegalReceiptSnapshot(item as never)
      ).toThrow();
  });

  it('rejects malformed intake identity, dates, hashes, and duplicate references', () => {
    const current = createBookingReservationIntakeBundle(bundleInput()).root;
    expect(current.snapshotVersion).toBe(
      BOOKING_RESERVATION_INTAKE_SNAPSHOT_VERSION
    );
    const invalid: unknown[] = [
      { ...current, arrival: '2026-02-30' },
      { ...current, departure: current.arrival },
      { ...current, quoteSnapshotHash: 'not-a-hash' },
      { ...current, guestSnapshotHash: 'F'.repeat(64) },
      {
        ...current,
        legalReceiptReferences: [
          { ...current.legalReceiptReferences[0], extra: true }
        ]
      },
      { ...current, unwanted: 'raw PII' }
    ];
    for (const item of invalid)
      expect(isBookingReservationIntakeSnapshot(item)).toBe(false);
    expect(() =>
      serializeBookingReservationIntakeSnapshot(invalid[0] as never)
    ).toThrow();
    expect(() =>
      createBookingReservationIntakeSnapshot({
        ...current,
        legalReceiptReferences: [
          current.legalReceiptReferences[0],
          current.legalReceiptReferences[0]
        ]
      } as never)
    ).toThrow();
  });

  it('requires matching party, subject, and shared receipt correlation', () => {
    expect(() =>
      createBookingReservationIntakeBundle(
        bundleInput({ partyId: 'party-2' } as never)
      )
    ).toThrow();
    expect(() =>
      createBookingReservationIntakeBundle(
        bundleInput({
          legalReceipts: [
            legalReceipt({
              receipt: {
                ...legalReceipt().receipt,
                subjectId: 'other-reservation'
              }
            })
          ]
        })
      )
    ).toThrow();
    expect(() =>
      createBookingReservationIntakeBundle(
        bundleInput({
          legalReceipts: [
            legalReceipt({
              receipt: { ...legalReceipt().receipt, partyId: 'party-2' }
            })
          ]
        })
      )
    ).toThrow();
    expect(() =>
      createBookingReservationIntakeBundle(
        bundleInput({
          legalReceipts: [
            legalReceipt(),
            legalReceipt({
              requirementCode: 'privacy-notice',
              receipt: {
                ...legalReceipt().receipt,
                receiptId: 'receipt-2',
                requestId: 'receipt-request-2',
                correlationId: 'other-correlation'
              }
            })
          ]
        })
      )
    ).toThrow();
  });

  it('derives ordered unique legal references and excludes wishes from the root hash', () => {
    const first = createBookingReservationIntakeBundle(
      bundleInput({
        legalReceipts: [
          legalReceipt(),
          legalReceipt({
            requirementCode: 'privacy-notice',
            receipt: {
              ...legalReceipt().receipt,
              receiptId: 'receipt-2',
              requestId: 'receipt-request-2'
            }
          })
        ]
      })
    );
    const second = createBookingReservationIntakeBundle(
      bundleInput({
        legalReceipts: [
          legalReceipt(),
          legalReceipt({
            requirementCode: 'privacy-notice',
            receipt: {
              ...legalReceipt().receipt,
              receiptId: 'receipt-2',
              requestId: 'receipt-request-2'
            }
          })
        ]
      })
    );
    expect(
      first.root.legalReceiptReferences.map((item) => item.requirementCode)
    ).toEqual(['terms-and-conditions', 'privacy-notice']);
    expect(bookingReservationIntakeSnapshotHash(first.root)).toBe(
      bookingReservationIntakeSnapshotHash(second.root)
    );
    expect(serializeBookingSpecialWishes('No feather pillows').hash).not.toBe(
      serializeBookingSpecialWishes('Late arrival').hash
    );
    expect(first.serializations.root.hash).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('salts guest and root hashes with the opaque guest snapshot ID', () => {
    const first = createBookingReservationIntakeBundle(bundleInput());
    const second = createBookingReservationIntakeBundle(
      bundleInput({
        guestSnapshot: createBookingGuestSnapshot(
          guestInput({ snapshotId: 'guest-snapshot-random-02' })
        )
      })
    );
    expect(bookingGuestSnapshotHash(first.guest)).not.toBe(
      bookingGuestSnapshotHash(second.guest)
    );
    expect(first.serializations.guest.hash).not.toBe(
      second.serializations.guest.hash
    );
    expect(first.serializations.root.hash).not.toBe(
      second.serializations.root.hash
    );
    expect(first.serializations.root.json).not.toContain(
      'guest-snapshot-random-01'
    );
  });

  it('normalizes wishes without widening the allowed control/size contract', () => {
    expect(normalizeBookingSpecialWishes('  first\r\nsecond\rthird  ')).toBe(
      'first\nsecond\nthird'
    );
    expect(normalizeBookingSpecialWishes('first\tsecond\nthird')).toBe(
      'first\tsecond\nthird'
    );
    expect(() => normalizeBookingSpecialWishes(' \r\n ')).toThrow();
    expect(() => normalizeBookingSpecialWishes('bad\u0000text')).toThrow();
    expect(() => normalizeBookingSpecialWishes('x'.repeat(4_001))).toThrow();
    expect(() => normalizeBookingSpecialWishes('😀'.repeat(4_001))).toThrow();
  });
});
