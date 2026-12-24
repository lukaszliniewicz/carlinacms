import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { defaultBrandProfileDefinition } from '@carlinacms/core/brand';
import { defaultSiteSeoDefinition } from '@carlinacms/core/site-seo';
import { createBaseThemeDefinition } from '@carlinacms/core/theme';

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
      'color.text',
      'color.muted-text',
      'color.border',
      'color.primary',
      'color.primary-contrast',
      'color.accent',
      'color.danger',
      'typography.body-font',
      'typography.heading-font'
    ],
    defaults: {
      'color.background': {
        light: '#f4f2e9',
        dark: '#18312d'
      },
      'color.text': {
        light: '#18312d',
        dark: '#f9f7ef'
      },
      'color.muted-text': {
        light: '#4d625e',
        dark: '#b9c9c2'
      },
      'color.border': {
        light: '#c6cfc6',
        dark: '#4a645e'
      },
      'color.primary': {
        light: '#315f53',
        dark: '#a9c6a8'
      },
      'color.primary-contrast': {
        light: '#ffffff',
        dark: '#18312d'
      },
      'color.accent': {
        light: '#a9c6a8',
        dark: '#d7e7d2'
      }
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
