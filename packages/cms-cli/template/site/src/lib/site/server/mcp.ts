import {
  createCmsMcpHandler,
  type CmsMcpApplication
} from '@carlinacms/agent/mcp-server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { localizedPath } from '@carlinacms/sveltekit/seo';
import { siteCmsRegistry } from '../registry';
import { applicationRuntime } from './application-runtime';
import { getOperationRegistry } from './operations';

export const mcpApplication: CmsMcpApplication = {
  operationRegistry: getOperationRegistry(),
  agentGuidance: [
    '__SITE_NAME__ is a code-first CarlinaCMS installation.',
    'Preserve site-owned presentation and use registered editable-surface or page operations for content changes.'
  ],
  blocks: siteCmsRegistry.blocks.filter((block) => block.managed),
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
