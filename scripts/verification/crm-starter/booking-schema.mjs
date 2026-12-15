import { createBookingSchemaBaseExpectations } from './booking-schema-base.mjs';
import { createBookingSchemaResumeExpectations } from './booking-schema-resume.mjs';
import { createBookingSchemaPaymentExpectations } from './booking-schema-payment.mjs';

function compareBinary(left, right) {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

/** Create fresh Booking schema expectation values. */
export function createBookingSchemaExpectations() {
  const {
    expectedBookingTablesV9,
    expectedBookingColumnsV9,
    expectedBookingIndexesV9,
    expectedBookingForeignKeysV9,
    expectedBookingChecksV9
  } = createBookingSchemaBaseExpectations();
  const {
    bookingResumeFlowColumns,
    bookingResumeFlowIndexes,
    bookingResumeFlowForeignKeys,
    bookingResumeFlowChecks
  } = createBookingSchemaResumeExpectations();
  const {
    bookingPaymentIndexes,
    bookingPaymentForeignKeys,
    bookingPaymentChecks,
    bookingPaymentColumns,
    bookingPaymentTables
  } = createBookingSchemaPaymentExpectations();
  const expectedBookingTables = [
    ...expectedBookingTablesV9,
    bookingResumeFlowColumns[0],
    ...bookingPaymentTables,
    'booking_cancellation_requests',
    'booking_scheduled_mail_dispatches'
  ].sort(compareBinary);
  const bookingScheduledMailDispatchColumns = [
    'booking_scheduled_mail_dispatches',
    'id,party_id,topic,recipient_kind,recipient,locale,template_id,template_version,template_hash,rendered_subject,rendered_text,rendered_hash,message_id,deduplication_key,correlation_id,outbox_job_id,dispatch_state,send_started_at,send_attempt_id,failure_code,accepted_at,provider_message_reference,crm_recorded_at,privacy_state,privacy_version,retention_expires_at,payload_redacted_at,created_at,basis,resource_id,intake_id,reservation_id,payment_schedule_id,payment_schedule_item_id,payment_hold_id,source_hash,policy_version,policy_hash,available_at,eligible_until'
  ];
  const bookingScheduledMailDispatchChecks = [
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
  ];
  const expectedBookingColumns = [
    ...expectedBookingColumnsV9
      .filter(
        ([tableName]) =>
          tableName !== 'booking_reservation_intakes' &&
          tableName !== 'booking_reservations'
      )
      .map(([tableName, columns]) =>
        tableName === 'booking_communication_dispatches'
          ? [
              tableName,
              columns.replace(
                'dispatch_state,accepted_at',
                'dispatch_state,send_started_at,send_attempt_id,failure_code,accepted_at'
              )
            ]
          : tableName === 'booking_pricing_rules'
            ? [tableName, `${columns},date_match`]
            : [tableName, columns]
      ),
    bookingResumeFlowColumns,
    ...bookingPaymentColumns.map(([tableName, columns]) =>
      tableName === 'booking_reservations'
        ? [tableName, `${columns},cancelled_at`]
        : [tableName, columns]
    ),
    [
      'booking_cancellation_requests',
      'id,reservation_id,schedule_id,reservation_version,quote_snapshot_hash,schedule_snapshot_hash,bindings,bindings_hash,request_id,request_hash,actor_reference,correlation_id,state,lock_version,requested_at,collection_stopped_at,updated_at,completed_at,financial_proof,financial_proof_hash,resolution'
    ],
    bookingScheduledMailDispatchColumns
  ].sort((left, right) => compareBinary(left[0], right[0]));
  const expectedBookingIndexes = [
    ...expectedBookingIndexesV9,
    ...bookingResumeFlowIndexes,
    ...bookingPaymentIndexes,
    ['booking_cancellation_requests', 'PRIMARY', 0, 'id'],
    [
      'booking_cancellation_requests',
      'booking_cancellation_requests_reservation_unique',
      0,
      'reservation_id'
    ],
    [
      'booking_cancellation_requests',
      'booking_cancellation_requests_schedule_unique',
      0,
      'schedule_id'
    ],
    [
      'booking_cancellation_requests',
      'booking_cancellation_requests_request_unique',
      0,
      'request_id'
    ],
    [
      'booking_cancellation_requests',
      'booking_cancellation_requests_state_requested_idx',
      1,
      'state,requested_at,id'
    ],
    [
      'booking_reservations',
      'booking_reservations_created_id_idx',
      1,
      'created_at,id'
    ],
    [
      'booking_reservations',
      'booking_reservations_resource_created_id_idx',
      1,
      'resource_id,created_at,id'
    ],
    [
      'booking_quotes',
      'booking_quotes_resource_id_snapshot_unique',
      0,
      'resource_id,id,snapshot_hash'
    ],
    [
      'booking_holds',
      'booking_holds_resource_id_id_quote_hash_unique',
      0,
      'resource_id,id,quote_id,quote_snapshot_hash'
    ],
    ['booking_scheduled_mail_dispatches', 'PRIMARY', 0, 'id'],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_item_topic_uq',
      0,
      'payment_schedule_item_id,topic'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_reservation_topic_uq',
      0,
      'reservation_id,topic'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_deduplication_unique',
      0,
      'deduplication_key'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_outbox_job_unique',
      0,
      'outbox_job_id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_message_id_unique',
      0,
      'message_id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_resource_fk_idx',
      1,
      'resource_id,id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_intake_privacy_idx',
      1,
      'intake_id,privacy_state,created_at,id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_payment_schedule_fk_idx',
      1,
      'payment_schedule_id,id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_payment_hold_fk_idx',
      1,
      'payment_hold_id,id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_due_state_idx',
      1,
      'dispatch_state,available_at,eligible_until,id'
    ],
    [
      'booking_scheduled_mail_dispatches',
      'booking_scheduled_mail_dispatches_retention_idx',
      1,
      'retention_expires_at,payload_redacted_at,id'
    ]
  ].sort(
    (left, right) =>
      compareBinary(left[0], right[0]) || compareBinary(left[1], right[1])
  );
  const expectedBookingForeignKeys = [
    ...expectedBookingForeignKeysV9,
    ...bookingResumeFlowForeignKeys,
    ...bookingPaymentForeignKeys,
    [
      'booking_cancellation_requests_reservation_fk',
      'booking_cancellation_requests',
      'reservation_id',
      'booking_reservations',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_cancellation_requests_schedule_fk',
      'booking_cancellation_requests',
      'schedule_id',
      'booking_payment_schedules',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_intake_fk',
      'booking_scheduled_mail_dispatches',
      'intake_id',
      'booking_reservation_intakes',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_outbox_job_fk',
      'booking_scheduled_mail_dispatches',
      'outbox_job_id',
      'durable_outbox_jobs',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_payment_hold_fk',
      'booking_scheduled_mail_dispatches',
      'payment_hold_id',
      'booking_payment_holds',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_payment_item_fk',
      'booking_scheduled_mail_dispatches',
      'payment_schedule_item_id',
      'booking_payment_schedule_items',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_payment_schedule_fk',
      'booking_scheduled_mail_dispatches',
      'payment_schedule_id',
      'booking_payment_schedules',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_reservation_fk',
      'booking_scheduled_mail_dispatches',
      'reservation_id',
      'booking_reservations',
      'id',
      'RESTRICT',
      'RESTRICT'
    ],
    [
      'booking_scheduled_mail_dispatches_resource_fk',
      'booking_scheduled_mail_dispatches',
      'resource_id',
      'booking_resources',
      'id',
      'RESTRICT',
      'RESTRICT'
    ]
  ].sort((left, right) => compareBinary(left[0], right[0]));
  const expectedBookingChecks = [
    'booking_pricing_rules_date_match_ck',
    ...expectedBookingChecksV9,
    ...bookingResumeFlowChecks,
    ...bookingPaymentChecks,
    'booking_reservations_lifecycle_ck',
    'booking_reservations_checked_in_domain_ck',
    'booking_reservations_completed_domain_ck',
    'booking_reservations_cancelled_domain_ck',
    'booking_cancellation_requests_version_ck',
    'booking_cancellation_requests_hashes_ck',
    'booking_cancellation_requests_bindings_ck',
    'booking_cancellation_requests_nonblank_ck',
    'booking_cancellation_requests_state_ck',
    'booking_cancellation_requests_financial_proof_ck',
    'booking_cancellation_requests_resolution_ck',
    'booking_cancellation_requests_lifecycle_ck',
    'booking_cancellation_requests_timestamp_domain_ck',
    'booking_communication_dispatches_failure_code_ck',
    'booking_communication_dispatches_send_attempt_ck',
    'booking_communication_dispatches_send_lifecycle_ck',
    ...bookingScheduledMailDispatchChecks,
    // MariaDB reports implicit JSON validity checks under their column names.
    'bindings',
    'financial_proof',
    'resolution'
  ].sort(compareBinary);
  const expectedBookingCompletionProofColumnSignatureV9 =
    'handoff_proof_id=1:char(36):NO:<NULL>:ascii:ascii_bin|reservation_id=2:varchar(36):NO:<NULL>:<DEFAULT>|public_protocol_id=3:char(33):NO:<NULL>:ascii:ascii_bin|correlation_id=4:varchar(120):NO:<NULL>:ascii:ascii_bin|created_at=5:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|completed_at=6:datetime(6):NO:<NULL>:<DEFAULT>';
  const expectedBookingCompletionProofColumnSignatureV10 =
    'handoff_proof_id=1:char(36):NO:<NULL>:ascii:ascii_bin|reservation_id=2:varchar(36):NO:<NULL>:<DEFAULT>|public_protocol_id=3:char(34):NO:<NULL>:ascii:ascii_bin|correlation_id=4:varchar(120):NO:<NULL>:ascii:ascii_bin|created_at=5:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|completed_at=6:datetime(6):NO:<NULL>:<DEFAULT>';
  const expectedBookingCompletionProofColumnSignature =
    expectedBookingCompletionProofColumnSignatureV10;
  // The ordinary table list above catches namespace drift. This deliberately
  // stronger fingerprint prevents the new private dispatch surface from
  // silently weakening its binary collations, nullability, or lifecycle
  // defaults during site-owned schema composition.
  const expectedBookingCommunicationDispatchColumnSignature =
    'id=1:char(36):NO:<NULL>:ascii:ascii_bin|reservation_id=2:varchar(36):NO:<NULL>:<DEFAULT>|party_id=3:varchar(120):YES:<NULL>:utf8mb4:utf8mb4_bin|topic=4:varchar(48):NO:<NULL>:ascii:ascii_bin|recipient_kind=5:varchar(16):NO:<NULL>:ascii:ascii_bin|recipient=6:varchar(320):YES:<NULL>:ascii:ascii_bin|locale=7:varchar(35):NO:<NULL>:ascii:ascii_bin|template_id=8:varchar(128):NO:<NULL>:ascii:ascii_bin|template_version=9:int unsigned:NO:<NULL>:<DEFAULT>|template_hash=10:char(64):NO:<NULL>:ascii:ascii_bin|rendered_subject=11:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_text=12:text:YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_hash=13:char(64):YES:<NULL>:ascii:ascii_bin|message_id=14:varchar(255):NO:<NULL>:ascii:ascii_bin|deduplication_key=15:varchar(191):NO:<NULL>:ascii:ascii_bin|correlation_id=16:varchar(120):NO:<NULL>:ascii:ascii_bin|outbox_job_id=17:varchar(36):NO:<NULL>:<DEFAULT>|dispatch_state=18:varchar(16):NO:queued:ascii:ascii_bin|send_started_at=19:datetime(6):YES:<NULL>:<DEFAULT>|send_attempt_id=20:char(36):YES:<NULL>:ascii:ascii_bin|failure_code=21:varchar(32):YES:<NULL>:ascii:ascii_bin|accepted_at=22:datetime(6):YES:<NULL>:<DEFAULT>|provider_message_reference=23:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|crm_recorded_at=24:datetime(6):YES:<NULL>:<DEFAULT>|privacy_state=25:varchar(16):NO:active:ascii:ascii_bin|privacy_version=26:int unsigned:NO:1:<DEFAULT>|retention_expires_at=27:datetime(6):NO:<NULL>:<DEFAULT>|payload_redacted_at=28:datetime(6):YES:<NULL>:<DEFAULT>|created_at=29:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>';
  const expectedBookingScheduledMailDispatchColumnSignature =
    'id=1:char(36):NO:<NULL>:ascii:ascii_bin|party_id=2:varchar(120):YES:<NULL>:utf8mb4:utf8mb4_bin|topic=3:varchar(48):NO:<NULL>:ascii:ascii_bin|recipient_kind=4:varchar(16):NO:<NULL>:ascii:ascii_bin|recipient=5:varchar(320):YES:<NULL>:ascii:ascii_bin|locale=6:varchar(35):NO:<NULL>:ascii:ascii_bin|template_id=7:varchar(128):NO:<NULL>:ascii:ascii_bin|template_version=8:int unsigned:NO:<NULL>:<DEFAULT>:<DEFAULT>|template_hash=9:char(64):NO:<NULL>:ascii:ascii_bin|rendered_subject=10:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_text=11:text:YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_hash=12:char(64):YES:<NULL>:ascii:ascii_bin|message_id=13:varchar(255):NO:<NULL>:ascii:ascii_bin|deduplication_key=14:varchar(191):NO:<NULL>:ascii:ascii_bin|correlation_id=15:varchar(120):NO:<NULL>:ascii:ascii_bin|outbox_job_id=16:varchar(36):NO:<NULL>:<DEFAULT>:<DEFAULT>|dispatch_state=17:varchar(16):NO:queued:ascii:ascii_bin|send_started_at=18:datetime(6):YES:<NULL>:<DEFAULT>:<DEFAULT>|send_attempt_id=19:char(36):YES:<NULL>:ascii:ascii_bin|failure_code=20:varchar(32):YES:<NULL>:ascii:ascii_bin|accepted_at=21:datetime(6):YES:<NULL>:<DEFAULT>:<DEFAULT>|provider_message_reference=22:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|crm_recorded_at=23:datetime(6):YES:<NULL>:<DEFAULT>:<DEFAULT>|privacy_state=24:varchar(16):NO:active:ascii:ascii_bin|privacy_version=25:int unsigned:NO:1:<DEFAULT>:<DEFAULT>|retention_expires_at=26:datetime(6):NO:<NULL>:<DEFAULT>:<DEFAULT>|payload_redacted_at=27:datetime(6):YES:<NULL>:<DEFAULT>:<DEFAULT>|created_at=28:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>:<DEFAULT>|basis=29:varchar(16):NO:<NULL>:ascii:ascii_bin|resource_id=30:varchar(120):NO:<NULL>:<DEFAULT>:<DEFAULT>|intake_id=31:varchar(120):NO:<NULL>:<DEFAULT>:<DEFAULT>|reservation_id=32:varchar(120):YES:<NULL>:<DEFAULT>:<DEFAULT>|payment_schedule_id=33:varchar(120):YES:<NULL>:<DEFAULT>:<DEFAULT>|payment_schedule_item_id=34:varchar(120):YES:<NULL>:<DEFAULT>:<DEFAULT>|payment_hold_id=35:varchar(120):YES:<NULL>:<DEFAULT>:<DEFAULT>|source_hash=36:char(64):NO:<NULL>:ascii:ascii_bin|policy_version=37:int unsigned:NO:<NULL>:<DEFAULT>:<DEFAULT>|policy_hash=38:char(64):NO:<NULL>:ascii:ascii_bin|available_at=39:datetime(6):NO:<NULL>:<DEFAULT>:<DEFAULT>|eligible_until=40:datetime(6):NO:<NULL>:<DEFAULT>:<DEFAULT>';
  // Keep this in lockstep with the Payments migration verifier's v3 contract.
  // The starter verifier independently proves generated-installation composition,
  // so it must not weaken this to a mere namespace count.
  return {
    expectedBookingTablesV9,
    expectedBookingColumnsV9,
    expectedBookingIndexesV9,
    expectedBookingForeignKeysV9,
    expectedBookingChecksV9,
    bookingResumeFlowColumns,
    bookingResumeFlowIndexes,
    bookingResumeFlowForeignKeys,
    bookingResumeFlowChecks,
    bookingPaymentIndexes,
    bookingPaymentForeignKeys,
    bookingPaymentChecks,
    bookingPaymentColumns,
    bookingPaymentTables,
    expectedBookingTables,
    expectedBookingColumns,
    expectedBookingIndexes,
    expectedBookingForeignKeys,
    expectedBookingChecks,
    expectedBookingCompletionProofColumnSignatureV9,
    expectedBookingCompletionProofColumnSignatureV10,
    expectedBookingCompletionProofColumnSignature,
    expectedBookingCommunicationDispatchColumnSignature,
    expectedBookingScheduledMailDispatchColumnSignature,
    bookingScheduledMailDispatchColumns,
    bookingScheduledMailDispatchChecks
  };
}
