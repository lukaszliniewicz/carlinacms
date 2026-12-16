import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  ConsentCatalogueAdminLocalizationInput,
  ConsentCatalogueAdminPublishInput,
  ConsentCatalogueAdminService,
  ConsentCatalogueDocumentInput,
  ConsentCatalogueVersionInput
} from './contracts';

type ConsentDocumentCreateOperationInput = Omit<
  ConsentCatalogueDocumentInput,
  'expectedLockVersion'
>;
type ConsentDocumentUpdateOperationInput = Omit<
  ConsentCatalogueDocumentInput,
  'expectedLockVersion'
> & {
  readonly lockVersion: unknown;
};
type ConsentVersionCreateOperationInput = Omit<
  ConsentCatalogueVersionInput,
  'expectedDocumentLockVersion'
> & {
  readonly lockVersion: unknown;
};
type ConsentLocalizationSaveOperationInput = {
  readonly versionId: unknown;
  readonly input: Omit<
    ConsentCatalogueAdminLocalizationInput,
    'expectedLockVersion'
  >;
  /** Null creates a locale draft; a positive integer updates one. */
  readonly lockVersion: unknown;
};
type ConsentVersionPublishOperationInput = Omit<
  ConsentCatalogueAdminPublishInput,
  'expectedLockVersion'
> & {
  readonly lockVersion: unknown;
};
type ConsentVersionRetireOperationInput = {
  readonly versionId: unknown;
  readonly lockVersion: unknown;
};

function expectedLock(value: unknown): unknown {
  return value === null ? undefined : value;
}

function consentAdminActor(context: OperationContext) {
  if (
    !(
      (context.surface === 'admin' && context.principal.kind === 'staff') ||
      (context.surface === 'mcp' && context.principal.kind === 'api')
    ) ||
    !context.principal.isAdmin
  ) {
    throw new Error(
      'Consent catalogue administration requires an authenticated administrator.'
    );
  }
  return Object.freeze({
    userId: context.principal.userId,
    ipAddress: context.principal.ipAddress,
    surface: context.surface === 'mcp' ? ('mcp' as const) : ('admin' as const),
    ...(context.principal.kind === 'api'
      ? { credentialId: context.principal.credentialId }
      : {}),
    ...(context.surface === 'mcp' && context.operatorAttested
      ? { operatorAttested: true as const }
      : {})
  });
}

function publishEffectiveAt(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : value;
}

export interface ConsentCatalogueAdminOperationContract {
  'consent.catalogue.read': {
    input: Record<string, never>;
    result: ReturnType<ConsentCatalogueAdminService['listCatalogue']>;
  };
  'consent.document.create': {
    input: ConsentDocumentCreateOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['writeDocument']>;
  };
  'consent.document.update': {
    input: ConsentDocumentUpdateOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['writeDocument']>;
  };
  'consent.document-version.create': {
    input: ConsentVersionCreateOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['createDraftVersion']>;
  };
  'consent.document-localization.save': {
    input: ConsentLocalizationSaveOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['writeDraftLocalization']>;
  };
  'consent.document-version.publish': {
    input: ConsentVersionPublishOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['publishVersion']>;
  };
  'consent.document-version.retire': {
    input: ConsentVersionRetireOperationInput;
    result: ReturnType<ConsentCatalogueAdminService['retireVersion']>;
  };
}

/** Admin and MCP operation registrations; no REST, OpenAPI, or public adapter. */
export function createConsentCatalogueAdminOperationRegistrations(
  service: ConsentCatalogueAdminService
): readonly OperationRegistration[] {
  return [
    {
      id: 'consent.catalogue.read',
      handler: (_input: Record<string, never>, context: OperationContext) =>
        service.listCatalogue(consentAdminActor(context))
    },
    {
      id: 'consent.document.create',
      handler: (
        input: ConsentDocumentCreateOperationInput,
        context: OperationContext
      ) => service.writeDocument(input, consentAdminActor(context))
    },
    {
      id: 'consent.document.update',
      handler: (
        input: ConsentDocumentUpdateOperationInput,
        context: OperationContext
      ) =>
        service.writeDocument(
          {
            ...input,
            expectedLockVersion: input?.lockVersion as number
          },
          consentAdminActor(context)
        )
    },
    {
      id: 'consent.document-version.create',
      handler: (
        input: ConsentVersionCreateOperationInput,
        context: OperationContext
      ) =>
        service.createDraftVersion(
          {
            ...input,
            expectedDocumentLockVersion: input?.lockVersion as number
          },
          consentAdminActor(context)
        )
    },
    {
      id: 'consent.document-localization.save',
      handler: (
        input: ConsentLocalizationSaveOperationInput,
        context: OperationContext
      ) =>
        service.writeDraftLocalization(
          input?.versionId,
          {
            ...input?.input,
            expectedLockVersion: expectedLock(input?.lockVersion)
          },
          consentAdminActor(context)
        )
    },
    {
      id: 'consent.document-version.publish',
      handler: (
        input: ConsentVersionPublishOperationInput,
        context: OperationContext
      ) =>
        service.publishVersion(
          {
            ...input,
            effectiveAt: publishEffectiveAt(input?.effectiveAt),
            expectedLockVersion: input?.lockVersion
          },
          consentAdminActor(context)
        )
    },
    {
      id: 'consent.document-version.retire',
      handler: (
        input: ConsentVersionRetireOperationInput,
        context: OperationContext
      ) =>
        service.retireVersion(
          {
            versionId: input?.versionId,
            expectedLockVersion: input?.lockVersion
          },
          consentAdminActor(context)
        )
    }
  ] as const satisfies readonly OperationRegistration[];
}
