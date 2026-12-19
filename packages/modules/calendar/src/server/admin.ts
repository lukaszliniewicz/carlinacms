import { randomUUID } from 'node:crypto';

import { fail, redirect } from '@sveltejs/kit';
import { operationContextFromEditor } from '@carlinacms/sveltekit/server/operation-context';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';

import type {
  CalendarConnectionSummary,
  CalendarEventSummary,
  CalendarPublicationSummary
} from '../types';
import type { CalendarConnectionDetail, CalendarResult } from './contracts';

type AdminEvent = {
  readonly locals: App.Locals;
  readonly getClientAddress: () => string;
  readonly request: Request;
  readonly url: URL;
};

export interface CalendarAdminProviderAction {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly href: string;
  readonly primary?: boolean;
}

function adminContext(
  event: Pick<AdminEvent, 'locals' | 'getClientAddress'>,
  idempotencyKey?: string
) {
  return {
    ...operationContextFromEditor(
      requireAdmin(event.locals),
      event.getClientAddress(),
      'admin'
    ),
    ...(idempotencyKey ? { idempotencyKey } : {})
  };
}

function value(form: FormData, name: string, maximum = 255): string {
  const item = form.get(name);
  if (typeof item !== 'string') return '';
  return [...item].slice(0, maximum + 1).join('');
}

function status<T>(result: CalendarResult<T>): number {
  if (result.ok) return 200;
  if (result.error.code === 'not-found') return 404;
  if (
    result.error.code === 'conflict' ||
    result.error.code === 'calendar.changed_elsewhere' ||
    result.error.code === 'calendar.connection.configuration_mismatch'
  )
    return 409;
  if (result.error.code === 'unavailable') return 503;
  return 400;
}

function safeMessage<T>(result: CalendarResult<T>, action: string): string {
  if (result.ok) return '';
  if (
    result.error.code === 'conflict' ||
    result.error.code === 'calendar.changed_elsewhere'
  ) {
    return `The connection changed before ${action}. Reload and review its current state.`;
  }
  if (result.error.code === 'calendar.connection.configuration_mismatch') {
    return result.error.field === 'timezone'
      ? 'The timezone must match the deployment-configured channel for this connection.'
      : 'The direction must match the deployment-configured channel for this connection.';
  }
  if (result.error.code === 'unavailable') {
    return 'Calendar storage is temporarily unavailable.';
  }
  return `Check the connection fields before ${action}.`;
}

function normalizedActions(
  actions: readonly CalendarAdminProviderAction[]
): readonly CalendarAdminProviderAction[] {
  if (!Array.isArray(actions) || actions.length > 8) {
    throw new TypeError('Calendar provider actions are invalid.');
  }
  const ids = new Set<string>();
  return Object.freeze(
    actions.map((action) => {
      if (
        !action ||
        typeof action !== 'object' ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u.test(action.id) ||
        ids.has(action.id) ||
        typeof action.label !== 'string' ||
        action.label.length < 1 ||
        action.label.length > 80 ||
        typeof action.description !== 'string' ||
        action.description.length < 1 ||
        action.description.length > 240 ||
        typeof action.href !== 'string' ||
        !action.href.startsWith('/') ||
        action.href.startsWith('//')
      ) {
        throw new TypeError('Calendar provider actions are invalid.');
      }
      ids.add(action.id);
      return Object.freeze({
        id: action.id,
        label: action.label,
        description: action.description,
        href: action.href,
        ...(action.primary ? { primary: true } : {})
      });
    })
  );
}

function connectionPresentation(connection: CalendarConnectionSummary) {
  return Object.freeze({
    id: connection.id,
    code: connection.code,
    label: connection.label,
    providerKey: connection.providerKey,
    direction: connection.direction,
    timezone: connection.timezone,
    state: connection.state,
    stalenessThresholdSeconds: connection.stalenessThresholdSeconds,
    version: connection.version,
    updatedAt: connection.updatedAt
  });
}

function detailPresentation(connection: CalendarConnectionDetail) {
  return Object.freeze({
    ...connectionPresentation(connection),
    sync: Object.freeze({
      status: connection.sync.status,
      consecutiveFailures: connection.sync.consecutiveFailures,
      lastAttemptAt: connection.sync.lastAttemptAt,
      lastSuccessAt: connection.sync.lastSuccessAt,
      nextReconcileAt: connection.sync.nextReconcileAt,
      updatedAt: connection.sync.updatedAt
    })
  });
}

function eventPresentation(event: CalendarEventSummary) {
  return Object.freeze({
    id: event.id,
    state: event.state,
    startDate: event.startDate,
    endDate: event.endDate,
    constraintDeliveryState: event.constraintDeliveryState,
    updatedAt: event.updatedAt
  });
}

function publicationPresentation(publication: CalendarPublicationSummary) {
  return Object.freeze({
    id: publication.id,
    state: publication.state,
    lastPublishedAt: publication.lastPublishedAt,
    updatedAt: publication.updatedAt
  });
}

