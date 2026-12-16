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
  const principal = context.principal;
  if (
    !(
      (context.surface === 'admin' && principal.kind === 'staff') ||
      (context.surface === 'mcp' && principal.kind === 'api')
    ) ||
    !principal.isAdmin
  ) {
    throw new Error(
      'CRM administration requires an authenticated administrator on the admin surface or through MCP.'
    );
  }
  return {
    userId: principal.userId,
    ipAddress: principal.ipAddress,
    surface: context.surface === 'mcp' ? ('mcp' as const) : ('admin' as const),
    ...(principal.kind === 'api'
      ? { credentialId: principal.credentialId }
      : {}),
    ...(context.surface === 'mcp' && context.operatorAttested
      ? { operatorAttested: true as const }
      : {})
  };
}

/**
 * The admin form supplies each command's request id in its input; MCP tools
 * use the shared `idempotencyKey`, which the registrar strips from the input
 * and places in the operation context. Prefer the explicit field so the
 * admin path is unchanged.
 */
function crmRequestId(context: OperationContext, field: unknown): unknown {
  return field ?? context.idempotencyKey;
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
    input: { input: CrmAdminPartyInput; createRequestId?: unknown };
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
      requestId?: unknown;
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
      requestId?: unknown;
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
      requestId?: unknown;
    };
    result: ReturnType<CrmAdminService['applyMerge']>;
  };
}

/**
 * The installation creates this registration set with its database and lookup
 * protector. No global CRM service, client fetch endpoint or REST route is
 * registered by the module; an installation that wants MCP tools mounts
 * `registerCrmMcpOperations` explicitly, which invokes these same handlers
 * through the registry as an administrator API credential.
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
        }: { input: CrmAdminPartyInput; createRequestId?: unknown },
        context: OperationContext
      ) =>
        service.create(
          input,
          crmRequestId(context, createRequestId),
          crmAdminActor(context)
        )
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
          requestId?: unknown;
        },
        context: OperationContext
      ) =>
        service.createInteraction(
          partyId,
          input,
          crmRequestId(context, requestId),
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
          requestId?: unknown;
        },
        context: OperationContext
      ) =>
        service.prepareMerge(
          {
            survivorPartyId: input.survivorPartyId,
            loserPartyId: input.loserPartyId,
            requestId: crmRequestId(context, input.requestId)
          },
          crmAdminActor(context)
        )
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
          requestId?: unknown;
        },
        context: OperationContext
      ) =>
        service.applyMerge(
          {
            survivorPartyId: input.survivorPartyId,
            loserPartyId: input.loserPartyId,
            survivorExpectedVersion: input.survivorExpectedVersion,
            loserExpectedVersion: input.loserExpectedVersion,
            planHash: input.planHash,
            reviewToken: input.reviewToken,
            requestId: crmRequestId(context, input.requestId)
          },
          crmAdminActor(context)
        )
    }
  ] as const satisfies readonly OperationRegistration[];
}
