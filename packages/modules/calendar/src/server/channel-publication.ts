import { createHash, randomUUID } from 'node:crypto';

import {
  normalizeAvailabilityPublicationResult,
  type AvailabilityPublicationSourceContract
} from '@carlinacms/core/private-domain-capabilities';

import type {
  CalendarCommandContext,
  CalendarIdFactory,
  CalendarRepository
} from './contracts';
import type { CalendarChannelExecutionContext } from './channel-sync';
import {
  calendarProtectedValueFingerprint,
  isValidCalendarProtectedValue,
  type CalendarProtectedValue,
  type CalendarProtectedValueCodec
} from './protected-values';

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[0-9a-f]{64}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

export interface CalendarChannelPublicationResult {
  readonly providerEventReference: string;
  readonly providerEtag?: string;
  readonly evidenceHash: string;
}

export interface CalendarChannelPublicationAdapter {
  publish(
    input: Readonly<{
      publicationKey: string;
      publicationKeyHash: string;
      sourceRevision: number;
      startDate: string;
      endDate: string;
    }>,
    context: CalendarChannelExecutionContext
  ): Promise<CalendarChannelPublicationResult>;
  cancel(
    input: Readonly<{
      publicationKeyHash: string;
      sourceRevision: number;
      providerEventReference: string;
      providerEtag?: string;
    }>,
    context: CalendarChannelExecutionContext
  ): Promise<CalendarChannelPublicationResult>;
}

export interface CalendarChannelPublicationCoordinatorOptions {
  readonly connectionId: string;
  readonly repository: CalendarRepository;
  readonly protectedValues: CalendarProtectedValueCodec;
  readonly publicationSource: AvailabilityPublicationSourceContract;
  readonly adapter: CalendarChannelPublicationAdapter;
  readonly systemActorId: string;
  readonly clock?: { readonly now: () => Date };
  readonly idFactory?: CalendarIdFactory;
}

export interface CalendarChannelPublicationRunRequest {
  /** Unique durable claim/attempt identity. */
  readonly runId: string;
  readonly rangeStartDate: string;
  readonly rangeEndDate: string;
  readonly context: CalendarChannelExecutionContext;
}

export interface CalendarChannelPublicationRunResult {
  readonly snapshotHash: string;
  readonly published: number;
  readonly cancelled: number;
  readonly suppressed: number;
}

interface Options extends CalendarChannelPublicationCoordinatorOptions {
  readonly now: () => Date;
  readonly idFactory: CalendarIdFactory;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

function publicKeyHash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizeOptions(
  value: CalendarChannelPublicationCoordinatorOptions
): Options {
  if (
    !value ||
    typeof value !== 'object' ||
    !TOKEN.test(value.connectionId) ||
    value.connectionId.length > 36 ||
    !TOKEN.test(value.systemActorId) ||
    value.systemActorId.length > 128 ||
    typeof value.repository?.readConnection !== 'function' ||
    typeof value.repository.listActivePublicationsForSync !== 'function' ||
    typeof value.repository.upsertPublication !== 'function' ||
    typeof value.protectedValues?.protect !== 'function' ||
    typeof value.protectedValues.unprotect !== 'function' ||
    typeof value.publicationSource?.readAvailability !== 'function' ||
    typeof value.adapter?.publish !== 'function' ||
    typeof value.adapter.cancel !== 'function'
  ) {
    throw new TypeError(
      'Calendar channel publication coordinator configuration is invalid.'
    );
  }
  return Object.freeze({
    ...value,
    now: value.clock ? () => value.clock!.now() : () => new Date(),
    idFactory: value.idFactory ?? { next: randomUUID }
  });
}

function trustedNow(options: Options): Date {
  const value = options.now();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError(
      'Calendar channel publication clock returned an invalid date.'
    );
  }
  return new Date(value.getTime());
}

function command(
  options: Options,
  runId: string,
  action: string,
  fields: readonly unknown[]
): CalendarCommandContext {
  return Object.freeze({
    requestId: sha256([
      'calendar-channel-publication-v1',
      runId,
      action,
      ...fields
    ]),
    requestHash: sha256([action, ...fields]),
    correlationId: runId,
    actor: Object.freeze({
      surface: 'system' as const,
      systemActorId: options.systemActorId
    }),
    now: trustedNow(options),
    idFactory: options.idFactory
  });
}

