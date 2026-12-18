import {
  dataSubjectIdentityCapability,
  dataSubjectRetentionParticipantCollection
} from '@carlinacms/core/data-subject-retention';
import {
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability
} from '@carlinacms/core/private-domain-capabilities';
import {
  defineContribution,
  entry,
  provide,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import type { AdminContributedScreen } from '@carlinacms/sveltekit/server/admin/router';
import { createStorageHealthRuntime } from '@carlinacms/sveltekit/server/storage-health';
import { crmCmsModule } from '../definition';
import { createCrmAdminActions, loadAdminCrm } from './admin';
import { createCrmAdminService, type CrmAdminService } from './admin-service';
import type { CrmAssociationCatalog } from './association-contracts';
import { crmApplicationRuntime } from './runtime';
import { readCrmConfiguration, type CrmConfiguration } from './configuration';
import type { CrmDatabase } from './database';
import { crmParties } from './db-schema';
import { createCrmOperationRegistrations } from './operations';
import { registerCrmMcpOperations, type CrmMcpOptions } from './mcp';
import { createCrmPrivacyParticipantComposition } from './privacy-participant';
import {
  createCrmDataSubjectIdentityProvider,
  createCrmOutboundCommunicationTimelineProvider,
  createCrmPartyDirectoryProvider
} from './provider';

const emptyAssociationCatalog: CrmAssociationCatalog = Object.freeze({
  defaultLocale: 'en',
  tags: Object.freeze([]),
  relationshipTypes: Object.freeze([])
});

export interface CrmContributionOptions {
  /** Defaults to an empty catalogue whose default locale is 'en', as the starter has today. */
  readonly associationCatalog?: CrmAssociationCatalog;
  /** Actor recorded on communication timeline entries; defaults to 'booking-communication-worker'. */
  readonly communicationTimelineSystemActorId?: string;
  /**
   * Options for the module's MCP tools, such as an installation's
   * `beforeInvoke` constraint, which its other administrative adapters apply
   * too.
   */
  readonly mcp?: CrmMcpOptions;
}

export interface CrmServices {
  readonly admin: CrmAdminService;
}

/**
 * The private CRM module: party directory, identity family resolution,
 * outbound communication timeline, and the retention participant the engine
 * coordinator collects.
 */
export function crmContribution(
  options?: CrmContributionOptions
): SiteContribution<CrmConfiguration, CrmServices> {
  return defineContribution({
    id: '@carlinacms/module-crm',
    moduleId: crmCmsModule.id,
    provides: [
      partyDirectoryCapability,
      dataSubjectIdentityCapability,
      outboundCommunicationTimelineCapability
    ],
    adds: [dataSubjectRetentionParticipantCollection],
    configure: (context) =>
      readCrmConfiguration(context.environment, context.claimKeys),
    bind: (context) => {
      const configuration = context.configuration;
      const database = context.database<CrmDatabase>();
      const admin = createCrmAdminService({
        database,
        lookupProtector: configuration.lookupProtector,
        defaultPhoneCountry: configuration.defaultPhoneCountry,
        associationCatalog:
          options?.associationCatalog ?? emptyAssociationCatalog
      });
      const partyDirectory = createCrmPartyDirectoryProvider({
        database,
        lookupProtector: configuration.lookupProtector,
        defaultPhoneCountry: configuration.defaultPhoneCountry
      });
      const identity = createCrmDataSubjectIdentityProvider({ database });
      const communicationTimeline =
        createCrmOutboundCommunicationTimelineProvider({
          database,
          systemAuditMetadata: {
            systemActorId:
              options?.communicationTimelineSystemActorId ??
              'booking-communication-worker'
          }
        });
      const privacy = createCrmPrivacyParticipantComposition({
        database,
        rectificationFingerprintProtector:
          configuration.rectificationFingerprintProtector
      });
      return {
        services: Object.freeze({ admin }),
        ports: [
          provide(partyDirectoryCapability, partyDirectory.value),
          provide(dataSubjectIdentityCapability, identity.value),
          provide(
            outboundCommunicationTimelineCapability,
            communicationTimeline.value
          )
        ],
        entries: [
          entry(dataSubjectRetentionParticipantCollection, privacy.registration)
        ]
      };
    },
    operations: (lazy) => createCrmOperationRegistrations(lazy.services.admin),
    runtimes: (lazy) => [
      crmApplicationRuntime,
      createStorageHealthRuntime({
        moduleId: 'crm-storage',
        id: 'crm.health.storage',
        label: 'CRM',
        database: () => lazy.database<CrmDatabase>(),
        tables: [crmParties]
      })
    ],
    // Every action the admin screens offer is reachable through MCP for the
    // same role; each tool still needs its operation's own scopes.
    mcpOperations: () => (server, credential, site, registry) =>
      registerCrmMcpOperations(
        server,
        credential,
        site,
        registry,
        options?.mcp
      ),
    adminScreens: (lazy): readonly AdminContributedScreen[] => [
      {
        contribution: 'crm.admin.screen',
        load: (event) => loadAdminCrm(event, lazy.operationRegistry),
        actions: createCrmAdminActions(lazy.operationRegistry)
      }
    ]
  });
}