export async function loadAdminCalendar(
  event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'url'>,
  registry: ServerOperationRegistry,
  options: {
    readonly providerActions?: readonly CalendarAdminProviderAction[];
    readonly manualRefresh?: boolean;
    readonly requestId?: () => string;
  } = {}
) {
  const context = adminContext(event);
  const list = await registry.invoke<
    CalendarResult<readonly CalendarConnectionSummary[]>
  >('calendar.connection.list', { limit: 200 }, context);
  const connections = list.ok ? list.value : [];
  const requestedId = event.url.searchParams.get('connectionId') ?? undefined;
  const selectedId = requestedId ?? connections[0]?.id;
  const selected = selectedId
    ? await registry.invoke<CalendarResult<CalendarConnectionDetail>>(
        'calendar.connection.read',
        { connectionId: selectedId },
        context
      )
    : undefined;
  const events = selected?.ok
    ? await registry.invoke<CalendarResult<readonly CalendarEventSummary[]>>(
        'calendar.event.list',
        { connectionId: selected.value.id, limit: 100 },
        context
      )
    : undefined;
  const publications = selected?.ok
    ? await registry.invoke<
        CalendarResult<readonly CalendarPublicationSummary[]>
      >(
        'calendar.publication.list',
        { connectionId: selected.value.id, limit: 100 },
        context
      )
    : undefined;
  const requestId = options.requestId ?? randomUUID;
  return Object.freeze({
    providerActions: normalizedActions(options.providerActions ?? []),
    manualRefresh: options.manualRefresh === true,
    connections: Object.freeze(connections.map(connectionPresentation)),
    selected: selected?.ok ? detailPresentation(selected.value) : undefined,
    events: Object.freeze(
      (events?.ok ? events.value : []).map(eventPresentation)
    ),
    publications: Object.freeze(
      (publications?.ok ? publications.value : []).map(publicationPresentation)
    ),
    error: !list.ok
      ? safeMessage(list, 'loading')
      : selected && !selected.ok
        ? safeMessage(selected, 'loading')
        : events && !events.ok
          ? safeMessage(events, 'loading events')
          : publications && !publications.ok
            ? safeMessage(publications, 'loading publications')
            : undefined,
    updateRequestId: requestId(),
    stateRequestId: requestId(),
    refreshRequestId: requestId()
  });
}

function recovery(form: FormData) {
  return Object.freeze({
    connectionId: value(form, 'connectionId', 36),
    label: value(form, 'label'),
    direction: value(form, 'direction', 24),
    timezone: value(form, 'timezone', 64),
    stalenessMinutes: value(form, 'stalenessMinutes', 8),
    lockVersion: value(form, 'lockVersion', 12),
    requestId: value(form, 'requestId', 128)
  });
}

function destination(connectionId: string): string {
  return `/admin/calendar?connectionId=${encodeURIComponent(connectionId)}`;
}

export function createCalendarAdminActions(registry: ServerOperationRegistry) {
  const setState =
    (nextState: 'active' | 'paused' | 'revoked') =>
    async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const connectionId = value(form, 'connectionId', 36);
      if (
        nextState === 'revoked' &&
        value(form, 'confirmation', 16) !== 'revoke'
      ) {
        return fail(400, {
          success: false,
          message: 'Confirm permanent revocation before continuing.',
          values: recovery(form)
        });
      }
      const requestId = value(form, 'requestId', 128);
      const result = await registry.invoke<
        CalendarResult<CalendarConnectionDetail>
      >(
        'calendar.connection.set-state',
        {
          connectionId,
          state: nextState,
          lockVersion: Number(value(form, 'lockVersion', 12))
        },
        adminContext(event, requestId)
      );
      if (!result.ok) {
        return fail(status(result), {
          success: false,
          message: safeMessage(result, `${nextState} transition`),
          values: recovery(form)
        });
      }
      redirect(303, destination(connectionId));
    };

  return {
    update: async (
      event: Pick<AdminEvent, 'locals' | 'getClientAddress' | 'request'>
    ) => {
      const form = await event.request.formData();
      const values = recovery(form);
      const minutes = Number(values.stalenessMinutes);
      const context = adminContext(event, values.requestId);
      const current = await registry.invoke<
        CalendarResult<CalendarConnectionDetail>
      >(
        'calendar.connection.read',
        { connectionId: values.connectionId },
        context
      );
      if (!current.ok) {
        return fail(status(current), {
          success: false,
          message: safeMessage(current, 'saving'),
          values
        });
      }
      const result = await registry.invoke<
        CalendarResult<CalendarConnectionDetail>
      >(
        'calendar.connection.update',
        {
          connectionId: values.connectionId,
          label: values.label,
          // Credential handles are server-owned. Do not round-trip them
          // through an administrator's browser merely to preserve a value.
          credentialReference: current.value.credentialReference,
          direction: values.direction,
          timezone: values.timezone,
          stalenessThresholdSeconds: Number.isSafeInteger(minutes)
            ? minutes * 60
            : Number.NaN,
          lockVersion: Number(values.lockVersion)
        },
        context
      );
      if (!result.ok) {
        return fail(status(result), {
          success: false,
          message: safeMessage(result, 'saving'),
          values
        });
      }
      redirect(303, destination(values.connectionId));
    },
    pause: setState('paused'),
    resume: setState('active'),
    revoke: setState('revoked')
  };
}
