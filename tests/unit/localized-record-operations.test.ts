import { describe, expect, it } from 'vitest';
import type { OperationDefinition } from '@carlinacms/core/cms-registry';
import { localizedRecordOperationIds } from '@carlinacms/core/localized-record-operations';
import {
  peopleCmsModule,
  peopleOperationIds
} from '@carlinacms/module-people/definition';

// The generator replaces People's hand-written operation definitions. This
// file keeps a literal copy of those definitions so an accidental policy,
// adapter or audit change fails as a diff rather than passing review.

const peopleOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  policy: NonNullable<OperationDefinition['policy']>,
  adapters: NonNullable<OperationDefinition['adapters']>
): OperationDefinition => ({
  id,
  moduleId: 'people',
  kind,
  description,
  policy,
  adapters
});

const peopleQuery = (
  id: string,
  description: string,
  adapters: NonNullable<OperationDefinition['adapters']>
) =>
  peopleOperation(
    id,
    'query',
    description,
    {
      audiences: ['staff', 'api'],
      role: 'editor',
      scopes: ['content:read'],
      sideEffect: 'none',
      idempotency: 'none',
      optimisticLock: false,
      dataClassification: 'personal',
      automation: 'automatic'
    },
    adapters
  );

const peopleCommand = (
  id: string,
  description: string,
  options: {
    scopes: readonly string[];
    role?: 'editor' | 'publisher' | 'admin';
    sideEffect?: 'draft' | 'publish' | 'destructive';
    optimisticLock?: boolean;
    auditAction: string;
    adapters: NonNullable<OperationDefinition['adapters']>;
  }
) =>
  peopleOperation(
    id,
    'command',
    description,
    {
      audiences: ['staff', 'api'],
      role: options.role ?? 'editor',
      scopes: options.scopes,
      sideEffect: options.sideEffect ?? 'draft',
      idempotency: 'required',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'personal',
      automation: ['publish', 'destructive'].includes(
        options.sideEffect ?? 'draft'
      )
        ? 'human-confirmed'
        : 'automatic',
      ...(['publish', 'destructive'].includes(options.sideEffect ?? 'draft')
        ? { automationReason: 'This changes public personal-profile content.' }
        : {}),
      ...(options.sideEffect === 'destructive'
        ? { attestation: 'operator' as const }
        : {}),
      audit: { action: options.auditAction, entityType: 'team_member' }
    },
    options.adapters
  );

const expectedOperations: OperationDefinition[] = [
  peopleQuery('people.list', 'List localized people records.', {
    rest: {
      method: 'GET',
      path: '/api/v1/team',
      operationId: 'listTeamMembers'
    },
    mcp: { name: 'list_team_members', title: 'List team members' },
    ui: { actions: ['admin.people.load', 'frontend.people.load'] }
  }),
  peopleQuery('people.read', 'Read one localized person record.', {
    rest: {
      method: 'GET',
      path: '/api/v1/team/{id}',
      operationId: 'getTeamMember'
    },
    mcp: { name: 'get_team_member', title: 'Get team member' }
  }),
  peopleCommand('people.create', 'Create a primary-locale person draft.', {
    scopes: ['content:write'],
    auditAction: 'team.create.draft',
    adapters: {
      rest: {
        method: 'POST',
        path: '/api/v1/team',
        operationId: 'createTeamMember'
      },
      mcp: { name: 'add_team_member', title: 'Add team member draft' },
      ui: { actions: ['admin.people.create', 'frontend.people.create'] }
    }
  }),
  peopleCommand(
    'people.translate',
    'Create a linked person translation draft.',
    {
      scopes: ['translations:write'],
      auditAction: 'team.translation.create',
      adapters: {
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
      }
    }
  ),
  peopleCommand(
    'people.update',
    'Update a person draft with optimistic locking.',
    {
      scopes: ['content:write'],
      optimisticLock: true,
      auditAction: 'team.update.draft',
      adapters: {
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
      }
    }
  ),
  peopleCommand('people.publish', 'Publish a person draft.', {
    scopes: ['content:publish'],
    role: 'publisher',
    sideEffect: 'publish',
    optimisticLock: true,
    auditAction: 'team.update.publish',
    adapters: {
      rest: {
        method: 'POST',
        path: '/api/v1/team/{id}/publish',
        operationId: 'publishTeamMember'
      },
      mcp: { name: 'publish_team_member', title: 'Publish team member' },
      ui: { actions: ['admin.people.publish', 'frontend.people.publish'] }
    }
  }),
  peopleCommand('people.remove', 'Remove a person from the public directory.', {
    scopes: ['content:delete'],
    role: 'admin',
    sideEffect: 'destructive',
    optimisticLock: true,
    auditAction: 'team.delete',
    adapters: {
      rest: {
        method: 'DELETE',
        path: '/api/v1/team/{id}',
        operationId: 'deleteTeamMember'
      },
      mcp: { name: 'remove_team_member', title: 'Remove team member' },
      ui: { actions: ['admin.people.remove', 'frontend.people.remove'] }
    }
  }),
  peopleCommand('people.reorder', 'Set the order of people in one locale.', {
    scopes: ['content:write'],
    optimisticLock: true,
    auditAction: 'team.reorder',
    adapters: {
      rest: {
        method: 'PUT',
        path: '/api/v1/team/order',
        operationId: 'reorderTeam'
      },
      mcp: { name: 'reorder_team', title: 'Reorder team members' },
      ui: { actions: ['admin.people.reorder', 'frontend.people.reorder'] }
    }
  })
];

