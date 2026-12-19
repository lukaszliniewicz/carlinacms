import { randomUUID } from 'node:crypto';

import type { CalendarConfiguredChannel } from './configuration';
import type {
  CalendarAdminActor,
  CalendarAdminService,
  CalendarCommandContext,
  CalendarConnectionCreateInput,
  CalendarConnectionSetStateInput,
  CalendarConnectionUpdateInput,
  CalendarIdFactory,
  CalendarNormalizedConnectionCreateInput,
  CalendarNormalizedConnectionSetStateInput,
  CalendarNormalizedConnectionUpdateInput,
  CalendarRepository,
  CalendarRepositoryResult,
  CalendarResult
} from './contracts';
import { calendarDomainBounds } from './contracts';
import {
  calendarConnectionCreateHashFields,
  calendarOperationHash
} from './request-hash';

// eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL = /[\u0000-\u001f\u007f]/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const HASH = /^[a-f0-9]{64}$/u;
const defaultClock = { now: () => new Date() };
const defaultIds: CalendarIdFactory = { next: randomUUID };
const directions = new Set(['import', 'export', 'bidirectional'] as const);
const states = new Set(['active', 'paused', 'revoked'] as const);
const ianaTimezones = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['UTC', 'Europe/Warsaw']
);

export interface CalendarServiceOptions {
  readonly repository: CalendarRepository;
  readonly clock?: { now(): Date };
  readonly idFactory?: CalendarIdFactory;
  /** Deployment-configured channels whose policy updates must stay aligned with. */
  readonly configuredChannels?: readonly CalendarConfiguredChannel[];
}

class CalendarInputError extends Error {
  constructor(readonly field?: string) {
    super('Calendar input is invalid.');
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CalendarInputError();
  }
  return value as Record<string, unknown>;
}

function onlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new CalendarInputError();
  }
}

function bounded(value: unknown, maximum: number, field: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximum ||
    value.trim() !== value ||
    CONTROL.test(value)
  ) {
    throw new CalendarInputError(field);
  }
  return value;
}

function token(value: unknown, maximum: number, field: string): string {
  const result = bounded(value, maximum, field);
  if (!TOKEN.test(result)) throw new CalendarInputError(field);
  return result;
}

function hash(value: unknown, field: string): string {
  if (typeof value !== 'string' || !HASH.test(value)) {
    throw new CalendarInputError(field);
  }
  return value;
}

function positive(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new CalendarInputError(field);
  }
  return value;
}

function listLimit(value: unknown): number {
  if (value === undefined) return 50;
  const result = positive(value, 'limit');
  if (result > calendarDomainBounds.listLimit)
    throw new CalendarInputError('limit');
  return result;
}

function stalenessSeconds(value: unknown): number {
  const result = positive(value, 'stalenessThresholdSeconds');
  if (
    result < calendarDomainBounds.minimumStalenessSeconds ||
    result > calendarDomainBounds.maximumStalenessSeconds
  ) {
    throw new CalendarInputError('stalenessThresholdSeconds');
  }
  return result;
}

function timezone(value: unknown): string {
  const result = bounded(
    value,
    calendarDomainBounds.timezoneCharacters,
    'timezone'
  );
  if (!ianaTimezones.has(result)) throw new CalendarInputError('timezone');
  try {
    if (
      Intl.DateTimeFormat('en', { timeZone: result }).resolvedOptions()
        .timeZone !== result
    ) {
      throw new CalendarInputError('timezone');
    }
  } catch {
    throw new CalendarInputError('timezone');
  }
  return result;
}

