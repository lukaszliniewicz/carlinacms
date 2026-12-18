import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';

/** Hard bounds for provider-neutral calendar/channel capability DTOs. */
export const calendarChannelBounds = Object.freeze({
  resourceReferenceCharacters: 120,
  sourceCodeCharacters: 64,
  sourceKeyCharacters: 256,
  idempotencyKeyCharacters: 128,
  correlationIdCharacters: 128,
  consumerReferenceCharacters: 120,
  hashCharacters: 64,
  timestampCharacters: 32,
  publicationEntries: 5_000
} as const);

export type AvailabilityConstraintState = 'active' | 'cancelled';

/**
 * One canonical external availability observation delivered to an owning
 * booking/commerce domain. All references are opaque and must contain no PII.
 * `sourceRevision` is assigned monotonically by the channel domain after it
 * has normalized provider-native sequence/update evidence.
 */
export interface AvailabilityConstraintObservation {
  readonly resourceReference: string;
  readonly sourceCode: string;
  readonly sourceKey: string;
  readonly sourceRevision: number;
  readonly state: AvailabilityConstraintState;
  /** Civil arrival date in the resource timezone. */
  readonly startDate: string;
  /** Exclusive civil departure/end date in the resource timezone. */
  readonly endDate: string;
  readonly observedAt: string;
  /** SHA-256 commitment to the normalized provider evidence. */
  readonly evidenceHash: string;
  readonly idempotencyKey: string;
  readonly correlationId: string;
}

export interface AvailabilityConstraintProofV1 extends AvailabilityConstraintObservation {
  readonly proofVersion: 'availability-constraint-proof-v1';
  /** Opaque identity owned by the consuming domain. */
  readonly constraintReference: string;
  /** Positive consumer-side optimistic version after this observation. */
  readonly consumerVersion: number;
}

export type AvailabilityConstraintOutcome =
  'applied' | 'replayed' | 'ignored-stale';

export type AvailabilityCapabilityErrorCode =
  'invalid-input' | 'not-found' | 'conflict' | 'unavailable';

export interface AvailabilityCapabilityError {
  readonly code: AvailabilityCapabilityErrorCode;
  readonly retryable: boolean;
  readonly correlationId: string;
}

export type AvailabilityConstraintResult =
  | {
      readonly ok: true;
      readonly outcome: AvailabilityConstraintOutcome;
      readonly proof: AvailabilityConstraintProofV1;
    }
  | {
      readonly ok: false;
      readonly error: AvailabilityCapabilityError;
    };

/**
 * Installation-owned sink for external constraints. The provider must make
 * exact retries idempotent, reject changed evidence under one idempotency key,
 * and ignore a lower source revision without resurrecting stale availability.
 */
export interface AvailabilityConstraintConsumerContract {
  applyConstraint(
    observation: AvailabilityConstraintObservation
  ): Promise<AvailabilityConstraintResult>;
}

export type AvailabilityPublicationOrigin = 'internal' | 'manual' | 'external';

/**
 * One PII-free unavailable interval. The publication key is stable but opaque;
 * consumers must not infer reservation, hold, guest, or provider identity.
 */
export interface AvailabilityPublicationEntry {
  readonly publicationKey: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly origin: AvailabilityPublicationOrigin;
  /** Required only for an external interval so an adapter can prevent loops. */
  readonly provenanceSource?: string;
}

export interface AvailabilityPublicationRequest {
  readonly resourceReference: string;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
  readonly correlationId: string;
}

export interface AvailabilityPublicationSnapshotV1 extends AvailabilityPublicationRequest {
  readonly snapshotVersion: 'availability-publication-snapshot-v1';
  readonly snapshotHash: string;
  readonly generatedAt: string;
  /** Sorted by `publicationKey`, unique, and bounded. */
  readonly entries: readonly AvailabilityPublicationEntry[];
}

export type AvailabilityPublicationResult =
  | {
      readonly ok: true;
      readonly value: AvailabilityPublicationSnapshotV1;
    }
  | {
      readonly ok: false;
      readonly error: AvailabilityCapabilityError;
    };

/**
 * Installation-owned source of a complete bounded PII-free availability
 * snapshot. Channels compare snapshots and publish cancellations themselves;
 * they never become booking transaction authority.
 */
export interface AvailabilityPublicationSourceContract {
  readAvailability(
    request: AvailabilityPublicationRequest
  ): Promise<AvailabilityPublicationResult>;
}

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const hashPattern = /^[a-f0-9]{64}$/u;
const civilDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const constraintProofVersion = 'availability-constraint-proof-v1' as const;
const publicationSnapshotVersion =
  'availability-publication-snapshot-v1' as const;
