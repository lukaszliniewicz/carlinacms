import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

function operation(
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly action: string;
    readonly optimisticLock?: boolean;
    readonly auditAction?: string;
    readonly entityType?: string;
  }
): OperationDefinition {
  return {
    id,
    moduleId: 'calendar',
    kind,
    description,
    policy: {
      audiences: ['staff'],
      role: 'admin',
      scopes: [],
      sideEffect: kind === 'command' ? 'immediate-live' : 'none',
      idempotency: kind === 'command' ? 'required' : 'none',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'restricted',
      automation: kind === 'command' ? 'human-only' : 'automatic',
      ...(kind === 'command'
        ? {
            automationReason:
              'Calendar connection changes affect externally visible availability and require administrator review.'
          }
        : {}),
      ...(options.auditAction
        ? {
            audit: {
              action: options.auditAction,
              entityType: options.entityType ?? 'calendar_connection'
            }
          }
        : {})
    },
    adapters: { ui: { actions: [options.action] } }
  };
}

/**
 * Provider-neutral private Calendar administration. Provider authorization,
 * webhooks, feeds, and public routes are installation/integration concerns.
 */
export const calendarCmsModule = {
  id: 'calendar',
  label: 'Calendar',
  version: '1.0.0',
  engineVersion: '^0.8.2',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    operation(
      'calendar.connection.list',
      'query',
      'List private calendar connections.',
      {
        action: 'admin.calendar.connection-list'
      }
    ),
    operation(
      'calendar.connection.read',
      'query',
      'Read one private calendar connection and redacted health.',
      {
        action: 'admin.calendar.connection-read'
      }
    ),
    operation(
      'calendar.connection.create',
      'command',
      'Create a provider-neutral calendar connection.',
      {
        action: 'admin.calendar.connection-create',
        auditAction: 'calendar.connection.create'
      }
    ),
    operation(
      'calendar.connection.update',
      'command',
      'Update non-secret calendar connection policy.',
      {
        action: 'admin.calendar.connection-update',
        optimisticLock: true,
        auditAction: 'calendar.connection.update'
      }
    ),
    operation(
      'calendar.connection.set-state',
      'command',
      'Pause, resume, or revoke a calendar connection.',
      {
        action: 'admin.calendar.connection-set-state',
        optimisticLock: true,
        auditAction: 'calendar.connection.set-state'
      }
    ),
    operation(
      'calendar.event.list',
      'query',
      'List normalized private availability events without provider payloads.',
      {
        action: 'admin.calendar.event-list'
      }
    ),
    operation(
      'calendar.publication.list',
      'query',
      'List redacted outbound publication state.',
      {
        action: 'admin.calendar.publication-list'
      }
    )
  ],
  contributions: [
    {
      id: 'calendar.admin.navigation',
      moduleId: 'calendar',
      kind: 'admin-navigation',
      description: 'Private calendar-channel administration.',
      path: '/admin/calendar',
      label: 'Calendar',
      labels: { pl: 'Kalendarz', de: 'Kalender' },
      icon: 'calendar',
      role: 'admin'
    },
    {
      id: 'calendar.admin.screen',
      moduleId: 'calendar',
      kind: 'admin-screen',
      description:
        'Private Calendar connection and availability-health screen.',
      path: '/admin/calendar',
      methods: ['GET', 'POST']
    },
    {
      id: 'calendar.admin.setup.screen',
      moduleId: 'calendar',
      kind: 'admin-screen',
      description:
        'Verify and connect a deployment-configured Calendar channel.',
      path: '/admin/calendar/setup',
      methods: ['GET', 'POST']
    }
  ]
} as const satisfies CmsModule;
