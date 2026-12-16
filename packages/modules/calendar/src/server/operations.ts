import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';

import type { CalendarConfiguredChannelService } from './configured-channels';
import type { CalendarConfiguredChannelPresentation } from '../types';
import type {
  CalendarAdminService,
  CalendarAdminActor,
  CalendarConnectionDetail,
  CalendarConnectionCreateOperationInput,
  CalendarConnectionListInput,
  CalendarConnectionReadInput,
  CalendarConnectionRefreshInput,
  CalendarConnectionSetStateInput,
  CalendarConnectionUpdateInput,
  CalendarEventListInput,
  CalendarPublicationListInput,
  CalendarRefreshOutcome,
  CalendarResult
} from './contracts';
import type { CalendarChannelScheduler } from './scheduler';

export interface CalendarOperationDependencies {
  readonly service: CalendarAdminService;
  readonly channels: Pick<
    CalendarConfiguredChannelService,
    'listConfigured' | 'prepare'
  >;
  readonly scheduler: Pick<CalendarChannelScheduler, 'schedule'>;
}

const CODE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u;
const CONNECTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,35}$/u;

function calendarAdminActor(context: OperationContext): CalendarAdminActor {
  try {
    if (
      !context ||
      typeof context !== 'object' ||
      !(
        (context.surface === 'admin' && context.principal?.kind === 'staff') ||
        (context.surface === 'mcp' && context.principal?.kind === 'api')
      ) ||
      context.principal.isAdmin !== true ||
      typeof context.principal.userId !== 'string' ||
      context.principal.userId.length === 0 ||
      context.principal.userId.length > 128 ||
      context.principal.userId.trim() !== context.principal.userId
    ) {
      throw new Error();
    }
    return {
      surface: context.surface === 'mcp' ? 'mcp' : 'admin',
      actorId: context.principal.userId,
      ...(context.principal.kind === 'api' &&
      typeof context.principal.credentialId === 'string' &&
      context.principal.credentialId.length > 0
        ? { credentialId: context.principal.credentialId }
        : {}),
      ...('operatorAttested' in context && context.operatorAttested === true
        ? { operatorAttested: true as const }
        : {})
    };
  } catch {
    throw new Error(
      'Calendar administration requires an authenticated administrator.'
    );
  }
}

function operationRequestId(context: OperationContext): string {
  const requestId = context.idempotencyKey;
  if (
    typeof requestId !== 'string' ||
    requestId.length === 0 ||
    requestId.length > 128 ||
    requestId.trim() !== requestId
  ) {
    throw new Error(
      'Calendar commands require a bounded operation request identity.'
    );
  }
  return requestId;
}

function unavailable<T>(): CalendarResult<T> {
  return { ok: false, error: { code: 'unavailable' } };
}

/** Provider routes and workers are composed separately by installations. */
export function createCalendarOperationRegistrations(
  dependencies: CalendarOperationDependencies
): readonly OperationRegistration[] {
  const { service, channels, scheduler } = dependencies;
  return [
    {
      id: 'calendar.connection.list',
      handler: (
        input: CalendarConnectionListInput,
        context: OperationContext
      ) => service.listConnections(input, calendarAdminActor(context))
    },
    {
      id: 'calendar.connection.read',
      handler: (
        input: CalendarConnectionReadInput,
        context: OperationContext
      ) => service.readConnection(input, calendarAdminActor(context))
    },
    {
      id: 'calendar.connection.create',
      handler: async (
        input: CalendarConnectionCreateOperationInput,
        context: OperationContext
      ) => {
        const actor = calendarAdminActor(context);
        const requestId = operationRequestId(context);
        const code = input?.code;
        if (typeof code !== 'string' || !CODE.test(code)) {
          return {
            ok: false,
            error: { code: 'invalid-input', field: 'code' }
          } as const;
        }
        const prior = await service.findCompletedConnectionCreate(
          { code },
          requestId,
          actor
        );
        if (prior) return prior;
        let prepared;
        try {
          // Verification stays inside the operation, so an MCP caller can
          // create a connection from a configured channel end to end.
          prepared = await channels.prepare(code);
        } catch {
          return unavailable<CalendarConnectionDetail>();
        }
        return service.createConnection(prepared, requestId, actor);
      }
    },
    {
      id: 'calendar.connection.update',
      handler: async (
        input: CalendarConnectionUpdateInput,
        context: OperationContext
      ) => {
        const actor = calendarAdminActor(context);
        // Credential handles are server-owned: a caller that omits one keeps
        // the stored handle, which is how MCP updates a connection.
        if (input?.credentialReference === undefined) {
          const current = await service.readConnection(
            { connectionId: input?.connectionId },
            actor
          );
          if (!current.ok) return current;
          input = {
            ...input,
            credentialReference: current.value.credentialReference
          };
        }
        return service.updateConnection(
          input,
          operationRequestId(context),
          actor
        );
      }
    },
    {
      id: 'calendar.connection.set-state',
      handler: (
        input: CalendarConnectionSetStateInput,
        context: OperationContext
      ) =>
        service.setConnectionState(
          input,
          operationRequestId(context),
          calendarAdminActor(context)
        )
    },
    {
      id: 'calendar.connection.refresh',
      handler: async (
        input: CalendarConnectionRefreshInput,
        context: OperationContext
      ): Promise<CalendarResult<CalendarRefreshOutcome>> => {
        const actor = calendarAdminActor(context);
        const requestId = operationRequestId(context);
        const connectionId = input?.connectionId;
        if (
          typeof connectionId !== 'string' ||
          !CONNECTION_ID.test(connectionId)
        ) {
          return {
            ok: false,
            error: { code: 'invalid-input', field: 'connectionId' }
          };
        }
        try {
          const value = await scheduler.schedule({
            force: true,
            connectionId,
            requestId
          });
          const recorded = await service.recordConnectionRefresh(
            { connectionId },
            requestId,
            actor
          );
          if (!recorded.ok) return { ok: false, error: recorded.error };
          return { ok: true, value };
        } catch (error) {
          return {
            ok: false,
            error: {
              code:
                error instanceof Error &&
                error.message === 'Calendar connection was not found.'
                  ? 'not-found'
                  : 'unavailable'
            }
          };
        }
      }
    },
    {
      id: 'calendar.channel.list',
      handler: async (
        _input: Record<string, never>,
        context: OperationContext
      ): Promise<
        CalendarResult<readonly CalendarConfiguredChannelPresentation[]>
      > => {
        calendarAdminActor(context);
        try {
          return { ok: true, value: await channels.listConfigured() };
        } catch {
          return unavailable<
            readonly CalendarConfiguredChannelPresentation[]
          >();
        }
      }
    },
    {
      id: 'calendar.event.list',
      handler: (input: CalendarEventListInput, context: OperationContext) =>
        service.listEvents(input, calendarAdminActor(context))
    },
    {
      id: 'calendar.publication.list',
      handler: (
        input: CalendarPublicationListInput,
        context: OperationContext
      ) => service.listPublications(input, calendarAdminActor(context))
    }
  ] as const satisfies readonly OperationRegistration[];
}
