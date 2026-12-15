import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';

import type {
  CalendarAdminService,
  CalendarConnectionCreateInput,
  CalendarConnectionListInput,
  CalendarConnectionReadInput,
  CalendarConnectionSetStateInput,
  CalendarConnectionUpdateInput,
  CalendarEventListInput,
  CalendarPublicationListInput
} from './contracts';

export interface CalendarOperationDependencies {
  readonly service: CalendarAdminService;
}

function calendarStaffActor(context: OperationContext) {
  try {
    if (
      !context ||
      typeof context !== 'object' ||
      context.surface !== 'admin' ||
      !context.principal ||
      context.principal.kind !== 'staff' ||
      context.principal.isAdmin !== true ||
      typeof context.principal.userId !== 'string' ||
      context.principal.userId.length === 0 ||
      context.principal.userId.length > 128 ||
      context.principal.userId.trim() !== context.principal.userId
    ) {
      throw new Error();
    }
    return {
      surface: 'admin' as const,
      actorId: context.principal.userId
    };
  } catch {
    throw new Error(
      'Calendar administration requires an authenticated administrator on the admin surface.'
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

/** Provider routes and workers are composed separately by installations. */
export function createCalendarOperationRegistrations(
  dependencies: CalendarOperationDependencies
): readonly OperationRegistration[] {
  const { service } = dependencies;
  return [
    {
      id: 'calendar.connection.list',
      handler: (
        input: CalendarConnectionListInput,
        context: OperationContext
      ) => service.listConnections(input, calendarStaffActor(context))
    },
    {
      id: 'calendar.connection.read',
      handler: (
        input: CalendarConnectionReadInput,
        context: OperationContext
      ) => service.readConnection(input, calendarStaffActor(context))
    },
    {
      id: 'calendar.connection.create',
      handler: (
        input: CalendarConnectionCreateInput,
        context: OperationContext
      ) =>
        service.createConnection(
          input,
          operationRequestId(context),
          calendarStaffActor(context)
        )
    },
    {
      id: 'calendar.connection.update',
      handler: (
        input: CalendarConnectionUpdateInput,
        context: OperationContext
      ) =>
        service.updateConnection(
          input,
          operationRequestId(context),
          calendarStaffActor(context)
        )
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
          calendarStaffActor(context)
        )
    },
    {
      id: 'calendar.event.list',
      handler: (input: CalendarEventListInput, context: OperationContext) =>
        service.listEvents(input, calendarStaffActor(context))
    },
    {
      id: 'calendar.publication.list',
      handler: (
        input: CalendarPublicationListInput,
        context: OperationContext
      ) => service.listPublications(input, calendarStaffActor(context))
    }
  ] as const satisfies readonly OperationRegistration[];
}
