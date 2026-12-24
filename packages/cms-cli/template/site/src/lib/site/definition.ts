import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { defaultBrandProfileDefinition } from '@carlinacms/core/brand';
import { defaultSiteSeoDefinition } from '@carlinacms/core/site-seo';
import { createBaseThemeDefinition } from '@carlinacms/core/theme';
import { createHuePalette } from '@carlinacms/core/theme-palette';

export const siteDefinition = {
  id: '__SITE_ID__',
  name: '__SITE_NAME__',
  organization: {
    name: '__SITE_NAME__',
    countryCode: '__SITE_COUNTRY_CODE__',
    logo: {
      path: '/mark.svg',
      width: 64,
      height: 64
    },
    contactType: 'website enquiry'
  },
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 0
      },
      {
        code: 'pl',
        englishName: 'Polish',
        nativeName: 'Polski',
        direction: 'ltr',
        ogLocale: 'pl_PL',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  navigation: {
    areas: [
      {
        id: 'primary',
        label: 'Main menu',
        description: 'Links displayed in the site header.'
      },
      {
        id: 'footer',
        label: 'Footer menu',
        description: 'Links displayed in the site footer.'
      }
    ]
  },
  brand: defaultBrandProfileDefinition,
  theme: createBaseThemeDefinition({
    siteId: '__SITE_ID__',
    include: [
      'color.background',
      'color.surface',
      'color.text',
      'color.muted-text',
      'color.border',
      'color.primary',
      'color.primary-contrast',
      'color.accent',
      'color.accent-contrast',
      'color.focus',
      'color.danger',
      'typography.body-font',
      'typography.heading-font',
      'typography.base-size',
      'typography.line-height',
      'typography.heading-weight',
      'typography.scale',
      'shape.border-width',
      'shape.radius-medium'
    ],
    fontStacks: [
      {
        id: 'source-sans',
        label: 'Source Sans 3',
        stack: '"Source Sans 3 Variable", ui-sans-serif, system-ui, sans-serif'
      },
      {
        id: 'system-serif',
        label: 'System serif',
        stack: 'ui-serif, Georgia, "Times New Roman", serif'
      }
    ],
    defaults: {
      // One hue makes the whole palette, light and dark: 25 is red, 95 yellow,
      // 145 green, 258 blue. Any colour can still be set on its own below it.
      ...createHuePalette(258),
      'typography.body-font': { shared: 'source-sans' },
      'typography.heading-font': { shared: 'source-sans' },
      'typography.base-size': { shared: 1.175 }
    }
  }),
  seo: defaultSiteSeoDefinition,
  agent: {
    serverName: '__SITE_NAME__ CMS',
    apiName: '__SITE_NAME__ Content API',
    toolPrefix: '__SITE_ID__',
    resourceScheme: '__SITE_ID__',
    appPasswordHeader: 'X-__SITE_ID__-App-Password'
  },
  auth: {
    cookiePrefix: '__SITE_ID__',
    editModeCookie: '__SITE_ID___edit_mode'
  },
  mail: {
    defaultFrom: '__SITE_MAIL_FROM__'
  }
} as const satisfies SiteDefinition;
