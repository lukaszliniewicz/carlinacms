import {
  createCmsMcpHandler,
  type CmsMcpApplication
} from '@carlinacms/agent/mcp-server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { localizedPath } from '@carlinacms/sveltekit/seo';
import { siteCmsRegistry } from '../registry';
import { applicationRuntime } from './application-runtime';
import { siteComposition } from './composition';
import { getOperationRegistry } from './operations';

export const mcpApplication: CmsMcpApplication = {
  operationRegistry: getOperationRegistry(),
  agentGuidance: [
    '__SITE_NAME__ is a code-first CarlinaCMS installation.',
    'Preserve site-owned presentation and use registered editable-surface or page operations for content changes.'
  ],
  blocks: siteCmsRegistry.blocks.filter((block) => block.managed),
  // The selected modules' tools: each is offered only to a credential that
  // holds its operation's role and scopes, and no preset grants module scopes.
  registerModuleOperations(server, credential, definition, registry, phase) {
    if (phase === 'domain')
      siteComposition.registerMcpOperations(
        server,
        credential,
        definition,
        registry
      );
  },
  maintenance: {
    additionalPublicPaths() {
      return applicationRuntime.publicPaths();
    },
    async resolvePagePath(page) {
      return localizedPath(page as any);
    }
  }
};

export function createSiteMcpHandler(definition: SiteDefinition) {
  return createCmsMcpHandler(definition, mcpApplication);
}
