import type {
  DataSubjectActionEvidenceV2,
  DataSubjectDataClass,
  DataSubjectExportRecord,
  DataSubjectExportResultV2,
  DataSubjectIdentityResolution,
  DataSubjectInspectionV2,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectRetentionExecutionContext,
  DataSubjectRetentionParticipantAnonymizationRequestV2,
  DataSubjectRetentionParticipantExportRequestV2,
  DataSubjectRetentionParticipantRegistrationV2,
  DataSubjectRetentionParticipantV2,
  RetentionBlockerCode,
  RetentionCompletionOutcome
} from '@carlinacms/core/data-subject-retention';
import { privateDomainBounds } from '@carlinacms/domain-contracts';
import type { BookingDatabase } from './database';
import type { BookingClock, BookingIdFactory } from './contracts';

/** Booking's retention operations are deliberately closed and route-free. */
export type BookingPrivacyOperation =
  | 'export'
  | 'restrict'
  | 'anonymize'
  | 'place-legal-hold'
  | 'release-legal-hold';

export type BookingPrivacyActionOperation = Exclude<
  BookingPrivacyOperation,
  'export'
>;

export interface BookingPrivacyActionRecord {
  readonly id: string;
  readonly requestId: string;
  /** Lowercase SHA-256 over the complete domain-separated operation request. */
  readonly requestHash: string;
  readonly operation: BookingPrivacyOperation;
  readonly outcome: RetentionCompletionOutcome;
  readonly familyCommitment: string;
  readonly canonicalVersion: number;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly retainEvidence?: boolean | null;
  readonly createdAt: Date;
  readonly completedAt?: Date | null;
}

export interface BookingPrivacyHashProvider {
  /** Returns a lowercase SHA-256 hex digest. */
  hash(value: string): string;
}

export interface BookingPrivacyRepositoryOptions {
  readonly database: BookingDatabase;
  /** Installation/controller-owned stable lower-case kebab-case code. */
  readonly legalHoldReasonCode: string;
  readonly clock?: BookingClock;
  readonly idFactory?: BookingIdFactory;
  readonly hashProvider?: BookingPrivacyHashProvider;
}

export type BookingPrivacyParticipantOptions = BookingPrivacyRepositoryOptions;