describe('localized record operation definitions', () => {
  it('derives the standard identifiers from a module prefix', () => {
    expect(localizedRecordOperationIds('people')).toEqual({
      list: 'people.list',
      read: 'people.read',
      create: 'people.create',
      translate: 'people.translate',
      update: 'people.update',
      publish: 'people.publish',
      remove: 'people.remove',
      reorder: 'people.reorder'
    });
    expect(peopleOperationIds).toEqual(localizedRecordOperationIds('people'));
  });

  it('reproduces the hand-written People definitions exactly', () => {
    expect(peopleCmsModule.operations).toHaveLength(8);
    expect(peopleCmsModule.operations).toEqual(expectedOperations);
  });

  it('keeps publish at publisher and removal at admin, both human-confirmed, removal attested', () => {
    const byId = new Map(
      peopleCmsModule.operations.map((operation) => [operation.id, operation])
    );
    expect(byId.get('people.publish')?.policy).toMatchObject({
      role: 'publisher',
      automation: 'human-confirmed',
      automationReason: 'This changes public personal-profile content.'
    });
    expect(byId.get('people.remove')?.policy).toMatchObject({
      role: 'admin',
      scopes: ['content:delete'],
      automation: 'human-confirmed',
      attestation: 'operator',
      automationReason: 'This changes public personal-profile content.'
    });
    expect(byId.get('people.publish')?.policy.attestation).toBeUndefined();
    for (const id of ['people.list', 'people.read']) {
      expect(byId.get(id)?.policy).toMatchObject({
        sideEffect: 'none',
        idempotency: 'none',
        automation: 'automatic'
      });
      expect(byId.get(id)?.policy?.audit).toBeUndefined();
    }
  });
});

describe('localized record actor', () => {
  const principal = {
    kind: 'api' as const,
    userId: 'admin-user-1',
    isAdmin: true,
    canPublish: true,
    roles: ['admin'],
    scopes: ['content:delete'],
    credentialId: 'credential-1',
    ipAddress: '203.0.113.9'
  };

  it('carries the operator attestation to the audit actor', async () => {
    const { localizedRecordActor } =
      await import('@carlinacms/sveltekit/server/records/operations');
    expect(
      localizedRecordActor({
        surface: 'mcp',
        principal,
        operatorAttested: true
      } as never)
    ).toMatchObject({
      surface: 'mcp',
      apiKeyId: 'credential-1',
      operatorAttested: true
    });
    expect(
      localizedRecordActor({ surface: 'rest', principal } as never)
    ).not.toHaveProperty('operatorAttested');
  });
});
