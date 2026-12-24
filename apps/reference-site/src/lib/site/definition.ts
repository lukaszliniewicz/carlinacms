import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { defaultBrandProfileDefinition } from '@carlinacms/core/brand';
import { defaultSiteSeoDefinition } from '@carlinacms/core/site-seo';
import { createBaseThemeDefinition } from '@carlinacms/core/theme';
import { createHuePalette } from '@carlinacms/core/theme-palette';

export const northstarSiteDefinition = {
  id: 'northstar',
  name: 'Northstar',
  organization: {
    name: 'Northstar Labs',
    countryCode: 'PL',
    logo: {
      path: '/mark.svg',
      width: 128,
      height: 128
    },
    contactType: 'product support'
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
        code: 'de',
        englishName: 'German',
        nativeName: 'Deutsch',
        direction: 'ltr',
        ogLocale: 'de_DE',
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
        description: 'Northstar header links.'
      },
      {
        id: 'footer',
        label: 'Footer menu',
        description: 'Northstar footer links.'
      }
    ]
  },
  brand: defaultBrandProfileDefinition,
  theme: createBaseThemeDefinition({
    siteId: 'northstar',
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
      'shape.radius-medium'
    ],
    defaults: createHuePalette(165)
  }),
  seo: defaultSiteSeoDefinition,
  agent: {
    serverName: 'Northstar CMS',
    apiName: 'Northstar Content API',
    toolPrefix: 'northstar',
    resourceScheme: 'northstar',
    appPasswordHeader: 'X-Northstar-App-Password'
  },
  auth: {
    cookiePrefix: 'northstar',
    editModeCookie: 'northstar_edit_mode'
  },
  mail: {
    defaultFrom: 'editor@northstar.local'
  }
} as const satisfies SiteDefinition;
