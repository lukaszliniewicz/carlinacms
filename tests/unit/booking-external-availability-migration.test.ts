import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const bookingRoot = path.resolve('packages/modules/booking');
const migrationRoot = path.join(bookingRoot, 'migrations');

describe('Booking external availability migration', () => {
  it('keeps current schema v22 and every immutable 0013 artifact checksum aligned', async () => {
    const packageJson = JSON.parse(
      await readFile(path.join(bookingRoot, 'package.json'), 'utf8')
    ) as {
      carlinacms: { schemaVersion: number };
    };
    const manifest = JSON.parse(
      await readFile(path.join(migrationRoot, 'manifest.json'), 'utf8')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };

    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0013'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0013',
      file: 'migrations/0013-external-availability-channels.sql',
      dependsOn: ['@carlinacms/module-booking:0012'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 13 },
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

  it('keeps the v13 extension exact, drift-sensitive, and rollback-guarded', async () => {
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
        path.join(migrationRoot, '0013-external-availability-channels.sql'),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0013-external-availability-channels.preflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0013-external-availability-channels.postflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0013-external-availability-channels.adoption-postflight.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0013-external-availability-channels.rollback.sql'
        ),
        'utf8'
      ),
      readFile(
        path.join(
          migrationRoot,
          '0013-external-availability-channels.post-rollback.sql'
        ),
        'utf8'
      ),
      readFile(path.resolve('scripts/verify-booking-migration-sql.mjs'), 'utf8')
    ]);

    expect(adoption).toBe(postflight);
    expect(apply).toContain(
      'MODIFY COLUMN source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL'
    );
    expect(apply).toContain(
      'ADD COLUMN source_revision BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER source_key'
    );
    expect(apply).toContain(
      'ADD COLUMN source_evidence_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER source_revision'
    );
    expect(apply).toContain(
      'ADD COLUMN source_observed_at DATETIME(6) NULL AFTER source_evidence_hash'
    );
    expect(apply).toContain('booking_blocks_source_evidence_ck CHECK');
    expect(apply).toContain("origin = 'manual' AND source_revision = 0");
    expect(apply).toContain(
      "origin = 'external' AND CHAR_LENGTH(source_code) <= 64"
    );

    expect(preflight).toContain('booking_0013_preflight_guard_ck');
    expect(preflight).toContain("column_type = 'varchar(191)'");
    expect(preflight).toContain(
      "column_name IN ('source_revision', 'source_evidence_hash', 'source_observed_at')"
    );
    expect(preflight.match(/\bAS ok\b/g)).toHaveLength(1);

    expect(postflight).toContain('booking_0013_postflight_guard_ck');
    expect(postflight).toContain('carlinacms_0013_contract_oracle');
    expect(postflight).toContain("'_utf8mb4', '')");
    expect(postflight).toContain("'_latin1', '')");
    expect(postflight).toContain("'_ascii', '')");
    expect(postflight).toContain(
      'ee2c2028d07e364d875d5a5c2325bb58bb1550aee80715e96fc64151022a2aea'
    );
    expect(postflight).toContain(
      '86a348d38b8a2b5381da56aef5739ebc26b84812fff5696c396e48ae7758f8f2'
    );
    expect(postflight.match(/\bAS ok\b/g)).toHaveLength(1);

    for (const step of ['drop_check', 'drop_columns', 'restore_source_key']) {
      expect(rollback).toContain(`SET @booking_0013_rollback_${step} = IF(`);
      expect(rollback).toContain(
        `PREPARE booking_0013_rollback_${step}_stmt FROM @booking_0013_rollback_${step};`
      );
    }
    expect(rollback.match(/'DO 0'/g)).toHaveLength(3);
    expect(
      rollback.indexOf('LOCK TABLES booking_availability_blocks WRITE;')
    ).toBeLessThan(rollback.indexOf('SET @booking_0013_rollback_safe'));
    expect(rollback.indexOf('booking_0013_rollback_guard_ck')).toBeGreaterThan(
      rollback.indexOf('UNLOCK TABLES;')
    );
    expect(postRollback).toContain('booking_0013_post_rollback_guard_ck');
    expect(postRollback).toContain("column_type = 'varchar(191)'");

    expect(verifier).toContain(
      "const v13 = await migrationFiles('0013-external-availability-channels');"
    );
    expect(verifier).toContain(
      'Booking 0013 adoption rejects source-key width drift'
    );
    expect(verifier).toContain(
      'Booking 0013 adoption rejects weakened source-evidence CHECK'
    );
    expect(verifier).toContain(
      'Booking 0013 guarded external-evidence rollback'
    );
  });
});
