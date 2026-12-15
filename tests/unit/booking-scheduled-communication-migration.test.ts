import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import { bookingScheduledMailDispatches } from '../../packages/modules/booking/src/server/db-schema';

const packageRoot = path.resolve('packages/modules/booking');
const migrationName = '0019-scheduled-communications';

async function readBooking(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

function expectSourceContains(source: string, fragment: string) {
  expect(source.replace(/\s+/gu, '')).toContain(fragment.replace(/\s+/gu, ''));
}

const expectedColumns = [
  'id',
  'party_id',
  'topic',
  'recipient_kind',
  'recipient',
  'locale',
  'template_id',
  'template_version',
  'template_hash',
  'rendered_subject',
  'rendered_text',
  'rendered_hash',
  'message_id',
  'deduplication_key',
  'correlation_id',
  'outbox_job_id',
  'dispatch_state',
  'send_started_at',
  'send_attempt_id',
  'failure_code',
  'accepted_at',
  'provider_message_reference',
  'crm_recorded_at',
  'privacy_state',
  'privacy_version',
  'retention_expires_at',
  'payload_redacted_at',
  'created_at',
  'basis',
  'resource_id',
  'intake_id',
  'reservation_id',
  'payment_schedule_id',
  'payment_schedule_item_id',
  'payment_hold_id',
  'source_hash',
  'policy_version',
  'policy_hash',
  'available_at',
  'eligible_until'
] as const;

const expectedChecks = [
  'booking_scheduled_mail_dispatches_id_uuid_ck',
  'booking_scheduled_mail_dispatches_party_nonblank_ck',
  'booking_scheduled_mail_dispatches_topic_ck',
  'booking_scheduled_mail_dispatches_recipient_kind_ck',
  'booking_scheduled_mail_dispatches_topic_recipient_kind_ck',
  'booking_scheduled_mail_dispatches_recipient_email_ck',
  'booking_scheduled_mail_dispatches_locale_ck',
  'booking_scheduled_mail_dispatches_template_id_ck',
  'booking_scheduled_mail_dispatches_template_version_ck',
  'booking_scheduled_mail_dispatches_template_hash_ck',
  'booking_scheduled_mail_dispatches_rendered_subject_size_ck',
  'booking_scheduled_mail_dispatches_rendered_text_size_ck',
  'booking_scheduled_mail_dispatches_rendered_hash_ck',
  'booking_scheduled_mail_dispatches_message_id_ck',
  'booking_scheduled_mail_dispatches_deduplication_key_ck',
  'booking_scheduled_mail_dispatches_correlation_id_ck',
  'booking_scheduled_mail_dispatches_outbox_job_nonblank_ck',
  'booking_scheduled_mail_dispatches_state_ck',
  'booking_scheduled_mail_dispatches_acceptance_ck',
  'booking_scheduled_mail_dispatches_send_attempt_ck',
  'booking_scheduled_mail_dispatches_failure_code_ck',
  'booking_scheduled_mail_dispatches_send_lifecycle_ck',
  'booking_scheduled_mail_dispatches_provider_reference_ck',
  'booking_scheduled_mail_dispatches_crm_recorded_ck',
  'booking_scheduled_mail_dispatches_privacy_state_ck',
  'booking_scheduled_mail_dispatches_privacy_version_ck',
  'booking_scheduled_mail_dispatches_privacy_payload_ck',
  'booking_scheduled_mail_dispatches_basis_linkage_ck',
  'booking_scheduled_mail_dispatches_basis_ck',
  'booking_scheduled_mail_dispatches_reservation_nonblank_ck',
  'booking_scheduled_mail_dispatches_source_hash_ck',
  'booking_scheduled_mail_dispatches_policy_version_ck',
  'booking_scheduled_mail_dispatches_policy_hash_ck',
  'booking_scheduled_mail_dispatches_timestamp_domain_ck',
  'booking_scheduled_mail_dispatches_timestamp_order_ck'
] as const;

describe('Booking scheduled-communications migration v19', () => {
  it('matches the closed scheduled ledger contract in Drizzle', () => {
    const table = getTableConfig(bookingScheduledMailDispatches);
    expect(getTableName(bookingScheduledMailDispatches)).toBe(
      'booking_scheduled_mail_dispatches'
    );
    expect(Object.values(table.columns).map((column) => column.name)).toEqual(
      expectedColumns
    );
    expect(table.foreignKeys.map((foreignKey) => foreignKey.getName())).toEqual(
      [
        'booking_scheduled_mail_dispatches_resource_fk',
        'booking_scheduled_mail_dispatches_intake_fk',
        'booking_scheduled_mail_dispatches_reservation_fk',
        'booking_scheduled_mail_dispatches_payment_schedule_fk',
        'booking_scheduled_mail_dispatches_payment_item_fk',
        'booking_scheduled_mail_dispatches_payment_hold_fk',
        'booking_scheduled_mail_dispatches_outbox_job_fk'
      ]
    );
    expect(table.indexes.map((index) => index.config.name)).toEqual([
      'booking_scheduled_mail_dispatches_item_topic_uq',
      'booking_scheduled_mail_dispatches_reservation_topic_uq',
      'booking_scheduled_mail_dispatches_deduplication_unique',
      'booking_scheduled_mail_dispatches_outbox_job_unique',
      'booking_scheduled_mail_dispatches_message_id_unique',
      'booking_scheduled_mail_dispatches_resource_fk_idx',
      'booking_scheduled_mail_dispatches_intake_privacy_idx',
      'booking_scheduled_mail_dispatches_payment_schedule_fk_idx',
      'booking_scheduled_mail_dispatches_payment_hold_fk_idx',
      'booking_scheduled_mail_dispatches_due_state_idx',
      'booking_scheduled_mail_dispatches_retention_idx'
    ]);
    expect(table.checks.map((check) => check.name)).toEqual(expectedChecks);
  });

  it('keeps native SQL columns, basis linkage, delivery and privacy checks aligned with Drizzle', async () => {
    const [apply, schema] = await Promise.all([
      readBooking(`migrations/${migrationName}.sql`),
      readBooking('src/server/db-schema.ts')
    ]);
    const tableBody = apply.match(
      /CREATE TABLE booking_scheduled_mail_dispatches \(([\s\S]*?)\n\s{2}CONSTRAINT booking_scheduled_mail_dispatches_pk/u
    )?.[1];
    expect(tableBody).toBeDefined();
    const sqlColumns = Array.from(
      tableBody!.matchAll(
        /^\s{2}([a-z][a-z0-9_]*)\s+(?:CHAR|VARCHAR|TEXT|INT|DATETIME)/gmu
      ),
      (match) => match[1]
    );
    expect(sqlColumns).toEqual(expectedColumns);
    expect(
      Array.from(
        apply.matchAll(
          /CONSTRAINT (booking_scheduled_mail_dispatches_[a-z0-9_]+) CHECK \(/gmu
        ),
        (match) => match[1]
      )
    ).toEqual(expectedChecks);
    expectSourceContains(
      schema,
      "mysqlTable('booking_scheduled_mail_dispatches'"
    );

    for (const column of expectedColumns) {
      expect(apply).toMatch(new RegExp(`^\\s{2}${column}\\s`, 'mu'));
    }
    for (const relationship of [
      'resource_id) REFERENCES booking_resources(id)',
      'intake_id) REFERENCES booking_reservation_intakes(id)',
      'reservation_id) REFERENCES booking_reservations(id)',
      'payment_schedule_id) REFERENCES booking_payment_schedules(id)',
      'payment_schedule_item_id) REFERENCES booking_payment_schedule_items(id)',
      'payment_hold_id) REFERENCES booking_payment_holds(id)',
      'outbox_job_id) REFERENCES durable_outbox_jobs(id)'
    ]) {
      expect(apply).toContain(relationship);
    }
    for (const index of [
      'UNIQUE KEY booking_scheduled_mail_dispatches_item_topic_uq (payment_schedule_item_id, topic)',
      'UNIQUE KEY booking_scheduled_mail_dispatches_reservation_topic_uq (reservation_id, topic)',
      'UNIQUE KEY booking_scheduled_mail_dispatches_deduplication_unique (deduplication_key)',
      'UNIQUE KEY booking_scheduled_mail_dispatches_outbox_job_unique (outbox_job_id)',
      'UNIQUE KEY booking_scheduled_mail_dispatches_message_id_unique (message_id)',
      'KEY booking_scheduled_mail_dispatches_intake_privacy_idx (intake_id, privacy_state, created_at, id)',
      'KEY booking_scheduled_mail_dispatches_due_state_idx (dispatch_state, available_at, eligible_until, id)'
    ]) {
      expect(apply).toContain(index);
    }
    expect(apply).toContain(
      "topic IN ('payment-reminder', 'payment-overdue-internal-notification', 'arrival-instructions')"
    );
    expect(apply).toContain(
      "basis = 'payment' AND reservation_id IS NULL AND payment_schedule_id IS NOT NULL AND payment_schedule_item_id IS NOT NULL AND payment_hold_id IS NOT NULL"
    );
    expect(apply).toContain(
      "basis = 'arrival' AND reservation_id IS NOT NULL AND payment_schedule_id IS NULL AND payment_schedule_item_id IS NULL AND payment_hold_id IS NULL"
    );
    expect(apply).toContain("source_hash REGEXP '^[0-9a-f]{64}$'");
    expect(apply).toContain("policy_hash REGEXP '^[0-9a-f]{64}$'");
    expect(apply).toContain(
      'created_at <= available_at AND available_at < eligible_until AND eligible_until <= retention_expires_at'
    );
    expect(apply).toContain(
      'send_attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL'
    );
    expect(apply).toContain(
      "privacy_state = 'anonymized' AND party_id IS NULL AND recipient IS NULL AND rendered_subject IS NULL AND rendered_text IS NULL AND rendered_hash IS NULL AND provider_message_reference IS NULL AND payload_redacted_at IS NOT NULL"
    );
  });

  it('keeps the v19 migration immutable inside the sequential v22 manifest', async () => {
    const [packageJson, manifest] = await Promise.all([
      readBooking('package.json').then(JSON.parse),
      readBooking('migrations/manifest.json').then(JSON.parse)
    ]);
    expect(packageJson.carlinacms.schemaVersion).toBe(23);
    expect(manifest.schemaVersion).toBe(23);
    expect(manifest.migrations.map((item: { id: string }) => item.id)).toEqual(
      Array.from(
        { length: 23 },
        (_, index) =>
          `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
      )
    );
    const migration = manifest.migrations.find(
      (item: { id: string }) => item.id === '@carlinacms/module-booking:0019'
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0019',
      introducedIn: '0.6.0',
      file: `migrations/${migrationName}.sql`,
      dependsOn: ['@carlinacms/module-booking:0018'],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 19 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
      }
    });
    const artifacts = [
      { file: migration.file, checksum: migration.checksum },
      migration.safety.preflight,
      migration.safety.postflight,
      migration.safety.rollback,
      migration.safety.postRollback,
      migration.adoption.postflight
    ];
    for (const artifact of artifacts) {
      const contents = await readBooking(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
    expect(
      await readBooking(
        'migrations/0019-scheduled-communications.postflight.sql'
      )
    ).toBe(
      await readBooking(
        'migrations/0019-scheduled-communications.adoption-postflight.sql'
      )
    );
  });

  it('requires v18 before apply and after rollback, and permits rollback only while empty under a table lock', async () => {
    const [preflight, rollback, postRollback, postflight] = await Promise.all([
      readBooking(`migrations/${migrationName}.preflight.sql`),
      readBooking(`migrations/${migrationName}.rollback.sql`),
      readBooking(`migrations/${migrationName}.post-rollback.sql`),
      readBooking(`migrations/${migrationName}.postflight.sql`)
    ]);
    expect(preflight).toContain("LEFT(table_name, 8) = 'booking_') = 26");
    expect(postRollback).toContain("LEFT(table_name, 8) = 'booking_') = 26");
    expect(postflight).toContain("LEFT(table_name, 8) = 'booking_') = 27");
    expect(rollback).toContain(
      'LOCK TABLES booking_scheduled_mail_dispatches WRITE'
    );
    expect(rollback).toContain(
      'SELECT COUNT(*) = 0 FROM booking_scheduled_mail_dispatches'
    );
    expect(rollback).toContain('DROP TABLE booking_scheduled_mail_dispatches');
    expect(rollback).toContain('UNLOCK TABLES');
    expect(rollback.match(/DROP TABLE/gu)).toEqual(['DROP TABLE']);
    expect(
      rollback.indexOf('LOCK TABLES') <
        rollback.indexOf('SELECT COUNT(*) = 0') &&
        rollback.indexOf('SELECT COUNT(*) = 0') <
          rollback.indexOf('DROP TABLE') &&
        rollback.indexOf('DROP TABLE') < rollback.indexOf('UNLOCK TABLES')
    ).toBe(true);
    expect(postflight).toContain('@booking_0019_scheduled_schema_ok = 1');
    expect(postflight).toContain('@booking_0019_scheduled_matched_checks = 35');
    expect(postflight).toContain('booking_scheduled_mail_dispatches');
  });
});