const constraintStates: readonly AvailabilityConstraintState[] = Object.freeze([
  'active',
  'cancelled'
]);
const constraintOutcomes: readonly AvailabilityConstraintOutcome[] =
  Object.freeze(['applied', 'replayed', 'ignored-stale']);
const errorCodes: readonly AvailabilityCapabilityErrorCode[] = Object.freeze([
  'invalid-input',
  'not-found',
  'conflict',
  'unavailable'
]);
const publicationOrigins: readonly AvailabilityPublicationOrigin[] =
  Object.freeze(['internal', 'manual', 'external']);

function exactRecord(value: object, keys: readonly string[]): boolean {
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== 'string')
    ) {
      return false;
    }
    const actual = (ownKeys as string[]).sort();
    const expected = [...keys].sort();
    return (
      actual.every((key, index) => key === expected[index]) &&
      actual.every((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return (
          descriptor?.enumerable === true &&
          descriptor.get === undefined &&
          descriptor.set === undefined
        );
      })
    );
  } catch {
    return false;
  }
}

function validOpaque(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    identifierPattern.test(value)
  );
}

function validPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function validTimestamp(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > calendarChannelBounds.timestampCharacters
  ) {
    return false;
  }
  try {
    return value === new Date(value).toISOString();
  } catch {
    return false;
  }
}

function civilDateOrdinal(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = civilDatePattern.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9_999 || month < 1 || month > 12 || day < 1) {
    return null;
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [
    31,
    leap ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ];
  if (day > monthDays[month - 1]!) return null;
  // Lexical YYYY-MM-DD order is chronological for this fixed-width range.
  return year * 10_000 + month * 100 + day;
}

function validInterval(startDate: unknown, endDate: unknown): boolean {
  const start = civilDateOrdinal(startDate);
  const end = civilDateOrdinal(endDate);
  return start !== null && end !== null && start < end;
}

function validHash(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === calendarChannelBounds.hashCharacters &&
    hashPattern.test(value)
  );
}

function constraintValues(
  value: Partial<AvailabilityConstraintObservation>
): value is AvailabilityConstraintObservation {
  return (
    validOpaque(
      value.resourceReference,
      calendarChannelBounds.resourceReferenceCharacters
    ) &&
    validOpaque(value.sourceCode, calendarChannelBounds.sourceCodeCharacters) &&
    validOpaque(value.sourceKey, calendarChannelBounds.sourceKeyCharacters) &&
    validPositiveInteger(value.sourceRevision) &&
    constraintStates.includes(value.state as AvailabilityConstraintState) &&
    validInterval(value.startDate, value.endDate) &&
    validTimestamp(value.observedAt) &&
    validHash(value.evidenceHash) &&
    validOpaque(
      value.idempotencyKey,
      calendarChannelBounds.idempotencyKeyCharacters
    ) &&
    validOpaque(
      value.correlationId,
      calendarChannelBounds.correlationIdCharacters
    )
  );
}

const constraintKeys = Object.freeze([
  'correlationId',
  'endDate',
  'evidenceHash',
  'idempotencyKey',
  'observedAt',
  'resourceReference',
  'sourceCode',
  'sourceKey',
  'sourceRevision',
  'startDate',
  'state'
] as const);

export function isValidAvailabilityConstraintObservation(
  value: unknown
): value is AvailabilityConstraintObservation {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    exactRecord(value, constraintKeys) &&
    constraintValues(value as Partial<AvailabilityConstraintObservation>)
  );
}

export function normalizeAvailabilityConstraintObservation(
  value: unknown
): AvailabilityConstraintObservation {
  if (!isValidAvailabilityConstraintObservation(value)) {
    throw new TypeError('Availability constraint observation is invalid.');
  }
  return freezeConstraintObservation(value);
}

function freezeConstraintObservation(
  value: AvailabilityConstraintObservation
): AvailabilityConstraintObservation {
  return Object.freeze({
    resourceReference: value.resourceReference,
    sourceCode: value.sourceCode,
    sourceKey: value.sourceKey,
    sourceRevision: value.sourceRevision,
    state: value.state,
    startDate: value.startDate,
    endDate: value.endDate,
    observedAt: value.observedAt,
    evidenceHash: value.evidenceHash,
    idempotencyKey: value.idempotencyKey,
    correlationId: value.correlationId
  });
}

