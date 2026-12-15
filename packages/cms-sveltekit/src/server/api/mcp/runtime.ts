import type {
  ApiCredential,
  ApiScope
} from '@carlinacms/sveltekit/server/api/auth';
import {
  runIdempotentOperation,
  stableJson
} from '@carlinacms/sveltekit/server/api/auth';
import type { ToolEnvelope } from '@carlinacms/sveltekit/server/api/contracts';
import {
  paletteBlockAuthoringGuide,
  paletteBlockTemplate,
  paletteElements,
  registeredBlockAuthoringGuide,
  type DynamicBlockDefinition
} from '@carlinacms/sveltekit/editor/block-catalog';
import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import { invalidateServerCache } from '@carlinacms/sveltekit/server/server-cache';

export function agentInstructions(
  siteDefinition: SiteDefinition,
  additionalGuidance: readonly string[] = []
) {
  const explainSystem = agentToolName(siteDefinition.agent, 'explain_system');
  const guidance = additionalGuidance.length
    ? ` ${additionalGuidance.join(' ')}`
    : '';
  return `Use plain language and choose the narrowest tool for the user’s goal. If the user asks how the site or workflow works, call ${explainSystem} with the relevant topic and audience, then explain the returned guide conversationally. Read resources before changing them and preserve lockVersion and stable block IDs.${guidance} Validate page content before saving. Publishing, unpublishing, deletion, failed-job retries, and immediately public site-setting changes require explicit user approval. The configured translation-review policy applies equally to UI and MCP; advisory publication can use reviewDecision "publish_anyway", while required review cannot be bypassed. Every write requires a fresh idempotency key; keys are retained for 24 hours. Paginate large lists.`;
}

export {
  readableAnnotations,
  additiveAnnotations,
  updateAnnotations,
  publishAnnotations,
  externalReadableAnnotations,
  externalAdditiveAnnotations,
  success,
  failure,
  toolResult,
  messageFrom
} from './tool-result';
import { failure, toolResult } from './tool-result';

export function blockCatalog(
  locale: Parameters<typeof paletteBlockTemplate>[1],
  toolName: (operation: string) => string,
  dynamicBlocks: DynamicBlockDefinition[] = []
) {
  const localizedBlocks = dynamicBlocks.map((block) => ({
    ...block,
    label: block.labels?.[locale] ?? block.label
  }));
  return paletteElements(localizedBlocks).map((block, index) => {
    const registered = block.managedKind
      ? localizedBlocks.find(
          (candidate) => candidate.kind === block.managedKind
        )
      : undefined;
    return {
      ...block,
      example: paletteBlockTemplate(
        block.kind,
        locale,
        'Example',
        `example-block-${index + 1}`,
        localizedBlocks
      ),
      authoring: registered?.authoring
        ? registeredBlockAuthoringGuide(registered.authoring, toolName)
        : paletteBlockAuthoringGuide(block.kind, toolName)
    };
  });
}

export function hasScope(credential: ApiCredential, scope: ApiScope) {
  return credential.scopes.includes(scope);
}

export function actor(credential: ApiCredential) {
  return {
    userId: credential.userId,
    apiKeyId: credential.id,
    canPublish: credential.scopes.includes('content:publish'),
    isAdmin: credential.isAdmin,
    ipAddress: credential.ipAddress,
    surface: 'mcp' as const
  };
}

export async function idempotentTool(
  credential: ApiCredential,
  operation: string,
  input: { idempotencyKey: string } & Record<string, unknown>,
  perform: () => Promise<{ status: number; body: ToolEnvelope }>
) {
  const stored = await runIdempotentOperation(
    credential,
    input.idempotencyKey,
    `${operation}\n${stableJson(input)}`,
    perform
  );
  if (!stored.ok)
    return toolResult(
      failure(stored.status, stored.message, undefined, stored.code)
    );
  if (!stored.replayed && stored.status < 400) invalidateServerCache();
  const body = stored.replayed
    ? { ...stored.body, meta: { ...stored.body.meta, replayed: true } }
    : stored.body;
  return toolResult(body);
}
