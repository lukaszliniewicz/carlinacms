import type {
  CmsModule,
  OperationDefinition
} from '@carlinacms/core/cms-registry';

const restOmission =
  'Calendar reaches agents through its MCP tools, which an installation mounts explicitly; the module mounts no REST operation routes.';
const attestedRestOmission = `${restOmission} This operation also requires an explicit operator attestation, which its MCP tool carries.`;

function operation(
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  options: {
    readonly action: string;
    readonly scope: string;
    readonly optimisticLock?: boolean;
    readonly auditAction?: string;
    readonly entityType?: string;
    /** The MCP tool requires `operatorAttested: true`. */
    readonly attested?: boolean;
  }
): OperationDefinition {
  return {
    id,
    moduleId: 'calendar',
    kind,
    description,
    policy: {
      audiences: ['staff', 'api'],
      role: 'admin',
      scopes: [options.scope],
      sideEffect: kind === 'command' ? 'immediate-live' : 'none',
      idempotency: kind === 'command' ? 'required' : 'none',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'restricted',
      automation:
        kind === 'command' && options.attested
          ? 'human-confirmed'
          : 'automatic',
      ...(options.attested
        ? {
            automationReason:
              'Changing connection state affects externally visible availability, and revocation is permanent.',
            attestation: 'operator' as const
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
    adapters: {
      ui: { actions: [options.action] },
      mcp: { name: id.replace(/[.-]/gu, '_'), title: description },
      omitted: {
        rest: options.attested ? attestedRestOmission : restOmission
      }
    }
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
  engineVersion: '^0.14.2',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  operations: [
    operation(
      'calendar.connection.list',
      'query',
      'List private calendar connections.',
      {
        action: 'admin.calendar.connection-list',
        scope: 'calendar:read'
      }
    ),
    operation(
      'calendar.connection.read',
      'query',
      'Read one private calendar connection and redacted health.',
      {
        action: 'admin.calendar.connection-read',
        scope: 'calendar:read'
      }
    ),
    operation(
      'calendar.connection.create',
      'command',
      'Create a provider-neutral calendar connection from a configured channel.',
      {
        action: 'admin.calendar.connection-create',
        scope: 'calendar:write',
        auditAction: 'calendar.connection.create'
      }
    ),
    operation(
      'calendar.connection.update',
      'command',
      'Update non-secret calendar connection policy.',
      {
        action: 'admin.calendar.connection-update',
        scope: 'calendar:write',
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
        scope: 'calendar:write',
        optimisticLock: true,
        attested: true,
        auditAction: 'calendar.connection.set-state'
      }
    ),
    operation(
      'calendar.connection.refresh',
      'command',
      'Queue a forced calendar synchronisation and publication refresh for one connection.',
      {
        action: 'admin.calendar.connection-refresh',
        scope: 'calendar:write',
        auditAction: 'calendar.connection.refresh'
      }
    ),
    operation(
      'calendar.channel.list',
      'query',
      'List deployment-configured calendar channels and whether each is connected.',
      {
        action: 'admin.calendar.channel-list',
        scope: 'calendar:read'
      }
    ),
    operation(
      'calendar.event.list',
      'query',
      'List normalized private availability events without provider payloads.',
      {
        action: 'admin.calendar.event-list',
        scope: 'calendar:read'
      }
    ),
    operation(
      'calendar.publication.list',
      'query',
      'List redacted outbound publication state.',
      {
        action: 'admin.calendar.publication-list',
        scope: 'calendar:read'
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
