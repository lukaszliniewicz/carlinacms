import { createHash, randomUUID } from 'node:crypto';

import {
  normalizeAvailabilityConstraintResult,
  type AvailabilityConstraintConsumerContract
} from '@carlinacms/domain-contracts';

import type {
  CalendarCommandContext,
  CalendarIdFactory,
  CalendarNormalizedEventRecord,
  CalendarRepository
} from './contracts';
import {
  calendarProtectedValueFingerprint,
  isValidCalendarProtectedValue,
  type CalendarProtectedValue,
  type CalendarProtectedValueCodec
} from './protected-values';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

export type CalendarChannelAdapterErrorCode =
  | 'full-sync-required'
  | 'invalid-response'
  | 'unsupported-event'
  | 'unauthorized'
  | 'forbidden'
  | 'rate-limited'
  | 'unavailable';

export class CalendarChannelAdapterError extends Error {
  constructor(
    readonly code: CalendarChannelAdapterErrorCode,
    readonly retryable: boolean
  ) {
    super('Calendar channel adapter failed.');
    this.name = 'CalendarChannelAdapterError';
  }
}

export type CalendarChannelEvent =
  | {
      readonly state: 'active';
      readonly providerEventKey: string;
      readonly providerEventReference: string;
      readonly iCalendarUid?: string;
      readonly providerEtag?: string;
      readonly providerSequence: number;
      readonly startDate: string;
      readonly endDate: string;
      readonly observedAt: string;
      readonly evidenceHash: string;
    }
  | {
      readonly state: 'cancelled';
      readonly providerEventKey: string;
      readonly providerEventReference: string;
      readonly iCalendarUid?: string;
      readonly providerEtag?: string;
      readonly providerSequence: number;
      readonly observedAt: string;
      readonly evidenceHash: string;
    };

export interface CalendarChannelSyncResult {
  readonly mode: 'full' | 'incremental';
  /** Only a complete snapshot may cancel previously active omitted events. */
  readonly coverage: 'delta' | 'complete';
  readonly snapshotHash?: string;
  readonly cursor?: string;
  readonly events: readonly CalendarChannelEvent[];
}

export interface CalendarChannelExecutionContext {
  /** Fails when the installation-owned durable-work lease is no longer held. */
  checkpoint(): Promise<void>;
  /**
   * Aborts when the worker is asked to stop. An adapter passes it to its
   * provider calls, so a shutdown cancels a slow request instead of waiting
   * for it. Absent when the work does not run under a worker.
   */
  readonly signal?: AbortSignal;
}

export interface CalendarChannelAdapter {
  synchronize(
    request: Readonly<{ mode: 'full' | 'incremental'; cursor?: string }>,
    context: CalendarChannelExecutionContext
  ): Promise<CalendarChannelSyncResult>;
}

export interface CalendarChannelSyncCoordinatorOptions {
  readonly connectionId: string;
  readonly repository: CalendarRepository;
  readonly protectedValues: CalendarProtectedValueCodec;
  readonly adapter: CalendarChannelAdapter;
  readonly constraintConsumer: AvailabilityConstraintConsumerContract;
  readonly systemActorId: string;
  readonly clock?: { readonly now: () => Date };
  readonly idFactory?: CalendarIdFactory;
  readonly nextReconcileSeconds?: number;
}

export interface CalendarChannelSyncRunRequest {
  /** Unique durable claim/attempt identity, not a reusable schedule ID. */
  readonly runId: string;
  readonly context: CalendarChannelExecutionContext;
}

export interface CalendarChannelSyncRunResult {
  readonly mode: 'full' | 'incremental';
  readonly observedEvents: number;
  readonly deliveredConstraints: number;
  readonly nextReconcileAt: string;
}