export interface BookingPrivacyRepository {
  inspect(
    identity: DataSubjectIdentityResolution
  ): Promise<DataSubjectInspectionV2>;
  export(
    request: DataSubjectRetentionParticipantExportRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectExportResultV2>;
  restrict(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  anonymize(
    request: DataSubjectRetentionParticipantAnonymizationRequestV2,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  placeLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
  releaseLegalHold(
    request: DataSubjectRetentionExecutionContext,
    audit: DataSubjectRetentionAuditReferenceV2
  ): Promise<DataSubjectActionEvidenceV2>;
}

export interface BookingPrivacyParticipantComposition {
  readonly participant: DataSubjectRetentionParticipantV2;
  readonly registration: DataSubjectRetentionParticipantRegistrationV2;
  readonly repository: BookingPrivacyRepository;
}

export type BookingPrivacyRequest =
  | DataSubjectRetentionParticipantExportRequestV2
  | DataSubjectRetentionExecutionContext
  | DataSubjectRetentionParticipantAnonymizationRequestV2;

/**
 * Stable, domain-separated request bytes. The whole resolved identity family
 * and audit provenance are included so request-id retries cannot be retargeted
 * to a different family, actor, or operation.
 */
export function canonicalizeBookingPrivacyRequest(
  operation: BookingPrivacyOperation,
  request: BookingPrivacyRequest,
  audit: DataSubjectRetentionAuditReferenceV2,
  legalHoldReasonCode?: string
): string {
  const exportRequest =
    request as Partial<DataSubjectRetentionParticipantExportRequestV2>;
  const anonymizationRequest =
    request as Partial<DataSubjectRetentionParticipantAnonymizationRequestV2>;
  return (
    'carlinacms:booking-privacy-request:v1\n' +
    JSON.stringify([
      operation,
      request.requestId,
      request.identityResolution.requestedSubjectId,
      request.identityResolution.canonicalSubjectId,
      request.identityResolution.canonicalState,
      request.identityResolution.canonicalVersion,
      request.identityResolution.familyCommitment,
      request.identityResolution.memberSubjectIds,
      request.identityResolution.correlationId,
      audit.surface,
      audit.actorId,
      audit.auditCorrelationId,
      operation === 'export' ? exportRequest.maxRecords : null,
      operation === 'export' ? exportRequest.maxBytes : null,
      operation === 'anonymize'
        ? (anonymizationRequest.expectedCanonicalVersion ?? null)
        : null,
      operation === 'anonymize' ? anonymizationRequest.retainEvidence : null,
      operation === 'place-legal-hold' ? (legalHoldReasonCode ?? null) : null
    ])
  );
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function safeString(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !hasControlCharacters(value)
  );
}

function safeJsonValue(
  value: unknown,
  depth: number,
  ancestors = new Set<object>()
): boolean {
  if (depth > privateDomainBounds.exportJsonDepth) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string')
    return value.length <= privateDomainBounds.exportJsonStringCharacters;
  if (!value || typeof value !== 'object' || ancestors.has(value)) return false;
  ancestors.add(value);
  try {
    const prototype = Object.getPrototypeOf(value);
    if (
      prototype !== Object.prototype &&
      prototype !== null &&
      !Array.isArray(value)
    )
      return false;
    if (Array.isArray(value)) {
      const ownKeys = Reflect.ownKeys(value);
      return (
        value.length <= privateDomainBounds.exportJsonArrayItems &&
        ownKeys.every((key) => key === 'length' || typeof key === 'string') &&
        ownKeys.every(
          (key) =>
            key === 'length' ||
            (() => {
              const descriptor = Object.getOwnPropertyDescriptor(value, key);
              return descriptor?.enumerable === true && 'value' in descriptor;
            })()
        ) &&
        Object.keys(value).length === value.length &&
        value.every((entry) => safeJsonValue(entry, depth + 1, ancestors))
      );
    }
    const entries = Object.entries(value);
    const ownKeys = Reflect.ownKeys(value);
    return (
      entries.length <= privateDomainBounds.exportJsonObjectKeys &&
      ownKeys.length === entries.length &&
      ownKeys.every((key) => typeof key === 'string') &&
      ownKeys.every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return descriptor?.enumerable === true && 'value' in descriptor;
      }) &&
      entries.every(
        ([key, entry]) =>
          safeString(key, privateDomainBounds.fieldCodeCharacters) &&
          safeJsonValue(entry, depth + 1, ancestors)
      )
    );
  } catch {
    return false;
  } finally {
    ancestors.delete(value);
  }
}

const forbiddenExportKeys = new Set([
  'snapshot',
  'snapshot_hash',
  'snapshotHash',
  'request_hash',
  'requestHash',
  'token_hash',
  'tokenHash',
  'key_material',
  'keyMaterial',
  'audit_correlation_id',
  'auditCorrelationId',
  'raw_payload',
  'rawPayload',
  'provider_payload',
  'providerPayload',
  'provider_data',
  'providerData',
  'card_data',
  'cardData',
  'card_number',
  'cardNumber',
  'client_secret',
  'clientSecret',
  'checkout_url',
  'checkoutUrl'
]);

const bookingExportFieldKeys: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    'booking.reservation-intake': Object.freeze([
      'resourceId',
      'holdId',
      'quoteId',
      'arrival',
      'departure',
      'state',
      'privacyState',
      'version',
      'preparedAt',
      'confirmedAt',
      'anonymizedAt'
    ]),
    'booking.reservation': Object.freeze([
      'intakeId',
      'resourceId',
      'holdId',
      'quoteId',
      'arrival',
      'departure',
      'state',
      'confirmedAt',
      'checkedInAt',
      'completedAt',
      'cancelledAt'
    ]),
    /** A later change of the agreed price or party, with the staff's reason. */
    'booking.price-adjustment': Object.freeze([
      'reservationId',
      'intakeId',
      'sequence',
      'kind',
      'basisPoints',
      'deltaMinor',
      'totalMinor',
      'currency',
      'adults',
      'children',
      'pets',
      'reason',
      'state',
      'refundMinor',
      'refundState',
      'refundedMinor',
      'createdAt',
      'appliedAt'
    ]),
    'booking.guest': Object.freeze([
      'preferredLocale',
      'givenName',
      'familyName',
      'email',
      'phone',
      'streetAddress',
      'postalCode',
      'locality',
      'region',
      'countryCode'
    ]),
    'booking.special-wishes': Object.freeze(['content']),
    'booking.legal-acceptance': Object.freeze([
      'requirementCode',
      'documentCode',
      'versionLabel',
      'locale',
      'contentHash',
      'kind',
      'channel',
      'occurredAt',
      'recordedAt'
    ]),
    /** Immutable communication lifecycle metadata; rendered values are chunked. */
    'booking.communication-dispatch': Object.freeze([
      'reservationId',
      'intakeId',
      'resourceId',
      'basis',
      'paymentScheduleId',
      'paymentScheduleItemId',
      'paymentHoldId',
      'sourceHash',
      'policyVersion',
      'policyHash',
      'availableAt',
      'eligibleUntil',
      'partyId',
      'topic',
      'recipientKind',
      'locale',
      'templateId',
      'templateVersion',
      'templateHash',
      'renderedHash',
      'messageId',
      'deduplicationKey',
      'correlationId',
      'dispatchState',
      'acceptedAt',
      'providerMessageReference',
      'crmRecordedAt',
      'privacyState',
      'privacyVersion',
      'retentionExpiresAt',
      'payloadRedactedAt',
      'outboxJobId',
      'outboxStatus',
      'outboxAttempts',
      'outboxMaxAttempts',
      'outboxAvailableAt',
      'outboxRetentionExpiresAt',
      'outboxPayloadHash',
      'outboxPayloadRedactedAt',
      'outboxCompletedAt',
      'outboxDeadLetteredAt'
    ]),
    /** Lossless bounded chunks of one recipient-bound rendered field. */
    'booking.communication-dispatch-field-chunk': Object.freeze([
      'dispatchId',
      'field',
      'chunkIndex',
      'chunkCount',
      'content'
    ]),
    /** Payment-hold availability evidence; no party or provider fields. */
    'booking.payment-hold': Object.freeze([
      'resourceId',
      'offerHoldId',
      'quoteId',
      'quoteSnapshotHash',
      'arrival',
      'departure',
      'currency',
      'state',
      'expiresAt',
      'releasedAt',
      'confirmedAt',
      'lockVersion',
      'createdAt',
      'updatedAt'
    ]),
    /** Immutable schedule header; the full JSON snapshot is never exported. */
    'booking.payment-schedule': Object.freeze([
      'resourceId',
      'intakeId',
      'paymentHoldId',
      'quoteId',
      'quoteSnapshotVersion',
      'quoteSnapshotHash',
      'resourceVersion',
      'resourceTimezone',
      'pricingPlanId',
      'pricingPlanVersion',
      'reservationPolicyId',
      'reservationPolicyVersion',
      'reservationPolicyHash',
      'currency',
      'arrival',
      'departure',
      'scheduleMode',
      'totalMinor',
      'rounding',
      'snapshotVersion',
      'scheduleEvidenceHash',
      'state',
      'lockVersion',
      'createdAt',
      'closedAt'
    ]),
    /** Per-obligation schedule evidence and opaque Payments binding. */
    'booking.payment-schedule-item': Object.freeze([
      'scheduleId',
      'position',
      'ownerReference',
      'kind',
      'obligationCreateRequestId',
      'obligationCreateRequestHash',
      'obligationId',
      'dueKind',
      'dueRule',
      'dueAt',
      'dueOffsetHours',
      'dueTimezone',
      'dueLocalDate',
      'dueUtcOffsetSeconds',
      'amountMinor',
      'settledAmountMinor',
      'adjustedMinor',
      'requiredToConfirm',
      'state',
      'lockVersion',
      'createdAt',
      'provisioningStartedAt',
      'boundAt',
      'settledAt'
    ]),
    /** Provider-neutral, metadata-only settlement evidence. */
    'booking.payment-settlement-receipt': Object.freeze([
      'scheduleItemId',
      'paymentHoldId',
      'settlementId',
      'obligationId',
      'idempotencyKey',
      'evidenceHash',
      'amountMinor',
      'currency',
      'settledAt',
      'outcome',
      'createdAt'
    ]),
    /** Bounded manual-reconciliation metadata, never provider payload. */
    'booking.payment-reconciliation-case': Object.freeze([
      'receiptId',
      'scheduleId',
      'paymentHoldId',
      'caseCode',
      'state',
      'createdAt',
      'closedAt'
    ])
  });