function validError(value: unknown): value is AvailabilityCapabilityError {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactRecord(value, ['code', 'correlationId', 'retryable'])
  )
    return false;
  const candidate = value as Partial<AvailabilityCapabilityError>;
  return (
    errorCodes.includes(candidate.code as AvailabilityCapabilityErrorCode) &&
    typeof candidate.retryable === 'boolean' &&
    (candidate.code === 'unavailable' || candidate.retryable === false) &&
    validOpaque(
      candidate.correlationId,
      calendarChannelBounds.correlationIdCharacters
    )
  );
}

function validConstraintProof(
  value: unknown
): value is AvailabilityConstraintProofV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return (
    exactRecord(value, [
      ...constraintKeys,
      'constraintReference',
      'consumerVersion',
      'proofVersion'
    ]) &&
    (value as Partial<AvailabilityConstraintProofV1>).proofVersion ===
      constraintProofVersion &&
    validOpaque(
      (value as Partial<AvailabilityConstraintProofV1>).constraintReference,
      calendarChannelBounds.consumerReferenceCharacters
    ) &&
    validPositiveInteger(
      (value as Partial<AvailabilityConstraintProofV1>).consumerVersion
    ) &&
    constraintValues(value as Partial<AvailabilityConstraintObservation>)
  );
}

export function isValidAvailabilityConstraintResult(
  value: unknown
): value is AvailabilityConstraintResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Object.hasOwn(value, 'proof')) {
    if (!exactRecord(value, ['ok', 'outcome', 'proof'])) return false;
    const candidate = value as Partial<
      Extract<AvailabilityConstraintResult, { ok: true }>
    >;
    return (
      candidate.ok === true &&
      constraintOutcomes.includes(
        candidate.outcome as AvailabilityConstraintOutcome
      ) &&
      validConstraintProof(candidate.proof)
    );
  }
  if (!exactRecord(value, ['error', 'ok'])) return false;
  const candidate = value as Partial<
    Extract<AvailabilityConstraintResult, { ok: false }>
  >;
  return candidate.ok === false && validError(candidate.error);
}

function freezeConstraintProof(
  value: AvailabilityConstraintProofV1
): AvailabilityConstraintProofV1 {
  return Object.freeze({
    proofVersion: constraintProofVersion,
    constraintReference: value.constraintReference,
    consumerVersion: value.consumerVersion,
    ...freezeConstraintObservation(value)
  });
}

export function normalizeAvailabilityConstraintResult(
  value: unknown
): AvailabilityConstraintResult {
  if (!isValidAvailabilityConstraintResult(value)) {
    throw new TypeError('Availability constraint result is invalid.');
  }
  if (value.ok) {
    return Object.freeze({
      ok: true as const,
      outcome: value.outcome,
      proof: freezeConstraintProof(value.proof)
    });
  }
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code: value.error.code,
      retryable: value.error.retryable,
      correlationId: value.error.correlationId
    })
  });
}

const publicationRequestKeys = Object.freeze([
  'correlationId',
  'rangeEndDate',
  'rangeStartDate',
  'resourceReference'
] as const);

function publicationRequestValues(
  value: Partial<AvailabilityPublicationRequest>
): boolean {
  return (
    validOpaque(
      value.resourceReference,
      calendarChannelBounds.resourceReferenceCharacters
    ) &&
    validInterval(value.rangeStartDate, value.rangeEndDate) &&
    validOpaque(
      value.correlationId,
      calendarChannelBounds.correlationIdCharacters
    )
  );
}

export function isValidAvailabilityPublicationRequest(
  value: unknown
): value is AvailabilityPublicationRequest {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    exactRecord(value, publicationRequestKeys) &&
    publicationRequestValues(value as Partial<AvailabilityPublicationRequest>)
  );
}

export function normalizeAvailabilityPublicationRequest(
  value: unknown
): AvailabilityPublicationRequest {
  if (!isValidAvailabilityPublicationRequest(value)) {
    throw new TypeError('Availability publication request is invalid.');
  }
  return Object.freeze({
    resourceReference: value.resourceReference,
    rangeStartDate: value.rangeStartDate,
    rangeEndDate: value.rangeEndDate,
    correlationId: value.correlationId
  });
}