function actor(value: CalendarAdminActor): CalendarAdminActor {
  const input = record(value);
  const allowedKeys = [
    'actorId',
    'surface',
    'credentialId',
    'operatorAttested'
  ];
  if (Object.keys(input).some((key) => !allowedKeys.includes(key)))
    throw new Error('forbidden');
  if (input.surface !== 'admin' && input.surface !== 'mcp')
    throw new Error('forbidden');
  if (
    input.surface === 'admin' &&
    (input.credentialId !== undefined || input.operatorAttested !== undefined)
  )
    throw new Error('forbidden');
  const credentialId =
    input.credentialId === undefined
      ? undefined
      : token(input.credentialId, 36, 'credentialId');
  if (input.operatorAttested !== undefined && input.operatorAttested !== true)
    throw new Error('forbidden');
  return Object.freeze({
    surface: input.surface,
    actorId: token(
      input.actorId,
      calendarDomainBounds.actorIdCharacters,
      'actorId'
    ),
    ...(credentialId ? { credentialId } : {}),
    ...(input.operatorAttested === true
      ? { operatorAttested: true as const }
      : {})
  });
}

function now(value: Date): Date {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Calendar clock returned an invalid date.');
  }
  return new Date(value.getTime());
}

function idFactory(value: CalendarIdFactory): CalendarIdFactory {
  if (!value || typeof value.next !== 'function') {
    throw new Error('Calendar ID factory is invalid.');
  }
  return value;
}

function normalizedCreate(
  value: CalendarConnectionCreateInput
): CalendarNormalizedConnectionCreateInput {
  const input = record(value);
  onlyKeys(input, [
    'code',
    'credentialReference',
    'direction',
    'label',
    'providerCalendarKey',
    'providerKey',
    'resourceReference',
    'stalenessThresholdSeconds',
    'timezone'
  ]);
  if (!directions.has(input.direction as never))
    throw new CalendarInputError('direction');
  return Object.freeze({
    code: token(input.code, calendarDomainBounds.codeCharacters, 'code'),
    label: bounded(input.label, calendarDomainBounds.labelCharacters, 'label'),
    providerKey: token(
      input.providerKey,
      calendarDomainBounds.providerKeyCharacters,
      'providerKey'
    ),
    providerCalendarKey: hash(input.providerCalendarKey, 'providerCalendarKey'),
    credentialReference: token(
      input.credentialReference,
      calendarDomainBounds.credentialReferenceCharacters,
      'credentialReference'
    ),
    resourceReference: token(
      input.resourceReference,
      calendarDomainBounds.resourceReferenceCharacters,
      'resourceReference'
    ),
    direction:
      input.direction as CalendarNormalizedConnectionCreateInput['direction'],
    timezone: timezone(input.timezone),
    stalenessThresholdSeconds: stalenessSeconds(input.stalenessThresholdSeconds)
  });
}

function normalizedUpdate(
  value: CalendarConnectionUpdateInput
): CalendarNormalizedConnectionUpdateInput {
  const input = record(value);
  onlyKeys(input, [
    'connectionId',
    'credentialReference',
    'direction',
    'label',
    'lockVersion',
    'stalenessThresholdSeconds',
    'timezone'
  ]);
  if (!directions.has(input.direction as never))
    throw new CalendarInputError('direction');
  return Object.freeze({
    connectionId: token(
      input.connectionId,
      calendarDomainBounds.idCharacters,
      'connectionId'
    ),
    label: bounded(input.label, calendarDomainBounds.labelCharacters, 'label'),
    credentialReference: token(
      input.credentialReference,
      calendarDomainBounds.credentialReferenceCharacters,
      'credentialReference'
    ),
    direction:
      input.direction as CalendarNormalizedConnectionUpdateInput['direction'],
    timezone: timezone(input.timezone),
    stalenessThresholdSeconds: stalenessSeconds(
      input.stalenessThresholdSeconds
    ),
    lockVersion: positive(input.lockVersion, 'lockVersion')
  });
}