function hasForbiddenExportKey(
  value: unknown,
  ancestors = new Set<object>()
): boolean {
  if (!value || typeof value !== 'object') return false;
  if (ancestors.has(value)) return true;
  ancestors.add(value);
  try {
    if (Array.isArray(value))
      return value.some((entry) => hasForbiddenExportKey(entry, ancestors));
    return Object.entries(value).some(
      ([key, entry]) =>
        forbiddenExportKeys.has(key) || hasForbiddenExportKey(entry, ancestors)
    );
  } finally {
    ancestors.delete(value);
  }
}

/** Static contract helper for typed export projections. */
export function isSafeBookingPrivacyExportRecord(
  value: unknown
): value is DataSubjectExportRecord {
  if (!value || typeof value !== 'object') return false;
  try {
    const recordPrototype = Object.getPrototypeOf(value);
    if (recordPrototype !== Object.prototype && recordPrototype !== null)
      return false;
    const recordKeys = Reflect.ownKeys(value);
    if (
      recordKeys.length !== 3 ||
      recordKeys.some((key) => typeof key !== 'string') ||
      !['recordType', 'recordId', 'fields'].every((key) =>
        recordKeys.includes(key)
      ) ||
      recordKeys.some((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor?.enumerable !== true || !('value' in (descriptor ?? {}))
        );
      })
    )
      return false;
    const record = value as Partial<DataSubjectExportRecord>;
    const allowedFields =
      typeof record.recordType === 'string'
        ? bookingExportFieldKeys[record.recordType]
        : undefined;
    if (
      !allowedFields ||
      !safeString(record.recordType, privateDomainBounds.fieldCodeCharacters) ||
      !safeString(record.recordId, privateDomainBounds.idCharacters) ||
      !record.fields ||
      typeof record.fields !== 'object' ||
      Array.isArray(record.fields) ||
      (Object.getPrototypeOf(record.fields) !== Object.prototype &&
        Object.getPrototypeOf(record.fields) !== null) ||
      !safeJsonValue(record.fields, 1) ||
      Object.keys(record.fields).length >
        privateDomainBounds.exportFieldsPerRecord ||
      Object.keys(record.fields).some((key) => !allowedFields.includes(key))
    )
      return false;
    return !hasForbiddenExportKey(record.fields);
  } catch {
    return false;
  }
}

