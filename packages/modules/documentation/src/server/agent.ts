import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { AgentCapabilityContribution } from '@carlinacms/agent/capabilities';

export function documentationAgentCapabilityContribution(
  siteDefinition: SiteDefinition
): AgentCapabilityContribution {
  const tool = (operation: string) =>
    agentToolName(siteDefinition.agent, operation);
  return {
    model: {
      documentation:
        'Documentation nodes share one language-independent hierarchy. Each locale owns its title, slug, body, SEO, review state, and publication; a missing translated ancestor makes that localized branch unavailable rather than falling back to another language.',
      documentationMedia:
        'Documentation figures and galleries use the shared media library. Upload screenshots or browser-compatible MP4/WebM videos with the general media tools, add localized accessible text and a focal point, then reference the local asset from the page body. Video also requires a localized WebVTT captions asset.',
      documentationDiagrams:
        'Mermaid diagrams are source-first rich-text blocks. Store the editable Mermaid definition, localized accessible title and description, optional caption, and a stable block ID; never store generated SVG or Mermaid configuration directives.'
    },
    endpoints: {
      documentation: '/api/v1/documentation',
      documentationPage: '/api/v1/documentation/{pageGroupId}',
      documentationSearch: '/api/v1/documentation/search',
      documentationConfiguration: '/api/v1/documentation/configuration'
    },
    workflows: {
      documentationAuthoring: [
        `Inspect the current localized hierarchy with ${tool('list_documentation')} and read the intended parent before creating or moving a page.`,
        `For a screenshot or video, call ${tool('upload_media')}, then ${tool('update_media')} with accurate localized alternative text or an accessible label and focal position. For video, upload and attach a localized WebVTT captions file as well.`,
        `Create a private source draft with ${tool('add_documentation')}; author its body with the normal page tools while preserving stable block IDs.`,
        'Use one metadata H1 and ordered H2/H3 body headings. Prefer task-oriented titles, prerequisites, expected outcomes, semantic lists and tables, captions, and descriptive links.',
        'Use a Mermaid block for relationships or processes that benefit from a diagram. Validate its syntax and include localized title, description, caption, and visible node labels.',
        'Create localized variants with the normal translation operation. Review source and target side by side; translate every ancestor needed by the target route.',
        'Validate content, media, links, hierarchy, and translation readiness. Publishing remains a separate operation and requires explicit user approval.'
      ]
    }
  };
}
