import type { CmsModule } from '@carlinacms/core/cms-registry';
import {
  localizedRecordOperationIds,
  localizedRecordOperations
} from '@carlinacms/core/localized-record-operations';
import {
  defaultPeopleLocaleMessages,
  peopleLocaleMessageKeys
} from './messages';
import { peopleDirectoryBlock } from './blocks';

/**
 * The standard People operation identifiers.
 *
 * The definitions and the store's handler registrations read this one value,
 * so the registry, REST paths and MCP tools cannot drift apart.
 */
export const peopleOperationIds = localizedRecordOperationIds('people');

export const peopleCmsModule = {
  id: 'people',
  label: 'People',
  version: '1.0.0',
  engineVersion: '^0.13.1',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contentTypes: [
    {
      id: 'person',
      moduleId: 'people',
      label: 'Person',
      localized: true,
      translationReadiness: 'required'
    }
  ],
  blocks: [peopleDirectoryBlock],
  messageNamespaces: [
    {
      id: 'people.ui',
      moduleId: 'people',
      keys: peopleLocaleMessageKeys,
      defaultMessages: defaultPeopleLocaleMessages
    }
  ],
  operations: localizedRecordOperations({
    moduleId: 'people',
    ids: peopleOperationIds,
    descriptions: {
      list: 'List localized people records.',
      read: 'Read one localized person record.',
      create: 'Create a primary-locale person draft.',
      translate: 'Create a linked person translation draft.',
      update: 'Update a person draft with optimistic locking.',
      publish: 'Publish a person draft.',
      remove: 'Remove a person from the public directory.',
      reorder: 'Set the order of people in one locale.'
    },
    dataClassification: 'personal',
    entityType: 'team_member',
    scopes: {
      list: ['content:read'],
      read: ['content:read'],
      create: ['content:write'],
      translate: ['translations:write'],
      update: ['content:write'],
      publish: ['content:publish'],
      remove: ['content:delete'],
      reorder: ['content:write']
    },
    audit: {
      create: 'team.create.draft',
      translate: 'team.translation.create',
      update: 'team.update.draft',
      publish: 'team.update.publish',
      remove: 'team.delete',
      reorder: 'team.reorder'
    },
    automationReason: 'This changes public personal-profile content.',
    adapters: {
      list: {
        rest: {
          method: 'GET',
          path: '/api/v1/team',
          operationId: 'listTeamMembers'
        },
        mcp: { name: 'list_team_members', title: 'List team members' },
        ui: { actions: ['admin.people.load', 'frontend.people.load'] }
      },
      read: {
        rest: {
          method: 'GET',
          path: '/api/v1/team/{id}',
          operationId: 'getTeamMember'
        },
        mcp: { name: 'get_team_member', title: 'Get team member' }
      },
      create: {
        rest: {
          method: 'POST',
          path: '/api/v1/team',
          operationId: 'createTeamMember'
        },
        mcp: { name: 'add_team_member', title: 'Add team member draft' },
        ui: { actions: ['admin.people.create', 'frontend.people.create'] }
      },
      translate: {
        rest: {
          method: 'POST',
          path: '/api/v1/team/{id}/translations',
          operationId: 'createTeamTranslation'
        },
        mcp: {
          name: 'create_team_translation',
          title: 'Create team-member translation'
        },
        ui: {
          actions: ['admin.people.translate', 'frontend.people.translate']
        }
      },
      update: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/team/{id}',
          operationId: 'updateTeamMember'
        },
        mcp: {
          name: 'update_team_member',
          title: 'Update team member draft'
        },
        ui: { actions: ['admin.people.update', 'frontend.people.update'] }
      },
      publish: {
        rest: {
          method: 'POST',
          path: '/api/v1/team/{id}/publish',
          operationId: 'publishTeamMember'
        },
        mcp: { name: 'publish_team_member', title: 'Publish team member' },
        ui: { actions: ['admin.people.publish', 'frontend.people.publish'] }
      },
      remove: {
        rest: {
          method: 'DELETE',
          path: '/api/v1/team/{id}',
          operationId: 'deleteTeamMember'
        },
        mcp: { name: 'remove_team_member', title: 'Remove team member' },
        ui: { actions: ['admin.people.remove', 'frontend.people.remove'] }
      },
      reorder: {
        rest: {
          method: 'PUT',
          path: '/api/v1/team/order',
          operationId: 'reorderTeam'
        },
        mcp: { name: 'reorder_team', title: 'Reorder team members' },
        ui: { actions: ['admin.people.reorder', 'frontend.people.reorder'] }
      }
    }
  }),
  contributions: [
    {
      id: 'people.block.directory',
      moduleId: 'people',
      kind: 'managed-block',
      description:
        'Managed People directory stored with the legacy team block kind.',
      path: '/admin/team'
    },
    {
      id: 'people.admin.navigation',
      moduleId: 'people',
      kind: 'admin-navigation',
      description: 'People translation and publication editor.',
      path: '/admin/team',
      label: 'Team',
      labels: { pl: 'Zespół', de: 'Team' },
      icon: 'users',
      role: 'editor'
    },
    {
      id: 'people.admin.screen',
      moduleId: 'people',
      kind: 'admin-screen',
      description:
        'People translation, portrait, ordering, and publication screen.',
      path: '/admin/team',
      methods: ['GET', 'POST']
    },
    {
      id: 'people.media.usage',
      moduleId: 'people',
      kind: 'media-usage',
      description:
        'Portrait references that prevent deletion of media still used by People.'
    },
    {
      id: 'people.locale.readiness',
      moduleId: 'people',
      kind: 'locale-readiness',
      description:
        'Published People translation coverage for locale activation.'
    }
  ]
} as const satisfies CmsModule;