const bookingPaymentExportRecordTypes = new Set([
  'booking.payment-hold',
  'booking.payment-schedule',
  'booking.payment-schedule-item',
  'booking.payment-settlement-receipt',
  'booking.payment-reconciliation-case'
]);

function projectionFields(
  record: DataSubjectExportRecord
): Record<string, unknown> {
  return record.fields as Record<string, unknown>;
}

function projectionText(
  value: unknown,
  maximum: number = privateDomainBounds.idCharacters
): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    !hasControlCharacters(value)
  );
}

function projectionHash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function projectionInteger(value: unknown, allowZero = false): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    (allowZero ? value >= 0 : value >= 1)
  );
}

function projectionDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value) &&
    Number.isFinite(new Date(value).getTime())
  );
}

function projectionDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

function projectionTimestampOrder(
  fields: Record<string, unknown>,
  earlierKey: string,
  laterKey: string
): boolean {
  if (
    !Object.prototype.hasOwnProperty.call(fields, earlierKey) ||
    !Object.prototype.hasOwnProperty.call(fields, laterKey)
  )
    return true;
  const earlier = fields[earlierKey];
  const later = fields[laterKey];
  return (
    projectionDate(earlier) &&
    projectionDate(later) &&
    new Date(later).getTime() >= new Date(earlier).getTime()
  );
}

