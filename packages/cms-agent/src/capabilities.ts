import {
  getSiteConfiguration,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  agentToolName,
  siteNavigationAreas,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { siteBrandProfileDefinition } from '@carlinacms/core/brand';
import { siteSeoDefinition } from '@carlinacms/core/site-seo';
import { siteThemeDefinition } from '@carlinacms/core/theme';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from './openapi';

export type SystemGuideTopic =
  | 'overview'
  | 'editing'
  | 'translations'
  | 'publishing'
  | 'maintenance'
  | 'troubleshooting';
export type SystemGuideAudience = 'editor' | 'administrator' | 'agent';

export interface AgentCapabilityContribution {
  principle?: string;
  model?: Record<string, string>;
  endpoints?: Record<string, string>;
  workflows?: Record<string, string[]>;
}

export function operationCapabilityCatalog(
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
) {
  return registry.operations
    .filter(({ definition }) => definition.policy.audiences.includes('api'))
    .map(({ definition }) => ({
      id: definition.id,
      moduleId: definition.moduleId,
      kind: definition.kind,
      description: definition.description,
      audiences: [...definition.policy.audiences],
      role: definition.policy.role,
      scopes: [...definition.policy.scopes],
      ...(definition.policy.guestEntitlements
        ? {
            guestEntitlements: [...definition.policy.guestEntitlements]
          }
        : {}),
      sideEffect: definition.policy.sideEffect,
      dataClassification: definition.policy.dataClassification,
      automation: definition.policy.automation,
      ...(definition.policy.automationReason
        ? {
            automationReason: definition.policy.automationReason
          }
        : {}),
      idempotency: definition.policy.idempotency,
      optimisticLock: definition.policy.optimisticLock,
      ...(definition.policy.audit
        ? { audit: { ...definition.policy.audit } }
        : {}),
      adapters: {
        ...(definition.adapters?.rest
          ? { rest: { ...definition.adapters.rest } }
          : {}),
        ...(definition.adapters?.mcp
          ? {
              mcp: {
                ...definition.adapters.mcp,
                tool: agentToolName(
                  siteDefinition.agent,
                  definition.adapters.mcp.name
                )
              }
            }
          : {}),
        ...(definition.adapters?.ui
          ? { ui: { actions: [...definition.adapters.ui.actions] } }
          : {})
      }
    }));
}

/**
 * The REST endpoints to advertise: one entry per operation in the mounted
 * REST manifest, with its path read from the registry definition. The
 * OpenAPI document and MCP routes are mounted by `createEngineApiRoutes`
 * itself, so they need no operation entry. Anything not in the manifest is
 * not advertised here. A site that mounts module REST routes passes their
 * operation ids as `additionalOperationIds`, and they count in the same way
 * once mounted.
 */
function mountedEndpoints(
  registry: ServerOperationRegistry,
  additionalOperationIds: readonly string[] = []
): Record<string, string> {
  const endpoints: Record<string, string> = {
    openapi: '/api/v1/openapi.json',
    mcp: '/api/mcp'
  };
  const pathByOperationId = new Map<string, string>();
  const seen = new Set<string>();
  for (const operationId of [
    ...DEFAULT_PROFILE_REST_OPERATION_IDS,
    ...additionalOperationIds
  ]) {
    if (seen.has(operationId)) continue;
    seen.add(operationId);
    const path = registry.get(operationId)?.definition.adapters?.rest?.path;
    if (!path) continue;
    pathByOperationId.set(operationId, path);
    endpoints[operationId] = path;
  }
  // The descriptive names agents already read. Their values come from the
  // same manifest entries above, never from a second list of paths.
  const aliases: Record<string, string> = {
    pages: 'page.list',
    createPageGroup: 'page.create',
    page: 'page.read',
    editableSurfaces: 'editable-surface.list',
    editableSurface: 'editable-surface.read',
    brand: 'brand.read',
    theme: 'theme.read',
    siteSeo: 'site-seo.read',
    createTranslation: 'page.translate',
    translationStatus: 'page.translation-status',
    revisions: 'page.list-revisions',
    publish: 'page.publish',
    users: 'user.list'
  };
  for (const [alias, operationId] of Object.entries(aliases)) {
    const path = pathByOperationId.get(operationId);
    if (path) endpoints[alias] = path;
  }
  return endpoints;
}

function baseCapabilities(
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  contribution: AgentCapabilityContribution = {},
  additionalMountedOperationIds: readonly string[] = []
) {
  const tool = (operation: string) =>
    agentToolName(siteDefinition.agent, operation);
  return {
    name: siteDefinition.agent.apiName,
    version: '2.2.0',
    principle:
      contribution.principle ??
      'Content is draft-first and publishing is separate. Site settings, navigation, redirects, and locales are immediate-live operations and are identified as such.',
    model: {
      pageGroups:
        'One language-independent identity joins localized page records. Each locale has its own slug and publication.',
      translations: [
        'missing',
        'in_progress',
        'needs_review',
        'current',
        'outdated'
      ],
      translationUnits: [
        'copied',
        'translated',
        'reviewed',
        'outdated',
        'missing'
      ],
      blocks: `Top-level rich-text blocks have stable UUIDs and translated blocks retain their source block relationship. ${tool('list_block_types')} returns valid structures plus authoring fields, constraints, and media workflows.`,
      editableSurfaces: `Implementation-owned layouts expose only their registered content fields and structural controls. Use ${tool('list_editable_surfaces')} to inspect capabilities, then read and validate one surface before updating it.`,
      pageEditorProfiles:
        'Page kinds may declare which canonical fields their public renderer actually uses. Treat disabled fields as code-owned/non-rendered even though the canonical page record remains readable for compatibility.',
      brand: `Brand roles are declared by the implementation and store media IDs. Use ${tool('get_brand_profile')} before changing organization identity, logos, or the default social image.`,
      theme: `Theme values are bounded, declared tokens. Use ${tool('get_site_theme')} and ${tool('validate_site_theme')}; arbitrary CSS and remote font URLs are not accepted.`,
      seo: `Global localized SEO defaults and indexing state are separate from per-page SEO. Page social data, canonical, hreflang, fallback, and structured data can be inspected with ${tool('preview_page_seo')}.`,
      publication:
        'Pages and module-owned records have draft/publication boundaries. Settings, navigation, redirects, and locale-message changes take effect immediately.',
      operationGovernance:
        'Each authenticated operation exposes a data classification and automation classification. human-confirmed means a workflow should obtain and record an appropriate human decision. High-impact commands (refunds, merges, anonymization, permanent deletions, legal-document publication) also require operatorAttested: true, which you may set only when the person you act for has explicitly authorised that exact action; the server cannot verify it, and the credential scope remains the control. human-only operations are absent from API and MCP discovery.',
      navigation:
        'Pages and navigation are separate resources. Creating or publishing a page never places it in a menu; add a localized navigation item explicitly after selecting one of the implementation-declared menu areas.',
      mediaDiscovery:
        'Local assets can be listed and inspected with usage data. Openverse search and import are available through dedicated media tools; imported assets retain source and attribution metadata.',
      ...contribution.model
    },
    endpoints: {
      ...mountedEndpoints(registry, additionalMountedOperationIds),
      ...contribution.endpoints
    },
    concurrency:
      'Send lockVersion on updates. Source and target metadata are committed atomically; a stale page or page-pair version receives HTTP 409.',
    idempotency:
      'Every mutation requires an idempotency key. Keys are scoped to the credential and retained for 24 hours. REST uses Idempotency-Key; MCP write tools include idempotencyKey.',
    authentication: `Interactive MCP clients should use OAuth 2.1 authorization code with PKCE and dynamic client registration. Scoped app passwords remain available for unattended services; ${siteDefinition.agent.appPasswordHeader} is accepted when an upstream HTTP Basic challenge occupies Authorization.`,
    navigationAreas: siteNavigationAreas(siteDefinition),
    editableSurfaces: registry.cmsRegistry.editableSurfaces.map((surface) => ({
      id: surface.id,
      moduleId: surface.moduleId,
      schemaVersion: surface.schemaVersion,
      label: surface.label,
      appliesTo: surface.appliesTo,
      fields: surface.fields.map((field) => ({
        path: field.path,
        kind: field.kind,
        localization: field.localization,
        capabilities: field.capabilities,
        permissions: field.permissions,
        ...(field.kind === 'reference' ? { targets: field.targets } : {}),
        ...(field.kind === 'collection'
          ? {
              itemLabel: field.itemLabel,
              minimumItems: field.minItems ?? null,
              maximumItems: field.maxItems ?? null,
              fields: field.fields.map((itemField) => ({
                path: itemField.path,
                kind: itemField.kind,
                localization: itemField.localization,
                capabilities: itemField.capabilities,
                permissions: itemField.permissions,
                ...(itemField.kind === 'reference'
                  ? { targets: itemField.targets }
                  : {})
              }))
            }
          : {})
      })),
      translationGuidance: surface.translationGuidance ?? null,
      agentGuidance: surface.agentGuidance ?? null
    })),
    pageEditorProfiles: registry.cmsRegistry.pageEditorProfiles.map(
      (profile) => ({
        id: profile.id,
        moduleId: profile.moduleId,
        label: profile.label,
        description: profile.description,
        appliesTo: profile.appliesTo,
        fields: profile.fields,
        agentGuidance: profile.agentGuidance ?? null
      })
    ),
    brandProfile: siteBrandProfileDefinition(siteDefinition),
    theme: siteThemeDefinition(siteDefinition),
    siteSeo: siteSeoDefinition(siteDefinition),
    operations: operationCapabilityCatalog(siteDefinition, registry),
    workflows: {
      draftPage: [
        'Read the page and preserve its lockVersion and every block id.',
        'Validate the proposed page mutation.',
        'Save with a fresh idempotency key.',
        'Publish only after explicit user approval.'
      ],
      structuredSurface: [
        `Use ${tool('list_editable_surfaces')} to inspect declared value, visibility, order, and count controls.`,
        `Read the page-owned surface with ${tool('get_editable_surface')} and preserve its lockVersion, schemaVersion, and stable collection item IDs.`,
        `Validate only the proposed surface with ${tool('validate_editable_surface')}.`,
        `Save the draft with ${tool('update_editable_surface')} and a fresh idempotency key; publishing remains a separate page operation.`
      ],
      translationReview: [
        `Filter ${tool('list_pages')} by translationStatus to find missing, needs_review, or outdated work.`,
        `Read the source and target plus ${tool('translation_status')}.`,
        'Update translated fields and block statuses without changing source relationships.',
        'Validate and follow the configured review policy. Publishing still requires explicit user approval.'
      ],
      immediateLive: [
        'Read the current resource and explain that the change has no draft stage.',
        'Show the intended visible change and obtain explicit user approval.',
        'Write once with the current lockVersion and a fresh idempotency key.',
        'Read back the result.'
      ],
      openverseMedia: [
        'Search Openverse and present creator, licence, attribution, and source.',
        'Import the user-selected result.',
        'Add localized alternative text.',
        'Use the local media ID in content or a configured module.'
      ],
      presentationSettings: [
        `Read the current brand, theme, or site SEO resource and preserve its lockVersion.`,
        'Change only fields and tokens declared editable by the implementation.',
        'Validate theme values and present contrast warnings before saving.',
        'Use a fresh idempotency key, read back the result, and restore a reviewed theme revision if rollback is needed.'
      ],
      ...contribution.workflows
    },
    errorHandling: {
      conflict409:
        'Re-read the resource and compare the current state with the intended change. Do not blindly retry or replace the newer version.',
      validation422:
        'Read error.details, correct the proposed content, and run the relevant validation or readiness check again.',
      rateLimit429:
        'Respect the retry guidance and wait before repeating the same read; keep the same idempotency key only when retrying an identical write.',
      idempotencyConflict:
        'The key was already used for different input. Generate a new key only after confirming which operation should be performed.'
    }
  };
}

function topicGuides(
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry
): Record<
  SystemGuideTopic,
  {
    title: string;
    explanation: string;
    steps: string[];
  }
> {
  const tool = (operation: string) =>
    agentToolName(siteDefinition.agent, operation);
  return {
    overview: {
      title: `How the ${siteDefinition.name} website works`,
      explanation: `${siteDefinition.name} is a multilingual, frontend-first website. Editors normally work on the public page itself, while the API and MCP expose the same content services for an agent or unattended workflow.`,
      steps: [
        'Sign in, open the public page, and add ?edit=1 to enter persistent frontend editing mode.',
        'Pages in different languages are separate drafts joined by one page group.',
        'Saving changes only updates a draft. Publishing replaces the immutable public snapshot for that one language.',
        'An authorized agent can perform the same reads, edits, translation work, validation, and publishing through MCP without any UI action.'
      ]
    },
    editing: {
      title: 'Editing content',
      explanation:
        'The public page is the primary editing surface. Small fields and rich-text blocks can be edited in context, and the full editor remains available for detailed SEO or media work.',
      steps: [
        'Open the exact public-language URL in edit mode.',
        'Use page editing for one language or “Translate / review” for a source-and-target workspace.',
        'Draft autosave is serialized so newer typing is saved after an in-flight request; leaving with unsaved work shows a warning.',
        'Through MCP, read the resource and lockVersion, validate a proposed mutation, save with an idempotency key, and read back the result.'
      ]
    },
    translations: {
      title: 'Translation workflow',
      explanation:
        'A translation stays linked to its primary-language source at field and block level. Source changes mark affected translations outdated, while review status remains guidance unless the configured policy makes it a publishing requirement.',
      steps: [
        'Create the target from the primary source; copied fields and blocks start as needing translation or review.',
        `Translate in the paired frontend workspace or with ${tool('update_page')} while preserving stable block IDs and source relationships.`,
        'Mark individual units reviewed when appropriate. A source edit later marks only the affected relationships outdated.',
        `Use ${tool('translation_status')} to see the current policy, warnings, and whether publication needs an acknowledgement or completed review.`,
        'An authorized agent can complete this entire translation and publication workflow through MCP without opening the CMS UI.'
      ]
    },
    publishing: {
      title: 'Publishing and review',
      explanation: `Publishing is explicit and language-specific. The active review policy is open, advisory, or required; it applies consistently in the frontend, REST API, MCP, and managed translations${registry.has('news.article.schedule') ? ', including article scheduling' : ''}.`,
      steps: [
        'Open: review warnings remain visible but never block publishing.',
        'Advisory: incomplete review asks for one “publish anyway” acknowledgement; MCP sends reviewDecision: "publish_anyway".',
        'Required: every page translation unit, or the linked module translation, must be reviewed before publication.',
        'Publishing through MCP requires content:publish scope and explicit user approval, but it never requires a UI action.'
      ]
    },
    maintenance: {
      title: 'Maintaining the website through MCP',
      explanation:
        'An administrator agent can inspect health, queues, audit history, links, users, media, locales, redirects, navigation, and site configuration without shell access.',
      steps: [
        `Start with ${tool('get_maintenance_status')} and ${tool('list_failed_jobs')}.`,
        `Use ${tool('audit_content_links')} for malformed or unresolved internal links; external URLs are inventoried without unsafe server-side fetching.`,
        `Use ${tool('list_audit_events')} to explain recent changes and identify the actor, surface, entity, and time.`,
        `A failed background job can be re-queued with ${tool('retry_failed_job')} after reading its current updatedAt value and receiving approval.`,
        `After an upgrade, run ${tool('repair_page_media_usages')} as a dry run, report its counts and any missing media, and run it with dryRun false after approval so media shown only by a live page stays protected.`
      ]
    },
    troubleshooting: {
      title: 'Troubleshooting edits and automation',
      explanation:
        'Most write failures are deliberate safety checks: stale lock versions, validation errors, scope limits, or idempotency conflicts.',
      steps: [
        '409 means another editor changed the resource: re-read, compare, merge deliberately, and use the new lockVersion.',
        '422 means content or review validation blocked publication: show the details and correct them or request an advisory acknowledgement.',
        '401/403 means authentication or scope is insufficient; do not work around it with a different mutation surface.',
        'A replayed idempotent result is success for the original identical request, not permission to reuse the key for different input.'
      ]
    }
  };
}

export async function getAgentCapabilities(
  siteDefinition: SiteDefinition,
  registry: ServerOperationRegistry,
  topic: SystemGuideTopic = 'overview',
  audience: SystemGuideAudience = 'agent',
  contribution: AgentCapabilityContribution = {},
  additionalMountedOperationIds: readonly string[] = []
) {
  const [locales, configuration] = await Promise.all([
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration()
  ]);
  const guide = topicGuides(siteDefinition, registry)[topic];
  return {
    ...baseCapabilities(
      siteDefinition,
      registry,
      contribution,
      additionalMountedOperationIds
    ),
    requestedGuide: {
      topic,
      audience,
      ...guide,
      currentReviewPolicy: configuration.translationReviewPolicy
    },
    primaryLocale: configuration.primaryLocale,
    translationReview: {
      policy: configuration.translationReviewPolicy,
      policies: {
        open: 'Warnings are informational and never block publication.',
        advisory:
          'Warnings require an explicit publish-anyway acknowledgement.',
        required: 'Every translation unit must be reviewed before publication.'
      },
      uiAndMcpParity: true,
      uiRequiredForPublishing: false
    },
    locales: locales.map(
      ({
        code,
        englishName,
        nativeName,
        direction,
        ogLocale,
        status,
        sortOrder
      }) => ({
        code,
        englishName,
        nativeName,
        direction,
        ogLocale,
        status,
        sortOrder
      })
    )
  };
}