interface NormalizedOptions {
  readonly connectionId: string;
  readonly repository: CalendarRepository;
  readonly protectedValues: CalendarProtectedValueCodec;
  readonly adapter: CalendarChannelAdapter;
  readonly constraintConsumer: AvailabilityConstraintConsumerContract;
  readonly systemActorId: string;
  readonly now: () => Date;
  readonly idFactory: CalendarIdFactory;
  readonly nextReconcileSeconds: number;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

function validInstant(value: string): boolean {
  try {
    return new Date(value).toISOString() === value;
  } catch {
    return false;
  }
}

function validCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  try {
    return (
      new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
    );
  } catch {
    return false;
  }
}

function normalizeOptions(
  value: CalendarChannelSyncCoordinatorOptions
): NormalizedOptions {
  if (
    !value ||
    typeof value !== 'object' ||
    !TOKEN.test(value.connectionId) ||
    value.connectionId.length > 36 ||
    !TOKEN.test(value.systemActorId) ||
    value.systemActorId.length > 128 ||
    !value.repository ||
    !value.protectedValues ||
    !value.adapter ||
    !value.constraintConsumer ||
    typeof value.repository.readSyncState !== 'function' ||
    typeof value.repository.readEventByProviderKey !== 'function' ||
    typeof value.protectedValues.protect !== 'function' ||
    typeof value.protectedValues.unprotect !== 'function' ||
    typeof value.adapter.synchronize !== 'function' ||
    typeof value.constraintConsumer.applyConstraint !== 'function'
  ) {
    throw new TypeError(
      'Calendar channel sync coordinator configuration is invalid.'
    );
  }
  const seconds = value.nextReconcileSeconds ?? 900;
  if (!Number.isSafeInteger(seconds) || seconds < 300 || seconds > 86_400) {
    throw new TypeError(
      'Calendar channel sync coordinator configuration is invalid.'
    );
  }
  return Object.freeze({
    connectionId: value.connectionId,
    repository: value.repository,
    protectedValues: value.protectedValues,
    adapter: value.adapter,
    constraintConsumer: value.constraintConsumer,
    systemActorId: value.systemActorId,
    now: value.clock ? () => value.clock!.now() : () => new Date(),
    idFactory: value.idFactory ?? { next: randomUUID },
    nextReconcileSeconds: seconds
  });
}

function trustedNow(options: NormalizedOptions): Date {
  const now = options.now();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('Calendar channel clock returned an invalid date.');
  }
  return new Date(now.getTime());
}

function command(
  options: NormalizedOptions,
  runId: string,
  action: string,
  fields: readonly unknown[]
): CalendarCommandContext {
  const requestId = sha256([
    'calendar-channel-sync-v1',
    runId,
    action,
    ...fields
  ]);
  const now = trustedNow(options);
  return Object.freeze({
    requestId,
    requestHash: sha256([action, ...fields]),
    correlationId: runId,
    actor: Object.freeze({
      surface: 'system' as const,
      systemActorId: options.systemActorId
    }),
    now,
    idFactory: options.idFactory
  });
}

async function protect(
  options: NormalizedOptions,
  purpose: Parameters<CalendarProtectedValueCodec['protect']>[0],
  plaintext: string
): Promise<CalendarProtectedValue> {
  const value = await options.protectedValues.protect(purpose, plaintext);
  if (
    !isValidCalendarProtectedValue(value) ||
    value.fingerprint !== calendarProtectedValueFingerprint(purpose, plaintext)
  ) {
    throw new TypeError(
      'Calendar protected-value codec violated its contract.'
    );
  }
  return value;
}

function assertChannelEvent(value: CalendarChannelEvent): void {
  if (
    !value ||
    typeof value !== 'object' ||
    !HASH.test(value.providerEventKey) ||
    value.providerEventKey !==
      calendarProtectedValueFingerprint(
        'provider-event-reference',
        value.providerEventReference
      ) ||
    !HASH.test(value.evidenceHash) ||
    !Number.isSafeInteger(value.providerSequence) ||
    value.providerSequence < 0 ||
    value.providerSequence > 2_147_483_647 ||
    !validInstant(value.observedAt) ||
    (value.state !== 'active' && value.state !== 'cancelled') ||
    (value.state === 'active' &&
      (!validCivilDate(value.startDate) ||
        !validCivilDate(value.endDate) ||
        value.endDate <= value.startDate))
  ) {
    throw new CalendarChannelAdapterError('invalid-response', false);
  }
}

