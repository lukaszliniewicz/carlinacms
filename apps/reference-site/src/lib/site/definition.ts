import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { defaultBrandProfileDefinition } from '@carlinacms/core/brand';
import { defaultSiteSeoDefinition } from '@carlinacms/core/site-seo';
import { createBaseThemeDefinition } from '@carlinacms/core/theme';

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
    defaults: {
      'color.background': {
        light: '#f3f1e8',
        dark: '#102a2a'
      },
      'color.surface': {
        light: '#fffdf6',
        dark: '#183c3a'
      },
      'color.text': {
        light: '#102a2a',
        dark: '#f3f1e8'
      },
      'color.muted-text': {
        light: '#536866',
        dark: '#c8d0c6'
      },
      'color.border': {
        light: '#c8d0c6',
        dark: '#536866'
      },
      'color.primary': {
        light: '#167b70',
        dark: '#86ddd2'
      },
      'color.primary-contrast': {
        light: '#ffffff',
        dark: '#102a2a'
      },
      'color.accent': {
        light: '#d8ff70',
        dark: '#d8ff70'
      },
      'color.focus': {
        light: '#167b70',
        dark: '#86ddd2'
      },
      'shape.radius-medium': { shared: 1.25 }
    }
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
