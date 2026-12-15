import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createBookingPublicReservationOfferHandoffProof,
  isBookingPublicReservationResumeCarrier,
  issueBookingPublicReservationResumeCarrier,
  normalizeBookingPublicReservationResumeLocale,
  normalizeBookingPublicReservationResumeTokenMaterial
} from '@carlinacms/module-booking/server/public-reservation-resume';
import { createBookingPublicReservationResumeService } from '@carlinacms/module-booking/server/service';
import { BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND } from '@carlinacms/module-booking/public';

describe('Booking public reservation resume foundation', () => {
  it('keeps every immutable 0012 artifact checksum aligned in the current Booking chain', async () => {
    const bookingRoot = path.resolve('packages/modules/booking');
    const packageJson = JSON.parse(
      await readFile(path.join(bookingRoot, 'package.json'), 'utf8')
    ) as {
      carlinacms: { schemaVersion: number };
    };
    const manifest = JSON.parse(
      await readFile(path.join(bookingRoot, 'migrations/manifest.json'), 'utf8')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0012'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0012',
      file: 'migrations/0012-public-payment-resume-flows.sql',
      dependsOn: ['@carlinacms/module-booking:0011'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 12 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
      }
    });
    const artifacts = [
      { file: migration?.file, checksum: migration?.checksum },
      migration?.safety?.preflight,
      migration?.safety?.postflight,
      migration?.safety?.rollback,
      migration?.safety?.postRollback,
      migration?.adoption?.postflight
    ];
    for (const artifact of artifacts) {
      const contents = await readFile(
        path.join(bookingRoot, artifact.file),
        'utf8'
      );
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
  });

  it('keeps the v12 migration contract aggregate-safe, exact, and rollback-guarded', async () => {
    const migrationRoot = path.resolve('packages/modules/booking/migrations');
    const [
      apply,
      preflight,
      postflight,
      adoption,
      rollback,
      postRollback,
      verifier
    ] = await Promise.all([
      readFile(
        path.join(migrationRoot, '0012-public-payment-resume-flows.sql'),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0012-public-payment-resume-flows.preflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0012-public-payment-resume-flows.postflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0012-public-payment-resume-flows.adoption-postflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0012-public-payment-resume-flows.rollback.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0012-public-payment-resume-flows.post-rollback.sql'
        ),
        'utf8'
      ),
      readFile(path.resolve('scripts/verify-booking-migration-sql.mjs'), 'utf8')
    ]);
    expect(adoption).toBe(postflight);
    expect(apply).toContain(
      'booking_payment_holds_resume_identity_unique UNIQUE (resource_id, id, quote_id, quote_snapshot_hash)'
    );
    expect(apply).toContain(
      'ADD COLUMN payment_hold_id VARCHAR(36) NULL AFTER hold_id'
    );
    expect(apply).toContain(
      'ADD COLUMN payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id'
    );
    expect(apply).toContain(
      'ADD COLUMN details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id'
    );
    expect(apply).toContain(
      "ADD COLUMN stage VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'offer-review' AFTER state"
    );
    expect(apply).toContain(
      'booking_public_resume_flows_payment_hold_fk FOREIGN KEY (resource_id, payment_hold_id, quote_id, quote_snapshot_hash)'
    );
    expect(apply).toContain(
      "booking_public_resume_flows_payment_correlation_ck CHECK (payment_public_protocol_correlation_id IS NULL OR payment_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$')"
    );
    expect(apply).toContain(
      "booking_public_resume_flows_details_correlation_ck CHECK (details_public_protocol_correlation_id IS NULL OR details_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$')"
    );
    expect(apply).toContain(
      "booking_public_resume_flows_payment_stage_ck CHECK ((stage = 'offer-review' AND payment_hold_id IS NULL AND payment_public_protocol_correlation_id IS NULL) OR (stage = 'payment-pending' AND payment_hold_id IS NOT NULL AND payment_public_protocol_correlation_id IS NOT NULL AND details_public_protocol_correlation_id IS NOT NULL))"
    );
    expect(preflight).toContain('carlinacms_0011_booking_expected_checks');
    expect(preflight).toContain('booking_0012_preflight_guard_ck');
    expect(preflight).toContain(
      "column_name IN ('payment_hold_id', 'payment_public_protocol_correlation_id', 'details_public_protocol_correlation_id', 'stage')) = 0"
    );
    expect(preflight).toContain(
      "index_name = 'booking_payment_holds_resume_identity_unique') = 0"
    );
    expect(postflight).toContain('carlinacms_0011_booking_expected_checks');
    expect(postflight).toContain('carlinacms_0012_resume_oracle');
    expect(postflight).toContain('carlinacms_0012_payment_hold_index_oracle');
    expect(postflight).toContain(
      "booking_payment_holds_resume_identity_unique', 0, 4, 'quote_snapshot_hash'"
    );
    expect(postflight).toContain('foreign_key_expected_count');
    expect(postflight).toContain('check_expected_count');
    expect(postflight).toContain('booking_0012_postflight_guard_ck');
    expect(postflight).toContain(
      "@booking_0012_engine IN ('mariadb-11.8', 'mysql-8.4')"
    );
    for (const [label, validation] of [
      ['preflight', preflight],
      ['postflight', postflight],
      ['adoption postflight', adoption],
      ['post rollback', postRollback]
    ] as const) {
      expect(validation.match(/\bAS ok\b/g), label).toHaveLength(1);
      expect(validation, label).toContain('SELECT 1 AS v11_aggregate_ready');
    }
    expect(postflight).toContain(
      'collation_name = (SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())'
    );
    expect(postflight).toContain(
      "= _ascii'ascii_bin' COLLATE ascii_bin\n        THEN _ascii'ascii:ascii_bin' COLLATE ascii_bin"
    );
    expect(postflight).not.toContain(
      'WHEN RIGHT(CONVERT(LOWER(COALESCE(CONVERT(c.collation_name'
    );
    expect(postRollback).toContain('carlinacms_0011_booking_expected_checks');
    expect(postRollback).toContain('booking_0012_post_rollback_guard_ck');
    expect(postRollback).toContain(
      "index_name = 'booking_payment_holds_resume_identity_unique') = 0"
    );
    for (const destructiveStep of [
      'drop_checks',
      'drop_fk',
      'drop_indexes',
      'drop_columns',
      'drop_parent_identity'
    ]) {
      expect(rollback).toMatch(
        new RegExp(
          `SET @booking_0012_rollback_${destructiveStep} = IF\\([\\s\\S]{0,700}'DO 0'`
        )
      );
      expect(rollback).toContain(
        `PREPARE booking_0012_rollback_${destructiveStep}_stmt FROM @booking_0012_rollback_${destructiveStep};`
      );
    }
    expect(rollback).toContain('booking_0012_rollback_guard_ck');
    expect(
      rollback.indexOf('CREATE TEMPORARY TABLE carlinacms_0012_rollback_guard')
    ).toBeGreaterThan(rollback.indexOf('UNLOCK TABLES;'));
    expect(verifier).toContain(
      "const v12 = await migrationFiles('0012-public-payment-resume-flows');"
    );
    expect(verifier).toContain(
      'return candidates.length === 1 ? candidates[0] : undefined;'
    );
    expect(verifier).toContain('Booking 0012 exact v12 adoption postflight');
    expect(verifier).toContain('Booking 0012 guarded payment-stage rollback');
    expect(verifier).toContain(
      'Booking 0012 adoption rejects missing payment-hold resume identity key'
    );
  });

  it('accepts only bounded purpose-separated keyed token material', () => {
    expect(
      normalizeBookingPublicReservationResumeTokenMaterial({
        keyId: 'resume-key-v1',
        hash: 'a'.repeat(64)
      })
    ).toEqual({ keyId: 'resume-key-v1', hash: 'a'.repeat(64) });
    expect(() =>
      normalizeBookingPublicReservationResumeTokenMaterial({
        keyId: 'bad key',
        hash: 'a'.repeat(64)
      })
    ).toThrow();
    expect(() =>
      normalizeBookingPublicReservationResumeTokenMaterial({
        keyId: 'resume-key-v1',
        hash: 'A'.repeat(64)
      })
    ).toThrow();
    expect(() =>
      normalizeBookingPublicReservationResumeTokenMaterial({
        keyId: 'resume-key-v1',
        hash: 'a'.repeat(64),
        rawToken: 'never'
      })
    ).toThrow();
    expect(normalizeBookingPublicReservationResumeLocale('pl-PL')).toBe(
      'pl-PL'
    );
    expect(() =>
      normalizeBookingPublicReservationResumeLocale(' pl ')
    ).toThrow();
  });

  it('issues a nominal server carrier rather than accepting structurally forged input', () => {
    const carrier = issueBookingPublicReservationResumeCarrier({
      flowId: '550e8400-e29b-41d4-a716-446655440000',
      resourceId: 'resource-1',
      quoteId: 'quote-1',
      quoteSnapshotHash: 'b'.repeat(64),
      holdId: 'hold-1',
      intakeId: 'intake-1',
      correlationId: 'public.correlation-1',
      locale: 'en',
      lockVersion: 1
    });
    expect(isBookingPublicReservationResumeCarrier(carrier)).toBe(true);
    expect(Object.isFrozen(carrier)).toBe(true);
    expect(isBookingPublicReservationResumeCarrier({ ...carrier })).toBe(false);
    expect(
      isBookingPublicReservationResumeCarrier(
        JSON.parse(JSON.stringify(carrier))
      )
    ).toBe(false);
    expect(createBookingPublicReservationOfferHandoffProof(carrier)).toEqual({
      id: carrier.flowId,
      kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
    });
    expect(() =>
      createBookingPublicReservationOfferHandoffProof({ ...carrier })
    ).toThrow();
  });

  it('keeps review-capability construction free of bearer hashes and PII fields', () => {
    const carrier = issueBookingPublicReservationResumeCarrier({
      flowId: '550e8400-e29b-41d4-a716-446655440000',
      resourceId: 'resource-1',
      quoteId: 'quote-1',
      quoteSnapshotHash: 'c'.repeat(64),
      holdId: 'hold-1',
      intakeId: 'intake-1',
      correlationId: 'c-1',
      locale: 'en',
      lockVersion: 1
    });
    expect(JSON.stringify(carrier)).not.toMatch(
      /token|hash.*resume|email|phone|address|given|family|party/i
    );
  });

  it('keeps revocation and offer-stage expiry on the public-payment aggregate lock order', async () => {
    const source = await readFile(
      path.resolve('packages/modules/booking/src/server/repository.ts'),
      'utf8'
    );
    const revoke = source.slice(
      source.indexOf('async revokePublicReservationResumeFlow'),
      source.indexOf('async materializeExpiredPublicReservationResumeFlows')
    );
    const expiry = source.slice(
      source.indexOf('async materializeExpiredPublicReservationResumeFlows'),
      source.indexOf('async pruneTerminalPublicReservationResumeFlows')
    );
    for (const [name, section] of [
      ['revoke', revoke],
      ['expiry', expiry]
    ] as const) {
      const probe = section.indexOf(
        name === 'revoke' ? 'flowProbe' : 'const candidates'
      );
      const resource = section.indexOf('lockedResource');
      const intake = section.indexOf('lockedReservationIntake');
      const hold = section.indexOf('lockedHold');
      const flow = section.indexOf(".for('update')", hold);
      expect(
        probe,
        `${name} starts from an unlocked identity/work-list probe`
      ).toBeGreaterThanOrEqual(0);
      expect(resource, `${name} locks the resource`).toBeGreaterThan(probe);
      expect(intake, `${name} locks intake after resource`).toBeGreaterThan(
        resource
      );
      expect(hold, `${name} locks offer hold after intake`).toBeGreaterThan(
        intake
      );
      expect(flow, `${name} locks the resume flow last`).toBeGreaterThan(hold);
      expect(section.slice(probe, resource)).not.toContain(".for('update')");
    }
  });

  it('allows a paid-policy stay offer without weakening direct public confirmation', async () => {
    const source = await readFile(
      path.resolve('packages/modules/booking/src/server/repository.ts'),
      'utf8'
    );
    const confirmation = source.slice(
      source.indexOf('const confirmPreparedReservation = async'),
      source.indexOf('async preparePublicReservation(')
    );
    const preparation = source.slice(
      source.indexOf('async preparePublicReservation('),
      source.indexOf('async resolvePublicReservationResumeFlow(')
    );
    expect(confirmation.replace(/\s+/gu, '')).toContain(
      '!evaluateBookingPublicReservationNoPaymentEligibility(quoteValue.snapshot.reservationPolicy).ok'
    );
    expect(preparation.replace(/\s+/gu, '')).toContain(
      "if(!offerEligibility.ok&&offerEligibility.code!=='payment-required')"
    );
    expect(preparation.replace(/\s+/gu, '')).not.toContain(
      '!evaluateBookingPublicReservationNoPaymentEligibility(policy).ok'
    );
  });

  it('maps malformed resume token material and locale to the established invalid-input response', async () => {
    const service = createBookingPublicReservationResumeService({
      database: {} as never,
      systemActor: { surface: 'system', systemActorId: 'booking-system' },
      pricingPaymentMode: 'deposit',
      publicHoldDurationSeconds: 300,
      repository: {
        resolvePublicReservationResumeFlow: async () => ({
          kind: 'not-found' as const
        })
      } as never
    });
    await expect(
      service.resolvePublicReservationResume(
        { keyId: 'bad key', hash: 'a'.repeat(64) },
        'en'
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
    await expect(
      service.resolvePublicReservationResume(
        { keyId: 'key-v1', hash: 'a'.repeat(64) },
        ' en '
      )
    ).resolves.toMatchObject({
      ok: false,
      status: 400,
      code: 'invalid-input'
    });
  });
});
