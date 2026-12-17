import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import { legalReceiptCapability } from '@carlinacms/core/private-domain-capabilities';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  defineContribution,
  entry,
  provide,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import type { AdminContributedScreen } from '@carlinacms/sveltekit/server/admin/router';
import {
  plainText,
  sanitizeRichText
} from '@carlinacms/sveltekit/server/content/sanitize';
import { createStorageHealthRuntime } from '@carlinacms/sveltekit/server/storage-health';
import { consentCmsModule } from '../definition';
import { registerConsentMcpOperations, type ConsentMcpOptions } from './mcp';
import { createConsentAdminActions, loadAdminConsent } from './admin';
import { createConsentCatalogueAdminOperationRegistrations } from './catalogue-admin-operations';
import { createConsentCatalogueAdminService } from './catalogue-admin-service';
import { createConsentCatalogueRepository } from './catalogue-repository';
import {
  readConsentConfiguration,
  type ConsentConfiguration
} from './configuration';
import { evaluateConsentControllerReadiness } from './controller-readiness';
import type {
  ConsentCatalogueAdminService,
  ConsentEvidenceService,
  ConsentPreferencePolicy,
  ConsentPreferenceRepository,
  ConsentPreferenceService,
  ConsentProviderGateBinding,
  ConsentSubjectTokenProtector
} from './contracts';
import type { ConsentDatabase } from './database';
import { consentDocuments } from './db-schema';
import { createConsentEvidenceRepository } from './evidence-repository';
import { createConsentEvidenceService } from './evidence-service';
import { createConsentLegalReceiptProvider } from './legal-receipt-provider';
import {
  isConsentPreferencePresentationReady,
  type ConsentPreferencePresentationPaths
} from './presentation-readiness';
import { createConsentPrivacyParticipantComposition } from './privacy-participant';
import {
  createConsentPreferencePublicRuntime,
  type ConsentPreferencePublicRuntime
} from './public-operation';
import { consentCatalogueAdminRuntime } from './runtime';
import type {
  PublicProtocolBoundCsrfProtector,
  PublicProtocolKeyedProtector
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';

export interface ConsentContributionOptions {
  readonly preferencePolicy: ConsentPreferencePolicy;
  readonly presentation: ConsentPreferencePresentationPaths;
  readonly providerGateBindings?: readonly ConsentProviderGateBinding[];
  /** Defaults to the site's locale codes, sorted. */
  readonly activeLocales?: readonly string[];
  /**
   * Options for the module's MCP tools, such as an installation's
   * `beforeInvoke` constraint, which its other administrative adapters apply
   * too.
   */
  readonly mcp?: ConsentMcpOptions;
}

export interface ConsentServices {
  readonly catalogueAdmin: ConsentCatalogueAdminService;
  readonly evidence: ConsentEvidenceService;
  readonly preferenceRepository: ConsentPreferenceRepository;
  readonly preferenceService: ConsentPreferenceService;
  readonly preferencePolicy: ConsentPreferencePolicy;
  readonly activeLocales: readonly string[];
  readonly protocol: {
    readonly subjectTokenProtector: ConsentSubjectTokenProtector;
    readonly boundCsrfProtector: PublicProtocolBoundCsrfProtector;
    readonly publicProtocolKeyedProtector: PublicProtocolKeyedProtector;
    readonly canonicalOrigin: string;
    readonly allowLoopbackHttpDevelopment: boolean;
    readonly subjectCookie: ConsentConfiguration['subjectCookie'];
  };
}

function localeCodes(site: SiteDefinition): readonly string[] {
  return Object.freeze(
    [...new Set(site.localization.locales.map((locale) => locale.code))].sort()
  );
}

function activeLocalesOf(
  options: ConsentContributionOptions,
  site: SiteDefinition
): readonly string[] {
  return options.activeLocales
    ? Object.freeze([...options.activeLocales])
    : localeCodes(site);
}

/**
 * The neutral consent module: legal evidence, the preference catalogue, and
 * the retention participant the engine coordinator collects. An installation
 * supplies its policy and presentation and mounts any route itself.
 */
export function consentContribution(
  options: ConsentContributionOptions
): SiteContribution<ConsentConfiguration, ConsentServices> {
  // The preference runtime exists at import, because its operations are
  // registered then; bind reuses it so one runtime owns policy and service.
  let preferenceRuntime: ConsentPreferencePublicRuntime | undefined;

  const resolvedPreferenceRuntime = (): ConsentPreferencePublicRuntime => {
    if (!preferenceRuntime) {
      throw new Error(
        'The consent preference runtime is not registered in this composition.'
      );
    }
    return preferenceRuntime;
  };

  return defineContribution({
    id: '@carlinacms/module-consent',
    moduleId: consentCmsModule.id,
    provides: [legalReceiptCapability],
    adds: [dataSubjectRetentionParticipantCollection],
    configure: (context) =>
      readConsentConfiguration(context.environment, context.claimKeys),
    bind: (context) => {
      const configuration = context.configuration;
      const database = context.database<ConsentDatabase>();
      const locales = activeLocalesOf(options, context.site);
      const runtime = resolvedPreferenceRuntime();
      const evidence = createConsentEvidenceService({
        repository: createConsentEvidenceRepository({ database })
      });
      const legalReceipt = createConsentLegalReceiptProvider({
        evidenceService: evidence
      });
      const preferenceRepository = createConsentCatalogueRepository({
        database
      });
      const catalogueAdmin = createConsentCatalogueAdminService({
        repository: preferenceRepository,
        activeLocales: locales,
        sanitizer: {
          sanitize: ({ title, bodyHtml }) => ({
            title: plainText(title.normalize('NFC')),
            bodyHtml: sanitizeRichText(bodyHtml)
          })
        }
      });
      const privacy = createConsentPrivacyParticipantComposition({
        database,
        legalHoldReasonCode: configuration.legalHoldReasonCode
      });
      return {
        services: Object.freeze({
          catalogueAdmin,
          evidence,
          preferenceRepository,
          preferenceService: runtime.service,
          preferencePolicy: runtime.policy,
          activeLocales: locales,
          protocol: Object.freeze({
            subjectTokenProtector: configuration.subjectTokenProtector,
            boundCsrfProtector: configuration.boundCsrfProtector,
            publicProtocolKeyedProtector:
              configuration.publicProtocolKeyedProtector,
            canonicalOrigin: configuration.canonicalOrigin,
            allowLoopbackHttpDevelopment:
              configuration.allowLoopbackHttpDevelopment,
            subjectCookie: configuration.subjectCookie
          })
        }),
        ports: [provide(legalReceiptCapability, legalReceipt.value)],
        entries: [
          entry(dataSubjectRetentionParticipantCollection, privacy.registration)
        ]
      };
    },
    operations: (lazy) => {
      preferenceRuntime = createConsentPreferencePublicRuntime({
        repository: lazy.services.preferenceRepository,
        policy: options.preferencePolicy
      });
      return [
        ...createConsentCatalogueAdminOperationRegistrations(
          lazy.services.catalogueAdmin
        ),
        ...preferenceRuntime.operationRegistrations
      ];
    },
    runtimes: (lazy) => [
      consentCatalogueAdminRuntime,
      createStorageHealthRuntime({
        moduleId: 'consent-storage',
        id: 'consent.health.storage',
        label: 'Consent',
        database: () => lazy.database<ConsentDatabase>(),
        tables: [consentDocuments]
      })
    ],
    // Every action the admin screens offer is reachable through MCP for the
    // same role; each tool still needs its operation's own scopes.
    mcpOperations: () => (server, credential, site, registry) =>
      registerConsentMcpOperations(
        server,
        credential,
        site,
        registry,
        options.mcp
      ),
    adminScreens: (lazy): readonly AdminContributedScreen[] => {
      const locales = activeLocalesOf(options, lazy.site);
      return [
        {
          contribution: 'consent.admin.screen',
          load: async (event) => {
            const data = await loadAdminConsent(
              event,
              lazy.operationRegistry,
              locales
            );
            return {
              ...data,
              controllerReadiness: evaluateConsentControllerReadiness({
                policy: options.preferencePolicy,
                activeLocales: data.activeLocales,
                catalogue: data.catalogue,
                providerGateBindings: options.providerGateBindings ?? [],
                presentationReady: isConsentPreferencePresentationReady(
                  options.preferencePolicy,
                  options.presentation
                )
              })
            };
          },
          actions: createConsentAdminActions(lazy.operationRegistry)
        }
      ];
    }
  });
}
