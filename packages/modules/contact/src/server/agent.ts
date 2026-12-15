import {
  agentToolName,
  type SiteDefinition
} from '@carlinacms/core/site-definition';
import type { AgentCapabilityContribution } from '@carlinacms/agent/capabilities';

export const contactAgentGuidance = [
  'When a user asks to update contact-page information, use the localized site-settings tools rather than editing the page body; those shared fields also feed the footer and structured SEO data.'
] as const;

export function contactAgentCapabilityContribution(
  siteDefinition: SiteDefinition
): AgentCapabilityContribution {
  const tool = (operation: string) =>
    agentToolName(siteDefinition.agent, operation);
  return {
    model: {
      contact:
        'The contact highlight and spam-protected message form are route-level features configured through localized site settings, not portable rich-text blocks. Public contact fields are also reused by the footer and structured SEO data.'
    },
    workflows: {
      contactPage: [
        'Treat “contact page info”, address, public telephone, public email, and contact-form wording as localized site settings, not page body blocks.',
        `Read ${tool('get_site_settings')} for the requested locale.`,
        'Explain that public contact fields can also change the footer and structured SEO data; CONTACT_TO may independently override form delivery.',
        'Show the exact localized changes and obtain approval because settings are immediate-live.',
        `Call ${tool('update_site_settings')} with only the intended fields, current lockVersion, and a fresh idempotency key, then read back the settings.`
      ]
    }
  };
}
