import { describe, expect, it, vi } from 'vitest';
import { readBookingConfiguration } from '@carlinacms/module-booking/server/configuration';

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

function configuredBookingEnvironment(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
      'booking-operations@example.invalid',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.invalid',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-current',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'booking-current', key: testKey(16) },
      { id: 'booking-retiring', key: testKey(17) }
    ]),
    ...overrides
  };
}

describe('Booking server configuration', () => {
  it('uses a server-only purpose- and key-id-separated intake evidence protector', async () => {
    const configuration = readBookingConfiguration(
      configuredBookingEnvironment()
    );
    expect(configuration.legalHoldReasonCode).toBe('booking-retention-v1');
    expect(configuration.communication).toEqual({
      internalRecipient: 'booking-operations@example.invalid',
      internalLocale: 'en',
      messageIdDomain: 'example.invalid',
      retentionDays: 30
    });
    expect(Object.isFrozen(configuration.communication)).toBe(true);
    const first = await configuration.intakeEvidenceProtector.protect({
      purpose: 'reservation-intake-prepare',
      canonicalEvidence: '{"intake":"example"}'
    });
    const replay = await configuration.intakeEvidenceProtector.protect({
      purpose: 'reservation-intake-prepare',
      canonicalEvidence: '{"intake":"example"}'
    });

    expect(first.currentKey).toMatch(/^[a-f0-9]{64}$/u);
    expect(first.activeKeys).toHaveLength(2);
    expect(first.activeKeys[0]).toBe(first.currentKey);
    expect(first).toEqual(replay);
    const changedEvidence = await configuration.intakeEvidenceProtector.protect(
      {
        purpose: 'reservation-intake-prepare',
        canonicalEvidence: '{"intake":"changed"}'
      }
    );
    expect(changedEvidence.currentKey).not.toBe(first.currentKey);
    expect(JSON.stringify(configuration)).not.toContain(testKey(16));
    expect(JSON.stringify(configuration)).not.toContain(testKey(17));
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
            { id: 'booking-current', key: testKey(16) },
            { id: 'booking-retiring', key: testKey(16) }
          ])
        })
      )
    ).toThrow(/key material must be unique/u);
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
            { id: 'booking-current', key: 'weak' }
          ])
        })
      )
    ).toThrow(/Booking configuration is invalid/u);
  });

  it('uses an isolated, rotating keyed protector for trusted intake evidence', async () => {
    const configuration = readBookingConfiguration(
      configuredBookingEnvironment()
    );
    expect(configuration.legalHoldReasonCode).toBe('booking-retention-v1');
    expect(configuration.communication).toEqual({
      internalRecipient: 'booking-operations@example.invalid',
      internalLocale: 'en',
      messageIdDomain: 'example.invalid',
      retentionDays: 30
    });
    expect(Object.isFrozen(configuration.communication)).toBe(true);
    const protectedEvidence =
      await configuration.intakeEvidenceProtector.protect({
        purpose: 'reservation-intake-prepare',
        canonicalEvidence: '{"intake":"combined"}'
      });
    expect(protectedEvidence.currentKey).toMatch(/^[a-f0-9]{64}$/u);
    expect(protectedEvidence.activeKeys[0]).toBe(protectedEvidence.currentKey);
    expect(protectedEvidence.activeKeys).toHaveLength(2);
    expect(JSON.stringify(configuration)).not.toContain(testKey(16));
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
            { id: 'booking-current', key: testKey(16) },
            { id: 'booking-current', key: testKey(17) }
          ])
        })
      )
    ).toThrow(/Booking configuration is invalid/u);
  });

  it('preserves the supported German communication locale', () => {
    const configuration = readBookingConfiguration(
      configuredBookingEnvironment({
        BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'de'
      })
    );
    expect(configuration.communication.internalLocale).toBe('de');
  });

  it('fails closed for the generated communication placeholders', () => {
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
            'replace-with-internal-recipient',
          BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN:
            'replace-with-message-id-domain'
        })
      )
    ).toThrow(/Booking configuration is invalid/u);
  });

  it.each([
    [
      'missing recipient',
      { BOOKING_COMMUNICATION_INTERNAL_RECIPIENT: undefined }
    ],
    ['unsupported locale', { BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'fr' }],
    [
      'invalid domain',
      { BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'not a domain' }
    ],
    [
      'non-canonical retention',
      { BOOKING_COMMUNICATION_RETENTION_DAYS: '030' }
    ],
    ['out-of-range retention', { BOOKING_COMMUNICATION_RETENTION_DAYS: '3651' }]
  ])('rejects %s communication configuration', (_label, overrides) => {
    expect(() =>
      readBookingConfiguration(configuredBookingEnvironment(overrides))
    ).toThrow(/Booking configuration is invalid/u);
  });

  it.each([
    ['missing active id', { BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: undefined }],
    ['missing keyring', { BOOKING_INTAKE_EVIDENCE_KEYS_JSON: undefined }],
    ['malformed keyring', { BOOKING_INTAKE_EVIDENCE_KEYS_JSON: '{' }],
    [
      'too many keys',
      {
        BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
          { id: 'one', key: testKey(16) },
          { id: 'two', key: testKey(17) },
          { id: 'three', key: testKey(18) },
          { id: 'four', key: testKey(19) },
          { id: 'five', key: testKey(20) }
        ])
      }
    ],
    [
      'duplicate key ids',
      {
        BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
          { id: 'booking-current', key: testKey(16) },
          { id: 'booking-current', key: testKey(17) }
        ])
      }
    ],
    [
      'padded key',
      {
        BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
          { id: 'booking-current', key: `${testKey(16)}=` }
        ])
      }
    ],
    ['unknown active key', { BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'missing' }]
  ])('rejects %s intake evidence configuration', (_label, overrides) => {
    expect(() =>
      readBookingConfiguration(configuredBookingEnvironment(overrides))
    ).toThrow(/Booking configuration is invalid/u);
  });

  it.each([
    ['missing reason code', undefined],
    ['uppercase reason code', 'Booking-retention-v1'],
    ['underscore reason code', 'booking_retention_v1'],
    ['trailing hyphen reason code', 'booking-retention-'],
    ['overlong reason code', `booking-${'x'.repeat(64)}`]
  ])('rejects %s', (_label, reasonCode) => {
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_LEGAL_HOLD_REASON_CODE: reasonCode
        })
      )
    ).toThrow(/Booking configuration is invalid/u);
  });

  it('claims the intake evidence keys in key-ring order', () => {
    const claimKeys = vi.fn();
    readBookingConfiguration(configuredBookingEnvironment(), claimKeys);
    expect(claimKeys).toHaveBeenCalledTimes(1);
    expect(claimKeys).toHaveBeenCalledWith('booking.intake-evidence', [
      Buffer.from(testKey(16), 'base64url'),
      Buffer.from(testKey(17), 'base64url')
    ]);
  });

  it('claims nothing when validation fails', () => {
    const claimKeys = vi.fn();
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_LEGAL_HOLD_REASON_CODE: 'Booking-retention-v1'
        }),
        claimKeys
      )
    ).toThrow(/Booking configuration is invalid/u);
    expect(claimKeys).not.toHaveBeenCalled();
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'fr'
        }),
        claimKeys
      )
    ).toThrow(/Booking configuration is invalid/u);
    expect(claimKeys).not.toHaveBeenCalled();
  });

  it('keeps the configured current key first when rotating intake evidence keys', async () => {
    const configuration = readBookingConfiguration(
      configuredBookingEnvironment({
        BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-retiring',
        BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
          { id: 'booking-current', key: testKey(16) },
          { id: 'booking-retiring', key: testKey(17) }
        ])
      })
    );
    const rotated = await configuration.intakeEvidenceProtector.protect({
      purpose: 'reservation-intake-prepare',
      canonicalEvidence: '{"intake":"rotation"}'
    });
    expect(rotated.activeKeys[0]).toBe(rotated.currentKey);
    expect(rotated.activeKeys).toHaveLength(2);
    expect(rotated.activeKeys[0]).not.toBe(rotated.activeKeys[1]);
  });

  it('rejects missing or weak combined-profile intake evidence configuration', () => {
    expect(() => readBookingConfiguration({})).toThrow(
      /Booking configuration is invalid/u
    );
    expect(() =>
      readBookingConfiguration(
        configuredBookingEnvironment({
          BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
            {
              id: 'booking-current',
              key: 'weak'
            }
          ])
        })
      )
    ).toThrow(/Booking configuration is invalid/u);
  });
});