function validPublicationEntry(
  value: unknown
): value is AvailabilityPublicationEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const hasSource = Object.hasOwn(value, 'provenanceSource');
  if (
    !exactRecord(value, [
      'endDate',
      'origin',
      'publicationKey',
      'revision',
      'startDate',
      'updatedAt',
      ...(hasSource ? ['provenanceSource'] : [])
    ])
  )
    return false;
  const candidate = value as Partial<AvailabilityPublicationEntry>;
  if (
    !validOpaque(
      candidate.publicationKey,
      calendarChannelBounds.sourceKeyCharacters
    ) ||
    !validInterval(candidate.startDate, candidate.endDate) ||
    !validPositiveInteger(candidate.revision) ||
    !validTimestamp(candidate.updatedAt) ||
    !publicationOrigins.includes(
      candidate.origin as AvailabilityPublicationOrigin
    )
  ) {
    return false;
  }
  return candidate.origin === 'external'
    ? validOpaque(
        candidate.provenanceSource,
        calendarChannelBounds.sourceCodeCharacters
      )
    : candidate.provenanceSource === undefined;
}

function validPublicationSnapshot(
  value: unknown
): value is AvailabilityPublicationSnapshotV1 {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !exactRecord(value, [
      ...publicationRequestKeys,
      'entries',
      'generatedAt',
      'snapshotHash',
      'snapshotVersion'
    ])
  )
    return false;
  const candidate = value as Partial<AvailabilityPublicationSnapshotV1>;
  if (
    candidate.snapshotVersion !== publicationSnapshotVersion ||
    !validHash(candidate.snapshotHash) ||
    !validTimestamp(candidate.generatedAt) ||
    !Array.isArray(candidate.entries) ||
    candidate.entries.length > calendarChannelBounds.publicationEntries ||
    !publicationRequestValues(candidate)
  )
    return false;
  let previous = '';
  for (const entry of candidate.entries) {
    if (!validPublicationEntry(entry) || entry.publicationKey <= previous)
      return false;
    previous = entry.publicationKey;
  }
  return true;
}

export function isValidAvailabilityPublicationResult(
  value: unknown
): value is AvailabilityPublicationResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Object.hasOwn(value, 'value')) {
    const candidate = value as Partial<
      Extract<AvailabilityPublicationResult, { ok: true }>
    >;
    return (
      exactRecord(value, ['ok', 'value']) &&
      candidate.ok === true &&
      validPublicationSnapshot(candidate.value)
    );
  }
  if (!exactRecord(value, ['error', 'ok'])) return false;
  const candidate = value as Partial<
    Extract<AvailabilityPublicationResult, { ok: false }>
  >;
  return candidate.ok === false && validError(candidate.error);
}

function freezePublicationEntry(
  value: AvailabilityPublicationEntry
): AvailabilityPublicationEntry {
  return Object.freeze({
    publicationKey: value.publicationKey,
    startDate: value.startDate,
    endDate: value.endDate,
    revision: value.revision,
    updatedAt: value.updatedAt,
    origin: value.origin,
    ...(value.provenanceSource === undefined
      ? {}
      : { provenanceSource: value.provenanceSource })
  });
}

export function normalizeAvailabilityPublicationResult(
  value: unknown
): AvailabilityPublicationResult {
  if (!isValidAvailabilityPublicationResult(value)) {
    throw new TypeError('Availability publication result is invalid.');
  }
  if (!value.ok) {
    return Object.freeze({
      ok: false as const,
      error: Object.freeze({
        code: value.error.code,
        retryable: value.error.retryable,
        correlationId: value.error.correlationId
      })
    });
  }
  return Object.freeze({
    ok: true as const,
    value: Object.freeze({
      snapshotVersion: publicationSnapshotVersion,
      snapshotHash: value.value.snapshotHash,
      generatedAt: value.value.generatedAt,
      resourceReference: value.value.resourceReference,
      rangeStartDate: value.value.rangeStartDate,
      rangeEndDate: value.value.rangeEndDate,
      correlationId: value.value.correlationId,
      entries: Object.freeze(value.value.entries.map(freezePublicationEntry))
    })
  });
}

export const availabilityConstraintConsumerCapability =
  defineCapability<AvailabilityConstraintConsumerContract>({
    id: 'availability.constraint-consumer',
    version: 1,
    description:
      'Apply idempotent provider-neutral external availability observations without transferring transaction authority.'
  });

export const availabilityPublicationSourceCapability =
  defineCapability<AvailabilityPublicationSourceContract>({
    id: 'availability.publication-source',
    version: 1,
    description:
      'Read complete bounded PII-free availability snapshots for external channel publication.'
  });

export type AvailabilityConstraintConsumerCapability =
  CapabilityContract<AvailabilityConstraintConsumerContract>;
export type AvailabilityPublicationSourceCapability =
  CapabilityContract<AvailabilityPublicationSourceContract>;