async function protect(
  options: Options,
  purpose: 'provider-event-reference' | 'provider-etag',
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

function validRange(startDate: string, endDate: string): boolean {
  if (
    !DATE.test(startDate) ||
    !DATE.test(endDate) ||
    startDate.slice(0, 4) < '1000' ||
    endDate <= startDate
  )
    return false;
  try {
    return (
      new Date(`${startDate}T00:00:00.000Z`).toISOString().slice(0, 10) ===
        startDate &&
      new Date(`${endDate}T00:00:00.000Z`).toISOString().slice(0, 10) ===
        endDate
    );
  } catch {
    return false;
  }
}

function assertAdapterResult(value: CalendarChannelPublicationResult): void {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.providerEventReference !== 'string' ||
    value.providerEventReference.length === 0 ||
    value.providerEventReference.length > 4_096 ||
    (value.providerEtag !== undefined &&
      (typeof value.providerEtag !== 'string' ||
        value.providerEtag.length === 0 ||
        value.providerEtag.length > 4_096)) ||
    !HASH.test(value.evidenceHash)
  ) {
    throw new TypeError(
      'Calendar channel publication adapter returned invalid evidence.'
    );
  }
}

function repositoryFailure(kind: string): never {
  throw new Error(
    kind === 'unavailable'
      ? 'Calendar publication repository is unavailable.'
      : 'Calendar publication repository rejected the operation.'
  );
}