function repositoryFailure(kind: string): never {
  throw new CalendarChannelAdapterError(
    kind === 'unavailable' ? 'unavailable' : 'invalid-response',
    kind === 'unavailable'
  );
}

function failureCode(error: unknown): string {
  if (error instanceof CalendarChannelAdapterError)
    return `adapter-${error.code}`;
  return 'calendar-sync-unavailable';
}

export function createCalendarChannelSyncCoordinator(
  optionsValue: CalendarChannelSyncCoordinatorOptions
) {
  const options = normalizeOptions(optionsValue);
  return Object.freeze({
    async synchronize(
      request: CalendarChannelSyncRunRequest
    ): Promise<CalendarChannelSyncRunResult> {
      if (
        !request ||
        typeof request !== 'object' ||
        !ID.test(request.runId) ||
        !request.context ||
        typeof request.context.checkpoint !== 'function'
      ) {
        throw new TypeError('Calendar channel sync run request is invalid.');
      }
      const { runId, context } = request;
      await context.checkpoint();
      const connection = await options.repository.readConnection(
        options.connectionId
      );
      let syncState = await options.repository.readSyncState(
        options.connectionId
      );
      if (
        !connection ||
        !syncState ||
        connection.state !== 'active' ||
        connection.direction === 'export'
      )
        repositoryFailure('invalid-response');

      // An installation-owned durable lease guarantees this new attempt is the
      // sole claimant. Resolve an interrupted prior attempt before beginning.
      if (syncState.status === 'running') {
        const recovered = await options.repository.failSync(
          {
            connectionId: options.connectionId,
            errorCode: 'interrupted-attempt',
            nextReconcileAt: new Date(trustedNow(options).getTime() + 300_000),
            expectedVersion: syncState.version
          },
          command(options, runId, 'recover', [syncState.version])
        );
        if (recovered.kind !== 'ok') repositoryFailure(recovered.kind);
        syncState = recovered.value;
      }

      let requestedMode: 'full' | 'incremental' = syncState.cursor
        ? 'incremental'
        : 'full';
      let cursor: string | undefined;
      if (requestedMode === 'incremental') {
        cursor = await options.protectedValues.unprotect(
          'sync-cursor',
          syncState.cursor!
        );
        if (!cursor)
          throw new TypeError('Calendar protected cursor is invalid.');
      }
      const begun = await options.repository.beginSync(
        {
          connectionId: options.connectionId,
          mode: requestedMode,
          expectedVersion: syncState.version
        },
        command(options, runId, 'begin', [requestedMode, syncState.version])
      );
      if (begun.kind !== 'ok') repositoryFailure(begun.kind);
      const runningVersion = begun.value.version;

      try {
        let result: CalendarChannelSyncResult;
        try {
          result = await options.adapter.synchronize(
            Object.freeze({
              mode: requestedMode,
              ...(cursor ? { cursor } : {})
            }),
            context
          );
        } catch (error) {
          if (
            !(error instanceof CalendarChannelAdapterError) ||
            error.code !== 'full-sync-required' ||
            requestedMode !== 'incremental'
          )
            throw error;
          requestedMode = 'full';
          result = await options.adapter.synchronize(
            Object.freeze({ mode: 'full' }),
            context
          );
        }
        if (
          result.mode !== requestedMode ||
          (result.coverage !== 'delta' && result.coverage !== 'complete') ||
          (result.coverage === 'complete' &&
            (typeof result.snapshotHash !== 'string' ||
              !HASH.test(result.snapshotHash))) ||
          (result.coverage === 'delta' && result.snapshotHash !== undefined) ||
          !Array.isArray(result.events) ||
          result.events.length > 5_000
        ) {
          throw new CalendarChannelAdapterError('invalid-response', false);
        }
        const observedEvents = [...result.events];
        if (result.coverage === 'complete') {
          const activeRows = await options.repository.listActiveEventsForSync(
            options.connectionId,
            5_001
          );
          if (!activeRows || activeRows.length > 5_000) {
            throw new CalendarChannelAdapterError('invalid-response', false);
          }
          const present = new Set(
            result.events.map((entry) => entry.providerEventKey)
          );
          for (const row of activeRows) {
            if (present.has(row.providerEventKey)) continue;
            const providerEventReference =
              await options.protectedValues.unprotect(
                'provider-event-reference',
                row.providerEventReference
              );
            const iCalendarUid = row.iCalendarUid
              ? await options.protectedValues.unprotect(
                  'ical-uid',
                  row.iCalendarUid
                )
              : undefined;
            const providerEtag = row.providerEtag
              ? await options.protectedValues.unprotect(
                  'provider-etag',
                  row.providerEtag
                )
              : undefined;
            observedEvents.push(
              Object.freeze({
                state: 'cancelled' as const,
                providerEventKey: row.providerEventKey,
                providerEventReference,
                ...(iCalendarUid ? { iCalendarUid } : {}),
                ...(providerEtag ? { providerEtag } : {}),
                providerSequence: row.sequence,
                observedAt: trustedNow(options).toISOString(),
                evidenceHash: sha256([
                  'calendar-complete-snapshot-absence-v1',
                  result.snapshotHash,
                  row.providerEventKey,
                  row.evidenceHash
                ])
              })
            );
          }
        }
        let deliveredConstraints = 0;
        const seenEventKeys = new Set<string>();
        for (const event of observedEvents) {
          await context.checkpoint();
          assertChannelEvent(event);
          if (seenEventKeys.has(event.providerEventKey)) {
            throw new CalendarChannelAdapterError('invalid-response', false);
          }
          seenEventKeys.add(event.providerEventKey);
          const current =
            event.state === 'cancelled'
              ? await options.repository.readEventByProviderKey(
                  options.connectionId,
                  event.providerEventKey
                )
              : null;
          if (event.state === 'cancelled' && !current) continue;
          const startDate =
            event.state === 'active' ? event.startDate : current!.startDate;
          const endDate =
            event.state === 'active' ? event.endDate : current!.endDate;
          const providerEventReference = await protect(
            options,
            'provider-event-reference',
            event.providerEventReference
          );
          const iCalendarUid = event.iCalendarUid
            ? await protect(options, 'ical-uid', event.iCalendarUid)
            : current?.iCalendarUid;
          const providerEtag = event.providerEtag
            ? await protect(options, 'provider-etag', event.providerEtag)
            : current?.providerEtag;
          const observed = await options.repository.upsertEvent(
            {
              connectionId: options.connectionId,
              providerEventKey: event.providerEventKey,
              providerEventReference,
              ...(iCalendarUid ? { iCalendarUid } : {}),
              ...(providerEtag ? { providerEtag } : {}),
              sequence: event.providerSequence,
              state: event.state,
              origin: 'remote',
              startDate,
              endDate,
              observedAt: new Date(event.observedAt),
              evidenceHash: event.evidenceHash
            },
            command(options, runId, 'observe', [
              event.providerEventKey,
              event.evidenceHash
            ])
          );
          if (observed.kind !== 'ok') repositoryFailure(observed.kind);
          const normalized: CalendarNormalizedEventRecord = observed.value;
          if (
            normalized.constraintDeliveryState !== 'pending' &&
            normalized.constraintDeliveryState !== 'error'
          )
            continue;
          const observation = Object.freeze({
            resourceReference: connection.resourceReference,
            sourceCode: connection.code,
            sourceKey: normalized.providerEventKey,
            sourceRevision: normalized.sourceRevision,
            state: normalized.state,
            startDate: normalized.startDate,
            endDate: normalized.endDate,
            observedAt: normalized.observedAt,
            evidenceHash: normalized.evidenceHash,
            idempotencyKey: sha256([
              'calendar-constraint-v1',
              options.connectionId,
              normalized.providerEventKey,
              normalized.sourceRevision
            ]),
            correlationId: runId
          });
          const constraintResult = normalizeAvailabilityConstraintResult(
            await options.constraintConsumer.applyConstraint(observation)
          );
          if (constraintResult.ok) {
            for (const [key, expected] of Object.entries(observation)) {
              if (
                constraintResult.proof[key as keyof typeof observation] !==
                expected
              ) {
                throw new CalendarChannelAdapterError(
                  'invalid-response',
                  false
                );
              }
            }
          } else if (constraintResult.error.correlationId !== runId) {
            throw new CalendarChannelAdapterError('invalid-response', false);
          }
          const delivery = constraintResult.ok
            ? {
                eventId: normalized.id,
                expectedVersion: normalized.version,
                deliveryState:
                  constraintResult.outcome === 'ignored-stale'
                    ? ('ignored-stale' as const)
                    : ('applied' as const),
                constraintReference: constraintResult.proof.constraintReference,
                constraintConsumerVersion:
                  constraintResult.proof.consumerVersion
              }
            : {
                eventId: normalized.id,
                expectedVersion: normalized.version,
                deliveryState: 'error' as const,
                errorCode: `consumer-${constraintResult.error.code}`
              };
          const recorded = await options.repository.recordConstraintDelivery(
            delivery,
            command(options, runId, 'deliver', [
              normalized.providerEventKey,
              normalized.sourceRevision,
              constraintResult.ok
                ? constraintResult.outcome
                : constraintResult.error.code
            ])
          );
          if (recorded.kind !== 'ok') repositoryFailure(recorded.kind);
          if (!constraintResult.ok) {
            throw new CalendarChannelAdapterError(
              constraintResult.error.code === 'unavailable'
                ? 'unavailable'
                : 'invalid-response',
              constraintResult.error.retryable
            );
          }
          deliveredConstraints += 1;
        }
        await context.checkpoint();
        const protectedCursor = result.cursor
          ? await protect(options, 'sync-cursor', result.cursor)
          : undefined;
        const nextReconcileAt = new Date(
          trustedNow(options).getTime() + options.nextReconcileSeconds * 1_000
        );
        const completed = await options.repository.completeSync(
          {
            connectionId: options.connectionId,
            mode: result.mode,
            ...(protectedCursor ? { cursor: protectedCursor } : {}),
            nextReconcileAt,
            expectedVersion: runningVersion
          },
          command(options, runId, 'complete', [
            result.mode,
            observedEvents.length
          ])
        );
        if (completed.kind !== 'ok') repositoryFailure(completed.kind);
        return Object.freeze({
          mode: result.mode,
          observedEvents: observedEvents.length,
          deliveredConstraints,
          nextReconcileAt: nextReconcileAt.toISOString()
        });
      } catch (error) {
        const safeError =
          error instanceof CalendarChannelAdapterError
            ? error
            : new CalendarChannelAdapterError('unavailable', true);
        const failed = await options.repository.failSync(
          {
            connectionId: options.connectionId,
            errorCode: failureCode(safeError),
            nextReconcileAt: new Date(trustedNow(options).getTime() + 300_000),
            expectedVersion: runningVersion
          },
          command(options, runId, 'fail', [failureCode(safeError)])
        );
        if (failed.kind !== 'ok') repositoryFailure(failed.kind);
        throw safeError;
      }
    }
  });
}