function projectionPaymentItemLifecycle(
  fields: Record<string, unknown>
): boolean {
  const state = fields.state;
  const settledAmount = fields.settledAmountMinor;
  const amount = fields.amountMinor;
  const hasProvisioningStart = Object.prototype.hasOwnProperty.call(
    fields,
    'provisioningStartedAt'
  );
  const hasObligation = Object.prototype.hasOwnProperty.call(
    fields,
    'obligationId'
  );
  const hasBoundAt = Object.prototype.hasOwnProperty.call(fields, 'boundAt');
  const hasSettledAt = Object.prototype.hasOwnProperty.call(
    fields,
    'settledAt'
  );
  if (
    !projectionInteger(amount) ||
    !projectionInteger(settledAmount, true) ||
    Number(settledAmount) > Number(amount) ||
    (fields.requiredToConfirm !== true && fields.requiredToConfirm !== false) ||
    (hasProvisioningStart && !projectionDate(fields.provisioningStartedAt)) ||
    (hasObligation && !projectionText(fields.obligationId, 128)) ||
    (hasBoundAt && !projectionDate(fields.boundAt)) ||
    (hasSettledAt && !projectionDate(fields.settledAt)) ||
    !projectionTimestampOrder(fields, 'createdAt', 'provisioningStartedAt') ||
    !projectionTimestampOrder(fields, 'provisioningStartedAt', 'boundAt') ||
    !projectionTimestampOrder(fields, 'boundAt', 'settledAt')
  )
    return false;
  if (state === 'pending-binding') {
    return (
      !hasProvisioningStart &&
      !hasObligation &&
      !hasBoundAt &&
      Number(settledAmount) === 0 &&
      !hasSettledAt
    );
  }
  if (state === 'provisioning') {
    return (
      hasProvisioningStart &&
      !hasObligation &&
      !hasBoundAt &&
      Number(settledAmount) === 0 &&
      !hasSettledAt
    );
  }
  if (state === 'expired-unprovisioned') {
    return (
      !hasObligation &&
      !hasBoundAt &&
      Number(settledAmount) === 0 &&
      !hasSettledAt
    );
  }
  if (
    state !== 'bound' &&
    state !== 'bound-expired' &&
    state !== 'partial' &&
    state !== 'settled'
  )
    return false;
  if (!hasProvisioningStart || !hasObligation || !hasBoundAt) return false;
  if (state === 'bound' || state === 'bound-expired') {
    return Number(settledAmount) === 0 && !hasSettledAt;
  }
  if (state === 'partial') {
    return (
      Number(settledAmount) > 0 &&
      Number(settledAmount) < Number(amount) &&
      !hasSettledAt
    );
  }
  return Number(settledAmount) === Number(amount) && hasSettledAt;
}

function projectionPaymentItemDueEvidence(
  fields: Record<string, unknown>
): boolean {
  const dueKind = fields.dueKind;
  const has = (key: string) =>
    Object.prototype.hasOwnProperty.call(fields, key);
  if (dueKind === 'immediate') {
    return (
      !has('dueRule') &&
      !has('dueAt') &&
      !has('dueOffsetHours') &&
      !has('dueTimezone') &&
      !has('dueLocalDate') &&
      !has('dueUtcOffsetSeconds')
    );
  }
  if (dueKind === 'after-creation') {
    return (
      !has('dueRule') &&
      !has('dueAt') &&
      projectionInteger(fields.dueOffsetHours) &&
      Number(fields.dueOffsetHours) <= 8_760 &&
      !has('dueTimezone') &&
      !has('dueLocalDate') &&
      !has('dueUtcOffsetSeconds')
    );
  }
  if (dueKind !== 'local-date') return false;
  return (
    (fields.dueRule === 'on-arrival' ||
      fields.dueRule === 'days-before-arrival') &&
    projectionDate(fields.dueAt) &&
    projectionText(fields.dueTimezone, 64) &&
    projectionDateOnly(fields.dueLocalDate) &&
    projectionInteger(fields.dueUtcOffsetSeconds, true) &&
    Number(fields.dueUtcOffsetSeconds) <= 50_400 &&
    !has('dueOffsetHours')
  );
}

function projectionRequired(
  fields: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  return keys.every((key) => Object.prototype.hasOwnProperty.call(fields, key));
}

/**
 * Validate the relational shape of the payment records after projection.
 * `isSafeBookingPrivacyExportRecord` protects each record's field vocabulary;
 * this companion check prevents an exporter or tampered row from cross-linking
 * a case, receipt, item, schedule, and hold to different payment evidence.
 */
