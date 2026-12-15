import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import { bookingCommunicationDispatches } from '../../packages/modules/booking/src/server/db-schema';

const packageRoot = path.resolve('packages/modules/booking');

async function readBooking(relativePath: string): Promise<string> {
  return readFile(path.join(packageRoot, relativePath), 'utf8');
}

const expectedColumns = [
  'id',
  'reservation_id',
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
  'created_at'
] as const;

const expectedChecks = [
  'booking_communication_dispatches_id_uuid_ck',
  'booking_communication_dispatches_reservation_nonblank_ck',
  'booking_communication_dispatches_party_nonblank_ck',
  'booking_communication_dispatches_topic_ck',
  'booking_communication_dispatches_recipient_kind_ck',
  'booking_communication_dispatches_topic_recipient_kind_ck',
  'booking_communication_dispatches_recipient_email_ck',
  'booking_communication_dispatches_locale_ck',
  'booking_communication_dispatches_template_id_ck',
  'booking_communication_dispatches_template_version_ck',
  'booking_communication_dispatches_template_hash_ck',
  'booking_communication_dispatches_rendered_subject_size_ck',
  'booking_communication_dispatches_rendered_text_size_ck',
  'booking_communication_dispatches_rendered_hash_ck',
  'booking_communication_dispatches_message_id_ck',
  'booking_communication_dispatches_deduplication_key_ck',
  'booking_communication_dispatches_correlation_id_ck',
  'booking_communication_dispatches_outbox_job_nonblank_ck',
  'booking_communication_dispatches_state_ck',
  'booking_communication_dispatches_acceptance_ck',
  'booking_communication_dispatches_send_attempt_ck',
  'booking_communication_dispatches_failure_code_ck',
  'booking_communication_dispatches_send_lifecycle_ck',
  'booking_communication_dispatches_provider_reference_ck',
  'booking_communication_dispatches_crm_recorded_ck',
  'booking_communication_dispatches_privacy_state_ck',
  'booking_communication_dispatches_privacy_version_ck',
  'booking_communication_dispatches_privacy_payload_ck',
  'booking_communication_dispatches_timestamp_domain_ck',
  'booking_communication_dispatches_timestamp_order_ck'
] as const;

describe('Booking communication-dispatch schema foundation', () => {
  it('mirrors the closed table contract in Drizzle', () => {
    const table = getTableConfig(bookingCommunicationDispatches);
    expect(getTableName(bookingCommunicationDispatches)).toBe(
      'booking_communication_dispatches'
    );
    expect(Object.values(table.columns).map((column) => column.name)).toEqual(
      expectedColumns
    );
    expect(table.foreignKeys.map((foreignKey) => foreignKey.getName())).toEqual(
      [
        'booking_communication_dispatches_reservation_fk',
        'booking_communication_dispatches_outbox_job_fk'
      ]
    );
    expect(table.indexes.map((index) => index.config.name)).toEqual([
      'booking_communication_dispatches_reservation_topic_kind_unique',
      'booking_communication_dispatches_deduplication_unique',
      'booking_communication_dispatches_outbox_job_unique',
      'booking_communication_dispatches_message_id_unique',
      'booking_communication_dispatches_worker_idx',
      'booking_communication_dispatches_privacy_idx',
      'booking_communication_dispatches_retention_idx'
    ]);
    expect(table.checks.map((check) => check.name)).toEqual(expectedChecks);
  });

  it('keeps the immutable 0009 manifest and every artifact checksum aligned', async () => {
    const packageJson = JSON.parse(await readBooking('package.json')) as {
      version: string;
      carlinacms: { schemaVersion: number; migrationManifest: string };
    };
    const manifest = JSON.parse(
      await readBooking('migrations/manifest.json')
    ) as {
      schemaVersion: number;
      migrations: Array<Record<string, any>>;
    };
    const migration = manifest.migrations.find(
      (item) => item.id === '@carlinacms/module-booking:0009'
    );
    const { version } = JSON.parse(
      await readFile('packages/cms-core/package.json', 'utf8')
    );
    expect(packageJson.version).toBe(version);
    expect(packageJson.carlinacms).toEqual({
      role: 'module',
      releaseTrain: 'platform',
      schemaVersion: 23,
      migrationManifest: 'migrations/manifest.json'
    });
    expect(manifest.schemaVersion).toBe(23);
    expect(manifest.migrations.map((item) => item.id)).toEqual(
      Array.from(
        { length: 23 },
        (_, index) =>
          `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
      )
    );
    expect(migration).toMatchObject({
      id: '@carlinacms/module-booking:0009',
      file: 'migrations/0009-communication-dispatch-schema.sql',
      dependsOn: [
        '@carlinacms/module-booking:0008',
        '@carlinacms/sveltekit:0004'
      ],
      adoption: {
        coversPostflightOf: Array.from(
          { length: 9 },
          (_, index) => `@carlinacms/module-booking:000${index + 1}`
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
      const contents = await readBooking(artifact.file);
      expect(createHash('sha256').update(contents).digest('hex')).toBe(
        artifact.checksum
      );
    }
  });

  it('contains only the bounded private dispatch surface', async () => {
    const apply = await readBooking(
      'migrations/0009-communication-dispatch-schema.sql'
    );
    expect(apply).toContain('CREATE TABLE booking_communication_dispatches');
    expect(apply).toContain(
      'REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    );
    expect(apply).toContain(
      'REFERENCES durable_outbox_jobs(id) ON DELETE RESTRICT ON UPDATE RESTRICT'
    );
    expect(apply).toContain(
      "topic IN ('reservation-confirmation', 'reservation-internal-notification')"
    );
    expect(apply).toContain(
      "dispatch_state IN ('queued', 'accepted', 'suppressed')"
    );
    expect(apply).toContain(
      "privacy_state IN ('active', 'restricted', 'anonymized')"
    );
    expect(apply).toContain(
      'rendered_hash IS NULL AND provider_message_reference IS NULL'
    );
    expect(apply).toContain('ENGINE=InnoDB');
    const executableSql = apply.replace(/\/\*[\s\S]*?\*\//gu, '');
    expect(executableSql).not.toMatch(/crm_[a-z_]+_id/iu);
    expect(executableSql).not.toMatch(/html|attachment|payment|cancellation/iu);
    expect(
      executableSql.match(
        /CONSTRAINT booking_communication_dispatches_[a-z0-9_]+_ck/g
      ) ?? []
    ).toHaveLength(27);
  });
});