export function createCalendarChannelPublicationCoordinator(
  optionsValue: CalendarChannelPublicationCoordinatorOptions
) {
  const options = normalizeOptions(optionsValue);
  return Object.freeze({
    async publish(
      request: CalendarChannelPublicationRunRequest
    ): Promise<CalendarChannelPublicationRunResult> {
      if (
        !request ||
        typeof request !== 'object' ||
        !TOKEN.test(request.runId) ||
        request.runId.length > 128 ||
        !validRange(request.rangeStartDate, request.rangeEndDate) ||
        !request.context ||
        typeof request.context.checkpoint !== 'function'
      ) {
        throw new TypeError(
          'Calendar channel publication run request is invalid.'
        );
      }
      await request.context.checkpoint();
      const connection = await options.repository.readConnection(
        options.connectionId
      );
      if (
        !connection ||
        connection.state !== 'active' ||
        connection.direction === 'import'
      ) {
        repositoryFailure('conflict');
      }
      const source = normalizeAvailabilityPublicationResult(
        await options.publicationSource.readAvailability(
          Object.freeze({
            resourceReference: connection.resourceReference,
            rangeStartDate: request.rangeStartDate,
            rangeEndDate: request.rangeEndDate,
            correlationId: request.runId
          })
        )
      );
      if (!source.ok) {
        if (source.error.correlationId !== request.runId) {
          throw new TypeError(
            'Availability publication source returned mismatched evidence.'
          );
        }
        throw new Error('Availability publication source failed.');
      }
      const snapshot = source.value;
      if (
        snapshot.resourceReference !== connection.resourceReference ||
        snapshot.rangeStartDate !== request.rangeStartDate ||
        snapshot.rangeEndDate !== request.rangeEndDate ||
        snapshot.correlationId !== request.runId
      ) {
        throw new TypeError(
          'Availability publication source returned mismatched evidence.'
        );
      }
      if (
        snapshot.entries.some(
          (entry) =>
            !validRange(entry.startDate, entry.endDate) ||
            entry.startDate >= request.rangeEndDate ||
            entry.endDate <= request.rangeStartDate
        )
      ) {
        throw new TypeError(
          'Availability publication source returned an invalid SQL date range or out-of-window interval.'
        );
      }
      const existingRows =
        await options.repository.listActivePublicationsForSync(
          options.connectionId,
          request.rangeStartDate,
          request.rangeEndDate,
          5_001
        );
      if (!existingRows) repositoryFailure('not-found');
      if (existingRows.length > 5_000) {
        throw new TypeError('Calendar active publication bound was exceeded.');
      }
      const existing = new Map(
        existingRows.map((row) => [row.publicationKeyHash, row])
      );
      const desiredHashes = new Set<string>();
      let published = 0;
      let suppressed = 0;

      for (const entry of snapshot.entries) {
        await request.context.checkpoint();
        const hash = publicKeyHash(entry.publicationKey);
        if (desiredHashes.has(hash)) {
          throw new TypeError(
            'Availability publication hash collision was detected.'
          );
        }
        if (
          entry.origin === 'external' &&
          entry.provenanceSource === connection.code
        ) {
          suppressed += 1;
          continue;
        }
        desiredHashes.add(hash);
        const current = existing.get(hash);
        if (current && entry.revision < current.sourceRevision) {
          throw new TypeError(
            'Availability publication source revision moved backwards.'
          );
        }
        const result = await options.adapter.publish(
          Object.freeze({
            publicationKey: entry.publicationKey,
            publicationKeyHash: hash,
            sourceRevision: entry.revision,
            startDate: entry.startDate,
            endDate: entry.endDate
          }),
          request.context
        );
        assertAdapterResult(result);
        const providerEventReference = await protect(
          options,
          'provider-event-reference',
          result.providerEventReference
        );
        const providerEtag = result.providerEtag
          ? await protect(options, 'provider-etag', result.providerEtag)
          : undefined;
        const recorded = await options.repository.upsertPublication(
          {
            connectionId: options.connectionId,
            publicationKeyHash: hash,
            sourceRevision: entry.revision,
            state: 'active',
            evidenceHash: result.evidenceHash,
            startDate: entry.startDate,
            endDate: entry.endDate,
            providerEventReference,
            ...(providerEtag ? { providerEtag } : {})
          },
          command(options, request.runId, 'publish', [
            hash,
            entry.revision,
            result.evidenceHash,
            entry.startDate,
            entry.endDate
          ])
        );
        if (recorded.kind !== 'ok') repositoryFailure(recorded.kind);
        published += 1;
      }

      let cancelled = 0;
      for (const row of existing.values()) {
        if (row.state !== 'active' || desiredHashes.has(row.publicationKeyHash))
          continue;
        if (
          !row.startDate ||
          !row.endDate ||
          !validRange(row.startDate, row.endDate) ||
          row.startDate >= request.rangeEndDate ||
          row.endDate <= request.rangeStartDate
        )
          continue;
        await request.context.checkpoint();
        if (!row.providerEventReference) {
          throw new TypeError(
            'Active Calendar publication has no provider reference.'
          );
        }
        const providerEventReference = await options.protectedValues.unprotect(
          'provider-event-reference',
          row.providerEventReference
        );
        const providerEtag = row.providerEtag
          ? await options.protectedValues.unprotect(
              'provider-etag',
              row.providerEtag
            )
          : undefined;
        const sourceRevision = row.sourceRevision + 1;
        if (
          !Number.isSafeInteger(sourceRevision) ||
          sourceRevision > 2_147_483_647
        ) {
          throw new TypeError('Calendar publication revision is exhausted.');
        }
        const result = await options.adapter.cancel(
          Object.freeze({
            publicationKeyHash: row.publicationKeyHash,
            sourceRevision,
            providerEventReference,
            ...(providerEtag ? { providerEtag } : {})
          }),
          request.context
        );
        assertAdapterResult(result);
        const nextProviderReference = await protect(
          options,
          'provider-event-reference',
          result.providerEventReference
        );
        const nextProviderEtag = result.providerEtag
          ? await protect(options, 'provider-etag', result.providerEtag)
          : undefined;
        const recorded = await options.repository.upsertPublication(
          {
            connectionId: options.connectionId,
            publicationKeyHash: row.publicationKeyHash,
            sourceRevision,
            state: 'cancelled',
            evidenceHash: result.evidenceHash,
            startDate: row.startDate,
            endDate: row.endDate,
            providerEventReference: nextProviderReference,
            ...(nextProviderEtag ? { providerEtag: nextProviderEtag } : {})
          },
          command(options, request.runId, 'cancel', [
            row.publicationKeyHash,
            sourceRevision,
            result.evidenceHash,
            row.startDate,
            row.endDate
          ])
        );
        if (recorded.kind !== 'ok') repositoryFailure(recorded.kind);
        cancelled += 1;
      }

      return Object.freeze({
        snapshotHash: snapshot.snapshotHash,
        published,
        cancelled,
        suppressed
      });
    }
  });
}
