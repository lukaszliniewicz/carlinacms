import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  CrmAdminCandidateRequest,
  CrmAdminInteractionInput,
  CrmAdminInteractionListRequest,
  CrmAdminListRequest,
  CrmAdminPartyInput,
  CrmAdminAssociationReadRequest,
  CrmAdminTagReplaceInput,
  CrmAdminRelationshipReplaceInput
} from './admin-contracts';
import type { CrmAdminService } from './admin-service';

function crmAdminActor(context: OperationContext) {
  if (
    context.surface !== 'admin' ||
    context.principal.kind !== 'staff' ||
    !context.principal.isAdmin
  ) {
    throw new Error(
      'CRM administration requires an authenticated administrator on the admin surface.'
    );
  }
  return {
    userId: context.principal.userId,
    ipAddress: context.principal.ipAddress,
    surface: 'admin' as const
  };
}

export interface CrmOperationContract {
  'crm.party.list': {
    input: CrmAdminListRequest;
    result: ReturnType<CrmAdminService['list']>;
  };
  'crm.party.read': {
    input: { partyId: unknown };
    result: ReturnType<CrmAdminService['read']>;
  };
  'crm.party.find-candidates': {
    input: CrmAdminCandidateRequest;
    result: ReturnType<CrmAdminService['findCandidates']>;
  };
  'crm.party.create': {
    input: { input: CrmAdminPartyInput; createRequestId: unknown };
    result: ReturnType<CrmAdminService['create']>;
  };
  'crm.party.update': {
    input: {
      partyId: unknown;
      input: CrmAdminPartyInput;
      lockVersion: unknown;
    };
    result: ReturnType<CrmAdminService['update']>;
  };
  'crm.interaction.list': {
    input: CrmAdminInteractionListRequest;
    result: ReturnType<CrmAdminService['listInteractions']>;
  };
  'crm.interaction.create': {
    input: {
      partyId: unknown;
      input: CrmAdminInteractionInput;
      requestId: unknown;
    };
    result: ReturnType<CrmAdminService['createInteraction']>;
  };
  'crm.party.associations.read': {
    input: CrmAdminAssociationReadRequest;
    result: ReturnType<CrmAdminService['readAssociations']>;
  };
  'crm.party.tags.replace': {
    input: CrmAdminTagReplaceInput;
    result: ReturnType<CrmAdminService['replaceTags']>;
  };
  'crm.party.relationships.replace': {
    input: CrmAdminRelationshipReplaceInput;
    result: ReturnType<CrmAdminService['replaceRelationships']>;
  };
  'crm.party.merge.prepare': {
    input: {
      survivorPartyId: unknown;
      loserPartyId: unknown;
      requestId: unknown;
    };
    result: ReturnType<CrmAdminService['prepareMerge']>;
  };
  'crm.party.merge.apply': {
    input: {
      survivorPartyId: unknown;
      loserPartyId: unknown;
      survivorExpectedVersion: unknown;
      loserExpectedVersion: unknown;
      planHash: unknown;
      reviewToken: unknown;
      requestId: unknown;
    };
    result: ReturnType<CrmAdminService['applyMerge']>;
  };
}

/**
 * The installation creates this registration set with its database and lookup
 * protector. No global CRM service, client fetch endpoint, REST route, or MCP
 * adapter is registered by the module.
 */
export function createCrmOperationRegistrations(
  service: CrmAdminService
): readonly OperationRegistration[] {
  return [
    {
      id: 'crm.party.list',
      handler: (input: CrmAdminListRequest, context: OperationContext) =>
        service.list(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.read',
      handler: ({ partyId }: { partyId: unknown }, context: OperationContext) =>
        service.read(partyId, crmAdminActor(context))
    },
    {
      id: 'crm.party.find-candidates',
      handler: (input: CrmAdminCandidateRequest, context: OperationContext) =>
        service.findCandidates(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.create',
      handler: (
        {
          input,
          createRequestId
        }: { input: CrmAdminPartyInput; createRequestId: unknown },
        context: OperationContext
      ) => service.create(input, createRequestId, crmAdminActor(context))
    },
    {
      id: 'crm.party.update',
      handler: (
        {
          partyId,
          input,
          lockVersion
        }: {
          partyId: unknown;
          input: CrmAdminPartyInput;
          lockVersion: unknown;
        },
        context: OperationContext
      ) => service.update(partyId, input, lockVersion, crmAdminActor(context))
    },
    {
      id: 'crm.interaction.list',
      handler: (
        input: CrmAdminInteractionListRequest,
        context: OperationContext
      ) => service.listInteractions(input, crmAdminActor(context))
    },
    {
      id: 'crm.interaction.create',
      handler: (
        {
          partyId,
          input,
          requestId
        }: {
          partyId: unknown;
          input: CrmAdminInteractionInput;
          requestId: unknown;
        },
        context: OperationContext
      ) =>
        service.createInteraction(
          partyId,
          input,
          requestId,
          crmAdminActor(context)
        )
    },
    {
      id: 'crm.party.associations.read',
      handler: (
        input: CrmAdminAssociationReadRequest,
        context: OperationContext
      ) => service.readAssociations(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.tags.replace',
      handler: (input: CrmAdminTagReplaceInput, context: OperationContext) =>
        service.replaceTags(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.relationships.replace',
      handler: (
        input: CrmAdminRelationshipReplaceInput,
        context: OperationContext
      ) => service.replaceRelationships(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.merge.prepare',
      handler: (
        input: {
          survivorPartyId: unknown;
          loserPartyId: unknown;
          requestId: unknown;
        },
        context: OperationContext
      ) => service.prepareMerge(input, crmAdminActor(context))
    },
    {
      id: 'crm.party.merge.apply',
      handler: (
        input: {
          survivorPartyId: unknown;
          loserPartyId: unknown;
          survivorExpectedVersion: unknown;
          loserExpectedVersion: unknown;
          planHash: unknown;
          reviewToken: unknown;
          requestId: unknown;
        },
        context: OperationContext
      ) => service.applyMerge(input, crmAdminActor(context))
    }
  ] as const satisfies readonly OperationRegistration[];
}