export function isSafeBookingPaymentPrivacyExport(
  records: readonly DataSubjectExportRecord[]
): boolean {
  if (
    !Array.isArray(records) ||
    !records.every((record) => isSafeBookingPrivacyExportRecord(record))
  )
    return false;
  const paymentRecords = records.filter((record) =>
    bookingPaymentExportRecordTypes.has(record.recordType)
  );
  if (
    !paymentRecords.every((record) => isSafeBookingPrivacyExportRecord(record))
  )
    return false;
  const ids = new Set(paymentRecords.map((record) => record.recordId));
  if (ids.size !== paymentRecords.length) return false;
  const byType = (type: string) =>
    paymentRecords.filter((record) => record.recordType === type);
  const holds = byType('booking.payment-hold');
  const schedules = byType('booking.payment-schedule');
  const items = byType('booking.payment-schedule-item');
  const receipts = byType('booking.payment-settlement-receipt');
  const cases = byType('booking.payment-reconciliation-case');
  const holdIds = new Set(holds.map((record) => record.recordId));
  const scheduleById = new Map(
    schedules.map((record) => [record.recordId, projectionFields(record)])
  );
  const itemById = new Map(
    items.map((record) => [record.recordId, projectionFields(record)])
  );
  const receiptById = new Map(
    receipts.map((record) => [record.recordId, projectionFields(record)])
  );
  if (
    holds.some((record) => {
      const fields = projectionFields(record);
      const state = fields.state;
      const hasReleasedAt = Object.prototype.hasOwnProperty.call(
        fields,
        'releasedAt'
      );
      const hasConfirmedAt = Object.prototype.hasOwnProperty.call(
        fields,
        'confirmedAt'
      );
      const createdAt = fields.createdAt;
      const updatedAt = fields.updatedAt;
      const expiresAt = fields.expiresAt;
      const lifecycle =
        state === 'active'
          ? !hasReleasedAt &&
            !hasConfirmedAt &&
            projectionDate(updatedAt) &&
            projectionDate(expiresAt) &&
            new Date(updatedAt).getTime() < new Date(expiresAt).getTime()
          : state === 'released' || state === 'expired'
            ? hasReleasedAt &&
              !hasConfirmedAt &&
              projectionDate(fields.releasedAt) &&
              projectionDate(updatedAt) &&
              new Date(fields.releasedAt).getTime() ===
                new Date(updatedAt).getTime() &&
              projectionDate(createdAt) &&
              new Date(fields.releasedAt).getTime() >=
                new Date(createdAt).getTime()
            : state === 'confirmed'
              ? !hasReleasedAt &&
                hasConfirmedAt &&
                projectionDate(fields.confirmedAt) &&
                projectionDate(updatedAt) &&
                projectionDate(expiresAt) &&
                new Date(fields.confirmedAt).getTime() ===
                  new Date(updatedAt).getTime() &&
                new Date(fields.confirmedAt).getTime() <
                  new Date(expiresAt).getTime()
              : false;
      return (
        !projectionRequired(fields, [
          'resourceId',
          'offerHoldId',
          'quoteId',
          'quoteSnapshotHash',
          'arrival',
          'departure',
          'currency',
          'state',
          'expiresAt',
          'lockVersion',
          'createdAt',
          'updatedAt'
        ]) ||
        !projectionText(fields.resourceId, 36) ||
        !projectionText(fields.offerHoldId, 36) ||
        !projectionText(fields.quoteId, 36) ||
        !projectionHash(fields.quoteSnapshotHash) ||
        !projectionText(fields.currency, 3) ||
        !['active', 'released', 'confirmed', 'expired'].includes(
          String(state)
        ) ||
        !projectionDateOnly(fields.arrival) ||
        !projectionDateOnly(fields.departure) ||
        String(fields.arrival) >= String(fields.departure) ||
        !projectionDate(fields.expiresAt) ||
        !projectionDate(fields.createdAt) ||
        !projectionDate(fields.updatedAt) ||
        !projectionInteger(fields.lockVersion) ||
        new Date(String(createdAt)).getTime() >
          new Date(String(updatedAt)).getTime() ||
        new Date(String(expiresAt)).getTime() <=
          new Date(String(createdAt)).getTime() ||
        !lifecycle
      );
    })
  )
    return false;
  if (
    schedules.some((record) => {
      const fields = projectionFields(record);
      const hold = holds.find(
        (candidate) => candidate.recordId === String(fields.paymentHoldId)
      );
      const holdFields = hold ? projectionFields(hold) : undefined;
      const state = fields.state;
      const hasClosedAt = Object.prototype.hasOwnProperty.call(
        fields,
        'closedAt'
      );
      const closedLifecycle =
        state === 'pending-binding' || state === 'collectable'
          ? !hasClosedAt
          : (state === 'confirmed' ||
              state === 'expired' ||
              state === 'reconciled') &&
            hasClosedAt &&
            projectionDate(fields.closedAt);
      return (
        !projectionRequired(fields, [
          'resourceId',
          'intakeId',
          'paymentHoldId',
          'quoteId',
          'quoteSnapshotVersion',
          'quoteSnapshotHash',
          'resourceVersion',
          'resourceTimezone',
          'pricingPlanId',
          'pricingPlanVersion',
          'reservationPolicyId',
          'reservationPolicyVersion',
          'reservationPolicyHash',
          'currency',
          'arrival',
          'departure',
          'scheduleMode',
          'totalMinor',
          'rounding',
          'snapshotVersion',
          'scheduleEvidenceHash',
          'state',
          'lockVersion',
          'createdAt'
        ]) ||
        !holdIds.has(String(fields.paymentHoldId)) ||
        !holdFields ||
        !projectionText(fields.resourceId, 36) ||
        !projectionText(fields.intakeId, 36) ||
        !projectionText(fields.paymentHoldId, 36) ||
        !projectionText(fields.quoteId, 36) ||
        fields.resourceId !== holdFields.resourceId ||
        fields.quoteId !== holdFields.quoteId ||
        fields.quoteSnapshotHash !== holdFields.quoteSnapshotHash ||
        fields.arrival !== holdFields.arrival ||
        fields.departure !== holdFields.departure ||
        fields.currency !== holdFields.currency ||
        fields.quoteSnapshotVersion !== 'booking-quote-snapshot-v2' ||
        !projectionHash(fields.quoteSnapshotHash) ||
        !projectionHash(fields.reservationPolicyHash) ||
        !projectionHash(fields.scheduleEvidenceHash) ||
        !projectionText(fields.currency, 3) ||
        !projectionText(fields.quoteSnapshotVersion, 64) ||
        !projectionText(fields.resourceTimezone, 64) ||
        !projectionText(fields.pricingPlanId, 128) ||
        !projectionText(fields.reservationPolicyId, 128) ||
        !projectionDateOnly(fields.arrival) ||
        !projectionDateOnly(fields.departure) ||
        String(fields.arrival) >= String(fields.departure) ||
        !['deposit', 'full'].includes(String(fields.scheduleMode)) ||
        fields.rounding !== 'half-up' ||
        ![
          'booking-payment-schedule-v1',
          'booking-payment-schedule-v2'
        ].includes(String(fields.snapshotVersion)) ||
        !projectionInteger(fields.resourceVersion) ||
        !projectionInteger(fields.pricingPlanVersion) ||
        !projectionInteger(fields.reservationPolicyVersion) ||
        !projectionInteger(fields.totalMinor) ||
        ![
          'pending-binding',
          'collectable',
          'confirmed',
          'expired',
          'reconciled'
        ].includes(String(state)) ||
        !projectionInteger(fields.lockVersion) ||
        !projectionDate(fields.createdAt) ||
        !closedLifecycle ||
        (hasClosedAt &&
          !projectionTimestampOrder(fields, 'createdAt', 'closedAt'))
      );
    })
  )
    return false;
  if (
    items.some((record) => {
      const fields = projectionFields(record);
      const schedule = scheduleById.get(String(fields.scheduleId));
      return (
        !schedule ||
        !projectionRequired(fields, [
          'scheduleId',
          'position',
          'ownerReference',
          'kind',
          'obligationCreateRequestId',
          'obligationCreateRequestHash',
          'dueKind',
          'amountMinor',
          'settledAmountMinor',
          'adjustedMinor',
          'requiredToConfirm',
          'state',
          'lockVersion',
          'createdAt'
        ]) ||
        !projectionInteger(fields.position, true) ||
        !projectionText(fields.ownerReference, 191) ||
        !projectionText(fields.obligationCreateRequestId, 128) ||
        fields.ownerReference !==
          `booking:${fields.scheduleId}:${fields.position}` ||
        fields.obligationCreateRequestId !==
          `booking-obligation:${fields.scheduleId}:${fields.position}` ||
        !projectionHash(fields.obligationCreateRequestHash) ||
        !['full', 'deposit', 'balance'].includes(String(fields.kind)) ||
        !['immediate', 'after-creation', 'local-date'].includes(
          String(fields.dueKind)
        ) ||
        !projectionPaymentItemDueEvidence(fields) ||
        !Number.isSafeInteger(fields.adjustedMinor) ||
        Number(fields.amountMinor) - Number(fields.adjustedMinor) >
          Number(schedule.totalMinor) ||
        ![
          'pending-binding',
          'provisioning',
          'bound',
          'bound-expired',
          'expired-unprovisioned',
          'partial',
          'settled'
        ].includes(String(fields.state)) ||
        !projectionInteger(fields.lockVersion) ||
        !projectionDate(fields.createdAt) ||
        !projectionPaymentItemLifecycle(fields)
      );
    })
  )
    return false;
  if (
    holds.some(
      (hold) =>
        !schedules.some(
          (schedule) =>
            projectionFields(schedule).paymentHoldId === hold.recordId
        )
    )
  )
    return false;
  if (
    schedules.some(
      (schedule) =>
        !items.some(
          (item) => projectionFields(item).scheduleId === schedule.recordId
        )
    )
  )
    return false;
  const positionsBySchedule = new Map<string, Set<number>>();
  for (const record of items) {
    const fields = projectionFields(record);
    const scheduleId = String(fields.scheduleId);
    const positions = positionsBySchedule.get(scheduleId) ?? new Set<number>();
    const position = Number(fields.position);
    if (positions.has(position)) return false;
    positions.add(position);
    positionsBySchedule.set(scheduleId, positions);
  }
  if (
    receipts.some((record) => {
      const fields = projectionFields(record);
      const item = itemById.get(String(fields.scheduleItemId));
      const schedule = item
        ? scheduleById.get(String(item.scheduleId))
        : undefined;
      return (
        !item ||
        !schedule ||
        fields.paymentHoldId !== schedule.paymentHoldId ||
        fields.obligationId !== item.obligationId ||
        !projectionRequired(fields, [
          'scheduleItemId',
          'paymentHoldId',
          'settlementId',
          'obligationId',
          'idempotencyKey',
          'evidenceHash',
          'amountMinor',
          'currency',
          'settledAt',
          'outcome',
          'createdAt'
        ]) ||
        !projectionText(fields.scheduleItemId, 36) ||
        !projectionText(fields.paymentHoldId, 36) ||
        !projectionText(fields.settlementId, 128) ||
        !projectionText(fields.obligationId, 128) ||
        !projectionText(fields.idempotencyKey, 128) ||
        !projectionHash(fields.evidenceHash) ||
        !projectionInteger(fields.amountMinor) ||
        !projectionText(fields.currency, 3) ||
        !projectionDate(fields.settledAt) ||
        !projectionDate(fields.createdAt) ||
        new Date(fields.settledAt).getTime() <
          new Date(fields.createdAt).getTime() ||
        fields.currency !== schedule.currency ||
        !['recorded', 'confirmed', 'reconciled'].includes(
          String(fields.outcome)
        ) ||
        !projectionInteger(item.amountMinor) ||
        (fields.outcome !== 'reconciled' &&
          Number(fields.amountMinor) > Number(item.amountMinor))
      );
    })
  )
    return false;
  const receiptsByItem = new Map<string, number[]>();
  for (const record of receipts) {
    const fields = projectionFields(record);
    const current = receiptsByItem.get(String(fields.scheduleItemId)) ?? [];
    current.push(Number(fields.amountMinor));
    receiptsByItem.set(String(fields.scheduleItemId), current);
  }
  if (
    [...receiptsByItem.entries()].some(([itemId, amounts]) => {
      const item = itemById.get(itemId);
      const total = amounts.reduce((sum, amount) => sum + amount, 0);
      return (
        !item ||
        !projectionInteger(item.settledAmountMinor, true) ||
        !Number.isSafeInteger(total) ||
        total < Number(item.settledAmountMinor)
      );
    })
  )
    return false;
  return cases.every((record) => {
    const fields = projectionFields(record);
    const receipt = receiptById.get(String(fields.receiptId));
    const item = receipt
      ? itemById.get(String(receipt.scheduleItemId))
      : undefined;
    const schedule = item
      ? scheduleById.get(String(item.scheduleId))
      : undefined;
    return (
      Boolean(receipt && item && schedule) &&
      fields.scheduleId === item?.scheduleId &&
      fields.paymentHoldId === schedule?.paymentHoldId &&
      projectionRequired(fields, [
        'receiptId',
        'scheduleId',
        'paymentHoldId',
        'caseCode',
        'state',
        'createdAt'
      ]) &&
      projectionText(fields.receiptId, 36) &&
      projectionText(fields.scheduleId, 36) &&
      projectionText(fields.paymentHoldId, 36) &&
      projectionText(fields.caseCode, 32) &&
      [
        'late-settlement',
        'inactive-hold',
        'excess-settlement',
        'availability-conflict',
        'confirmation-unavailable'
      ].includes(String(fields.caseCode)) &&
      ['open', 'resolved'].includes(String(fields.state)) &&
      projectionDate(fields.createdAt) &&
      ((fields.state === 'open' &&
        !Object.prototype.hasOwnProperty.call(fields, 'closedAt')) ||
        (fields.state === 'resolved' &&
          projectionDate(fields.closedAt) &&
          new Date(fields.closedAt).getTime() >=
            new Date(fields.createdAt).getTime()))
    );
  });
}

export type BookingPrivacyDataClass = Extract<
  DataSubjectDataClass,
  'booking' | 'communication' | 'payment'
>;
export type BookingPrivacyBlocker = RetentionBlockerCode;
export type BookingPrivacyOutcome = RetentionCompletionOutcome;
