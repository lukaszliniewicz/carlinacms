import {
  createCmsMcpHandler,
  type CmsMcpApplication
} from '@carlinacms/agent/mcp-server';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { localizedPath } from '@carlinacms/sveltekit/seo';
import { isDataBlock } from '@carlinacms/core/data-blocks';
import { northstarCmsRegistry } from '../registry';
import { northstarApplicationRuntime } from './application-runtime';
import { getOperationRegistry } from './operations';

export const northstarMcpApplication: CmsMcpApplication = {
  operationRegistry: getOperationRegistry(),
  agentGuidance: [
    'Northstar is a compact product site.',
    'The feature grid layout is site-owned. Manage its registered northstar.feature-cards surface without replacing the layout; preserve the legacy managed marker when an older page still contains it.'
  ],
  blocks: northstarCmsRegistry.blocks.filter(
    (block) => block.managed || isDataBlock(block)
  ),
  maintenance: {
    additionalPublicPaths() {
      return northstarApplicationRuntime.publicPaths();
    },
    async resolvePagePath(page) {
      return localizedPath(page as any);
    }
  }
};

export function createNorthstarCmsMcpHandler(siteDefinition: SiteDefinition) {
  return createCmsMcpHandler(siteDefinition, northstarMcpApplication);
}