function normalizedState(
  value: CalendarConnectionSetStateInput
): CalendarNormalizedConnectionSetStateInput {
  const input = record(value);
  onlyKeys(input, ['connectionId', 'lockVersion', 'state']);
  if (!states.has(input.state as never)) throw new CalendarInputError('state');
  return Object.freeze({
    connectionId: token(
      input.connectionId,
      calendarDomainBounds.idCharacters,
      'connectionId'
    ),
    state: input.state as CalendarNormalizedConnectionSetStateInput['state'],
    lockVersion: positive(input.lockVersion, 'lockVersion')
  });
}

function command(
  action: string,
  requestIdValue: unknown,
  fields: readonly unknown[],
  admin: CalendarAdminActor,
  clock: { now(): Date },
  ids: CalendarIdFactory
): CalendarCommandContext {
  const requestId = token(
    requestIdValue,
    calendarDomainBounds.requestIdCharacters,
    'requestId'
  );
  return Object.freeze({
    requestId,
    requestHash: calendarOperationHash(action, fields),
    correlationId: requestId,
    actor: admin,
    now: now(clock.now()),
    idFactory: ids
  });
}

function result<T>(value: CalendarRepositoryResult<T>): CalendarResult<T> {
  if (value.kind === 'ok') {
    return Object.freeze({
      ok: true as const,
      value: value.value,
      ...(value.replayed ? { replayed: true } : {})
    });
  }
  if (value.kind === 'changed') {
    return Object.freeze({
      ok: false as const,
      error: Object.freeze({
        code: 'calendar.changed_elsewhere' as const,
        status: 409
      })
    });
  }
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({ code: value.kind })
  });
}

function invalid(error: unknown): CalendarResult<never> {
  return Object.freeze({
    ok: false as const,
    error: Object.freeze({
      code: 'invalid-input' as const,
      ...(error instanceof CalendarInputError && error.field
        ? { field: error.field }
        : {})
    })
  });
}

