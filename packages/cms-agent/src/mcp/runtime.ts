import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import {
  runIdempotentOperation,
  stableJson
} from '@carlinacms/sveltekit/server/api/auth';
import type { ToolEnvelope } from '@carlinacms/agent/mcp/tool-result';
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
  return `Use plain language and choose the narrowest tool for the user’s goal. If the user asks how the site or workflow works, call ${explainSystem} with the relevant topic and audience, then explain the returned guide conversationally. Read resources before changing them and preserve lockVersion and stable block IDs.${guidance} For data blocks, translate only the localized field values and keep shared fields and the stored JSON structure unchanged. Validate page content before saving. When a save is refused with page.markup_removal_unacknowledged, nothing was saved: tell the user which blocks would lose their layout, and send acknowledgeRemovedMarkup only after they accept that. When a result lists removedMarkup, tell the user what was removed. Publishing, unpublishing, deletion, failed-job retries, and immediately public site-setting changes require explicit user approval. The configured translation-review policy applies equally to UI and MCP; advisory publication can use reviewDecision "publish_anyway", while required review cannot be bypassed. Every write requires a fresh idempotency key; keys are retained for 24 hours. An error marked retryable can succeed when sent again. After idempotency_busy the first attempt is still running: wait and resend with the same idempotency key, which returns that attempt's answer. After busy, resend with the same idempotency key too: nothing was stored under it, but a write that commits on its own may already have landed, so read the target first; a conflict on the resend can be that attempt's own write. After any other retryable error, resend with a fresh idempotency key, after reading the target again if it changed elsewhere. Any other error is a refusal that repeats until something about the request or the site changes. A bare conflict code does not say which: read the target again, and resend only if its version moved. Paginate large lists.`;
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
  resultCode,
  toolResult,
  messageFrom
} from './tool-result';
import { failure, toolResult } from './tool-result';

export function blockCatalog(
  locale: Parameters<typeof paletteBlockTemplate>[1],
  toolName: (operation: string) => string,
  dynamicBlocks: DynamicBlockDefinition[] = [],
  options: {
    readonly pageKind?: string;
    readonly allowedBlocks?: readonly string[];
  } = {}
) {
  // The label is already in the requested language; the map stays out of
  // the catalogue.
  const localizedBlocks = dynamicBlocks.map(({ labels, ...block }) => ({
    ...block,
    label: labels?.[locale] || block.label
  }));
  return paletteElements(localizedBlocks).map((block, index) => {
    const registered = localizedBlocks.find((candidate) =>
      Array.isArray(candidate.fields)
        ? `data:${candidate.kind}` === block.kind
        : block.managedKind
          ? candidate.kind === block.managedKind
          : false
    );
    const fields = registered?.fields ?? block.contract?.fields;
    const isDataBlock = block.kind.startsWith('data:');
    return {
      ...block,
      ...(fields ? { fields } : {}),
      example: paletteBlockTemplate(
        block.kind,
        locale,
        'Example',
        `example-block-${index + 1}`,
        localizedBlocks
      ),
      ...(isDataBlock
        ? {
            translationGuidance: [
              block.contract?.translationGuidance,
              'Translate only the localized fields of a data block; keep shared fields and the JSON structure unchanged.'
            ]
              .filter(Boolean)
              .join(' ')
          }
        : {}),
      ...(options.pageKind !== undefined
        ? {
            allowedForPageKind:
              !options.allowedBlocks ||
              options.allowedBlocks.includes(block.blockKind)
          }
        : {}),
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
