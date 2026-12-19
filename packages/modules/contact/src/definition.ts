import type { CmsModule } from '@carlinacms/core/cms-registry';
import {
  contactLocaleMessageKeys,
  defaultContactLocaleMessages
} from './messages';
import { contactSettingsKeys } from './settings';

export const contactCmsModule = {
  id: 'contact',
  label: 'Contact',
  version: '1.0.0',
  engineVersion: '^0.11.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contentTypes: [
    {
      id: 'contact',
      moduleId: 'contact',
      label: 'Contact page',
      localized: true,
      seoContributionId: 'contact.seo.structured-data'
    }
  ],
  messageNamespaces: [
    {
      id: 'contact.ui',
      moduleId: 'contact',
      keys: contactLocaleMessageKeys,
      defaultMessages: defaultContactLocaleMessages
    }
  ],
  contributions: [
    {
      id: 'contact.configuration',
      moduleId: 'contact',
      kind: 'configuration',
      description:
        'Localized public contact details and message-form presentation.',
      settingKeys: contactSettingsKeys
    },
    {
      id: 'contact.route.form',
      moduleId: 'contact',
      kind: 'public-route',
      description:
        'Spam-protected contact action mounted explicitly by the site.',
      methods: ['POST']
    },
    {
      id: 'contact.seo.structured-data',
      moduleId: 'contact',
      kind: 'seo',
      description:
        'ContactPage and localized organization contact structured data.'
    },
    {
      id: 'contact.locale.readiness',
      moduleId: 'contact',
      kind: 'locale-readiness',
      description: 'Required localized contact details and message-form copy.'
    }
  ]
} as const satisfies CmsModule;