export function createCalendarAdminService(
  options: CalendarServiceOptions
): CalendarAdminService {
  if (!options || !options.repository) {
    throw new Error('Calendar repository is required.');
  }
  const repository = options.repository;
  const clock = options.clock ?? defaultClock;
  const ids = idFactory(options.idFactory ?? defaultIds);
  const configuredChannels = options.configuredChannels ?? [];

  return {
    async listConnections(input, actorValue) {
      try {
        actor(actorValue);
        const candidate = record(input);
        const keys = Object.keys(candidate);
        if (keys.some((key) => key !== 'limit')) throw new CalendarInputError();
        return {
          ok: true,
          value: await repository.listConnections(listLimit(candidate.limit))
        };
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async readConnection(input, actorValue) {
      try {
        actor(actorValue);
        const candidate = record(input);
        onlyKeys(candidate, ['connectionId']);
        const value = await repository.readConnection(
          token(
            candidate.connectionId,
            calendarDomainBounds.idCharacters,
            'connectionId'
          )
        );
        if (!value) return { ok: false, error: { code: 'not-found' } };
        if (value.state !== 'active' || value.sync.status !== 'healthy') {
          return { ok: true, value };
        }
        const lastSuccessAt = value.sync.lastSuccessAt;
        const lastSuccessMillis =
          typeof lastSuccessAt === 'string' ? Date.parse(lastSuccessAt) : NaN;
        if (
          Number.isFinite(lastSuccessMillis) &&
          now(clock.now()).getTime() - lastSuccessMillis <
            value.stalenessThresholdSeconds * 1_000
        ) {
          return { ok: true, value };
        }
        const sync = Object.freeze({ ...value.sync, status: 'stale' as const });
        return { ok: true, value: Object.freeze({ ...value, sync }) };
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async createConnection(input, requestId, actorValue) {
      try {
        const admin = actor(actorValue);
        const normalized = normalizedCreate(input);
        return result(
          await repository.createConnection(
            normalized,
            command(
              'calendar.connection.create',
              requestId,
              calendarConnectionCreateHashFields(normalized),
              admin,
              clock,
              ids
            )
          )
        );
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async findCompletedConnectionCreate(input, requestId, actorValue) {
      try {
        const admin = actor(actorValue);
        const candidate = record(input);
        onlyKeys(candidate, ['code']);
        const code = token(
          candidate.code,
          calendarDomainBounds.codeCharacters,
          'code'
        );
        const request = token(
          requestId,
          calendarDomainBounds.requestIdCharacters,
          'requestId'
        );
        const prior = await repository.findCompletedConnectionCreate(
          request,
          admin,
          code
        );
        return prior ? result(prior) : null;
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async recordConnectionRefresh(input, requestId, actorValue) {
      try {
        const admin = actor(actorValue);
        const candidate = record(input);
        onlyKeys(candidate, ['connectionId']);
        const connectionId = token(
          candidate.connectionId,
          calendarDomainBounds.idCharacters,
          'connectionId'
        );
        return result(
          await repository.recordConnectionRefresh(
            connectionId,
            command(
              'calendar.connection.refresh',
              requestId,
              [connectionId],
              admin,
              clock,
              ids
            )
          )
        );
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async updateConnection(input, requestId, actorValue) {
      try {
        const admin = actor(actorValue);
        const normalized = normalizedUpdate(input);
        if (configuredChannels.length > 0) {
          const current = await repository.readConnection(
            normalized.connectionId
          );
          if (!current) return { ok: false, error: { code: 'not-found' } };
          const channel = configuredChannels.find(
            (candidate) => candidate.code === current.code
          );
          const field =
            channel && normalized.direction !== channel.direction
              ? 'direction'
              : channel && normalized.timezone !== channel.timezone
                ? 'timezone'
                : undefined;
          if (field) {
            return Object.freeze({
              ok: false as const,
              error: Object.freeze({
                code: 'calendar.connection.configuration_mismatch' as const,
                field,
                status: 409
              })
            });
          }
        }
        return result(
          await repository.updateConnection(
            normalized,
            command(
              'calendar.connection.update',
              requestId,
              [
                normalized.connectionId,
                normalized.label,
                normalized.credentialReference,
                normalized.direction,
                normalized.timezone,
                normalized.stalenessThresholdSeconds,
                normalized.lockVersion
              ],
              admin,
              clock,
              ids
            )
          )
        );
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async setConnectionState(input, requestId, actorValue) {
      try {
        const admin = actor(actorValue);
        const normalized = normalizedState(input);
        return result(
          await repository.setConnectionState(
            normalized,
            command(
              'calendar.connection.set-state',
              requestId,
              [
                normalized.connectionId,
                normalized.state,
                normalized.lockVersion
              ],
              admin,
              clock,
              ids
            )
          )
        );
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async listEvents(input, actorValue) {
      try {
        actor(actorValue);
        const candidate = record(input);
        const keys = Object.keys(candidate);
        if (keys.some((key) => key !== 'connectionId' && key !== 'limit')) {
          throw new CalendarInputError();
        }
        const connectionId = token(
          candidate.connectionId,
          calendarDomainBounds.idCharacters,
          'connectionId'
        );
        const value = await repository.listEvents(
          connectionId,
          listLimit(candidate.limit)
        );
        return value
          ? { ok: true, value }
          : { ok: false, error: { code: 'not-found' } };
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    },
    async listPublications(input, actorValue) {
      try {
        actor(actorValue);
        const candidate = record(input);
        const keys = Object.keys(candidate);
        if (keys.some((key) => key !== 'connectionId' && key !== 'limit')) {
          throw new CalendarInputError();
        }
        const connectionId = token(
          candidate.connectionId,
          calendarDomainBounds.idCharacters,
          'connectionId'
        );
        const value = await repository.listPublications(
          connectionId,
          listLimit(candidate.limit)
        );
        return value
          ? { ok: true, value }
          : { ok: false, error: { code: 'not-found' } };
      } catch (error) {
        if (error instanceof CalendarInputError) return invalid(error);
        throw error;
      }
    }
  };
}
