import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, jwt, twoFactor } from 'better-auth/plugins';
import { adminAc, userAc } from 'better-auth/plugins/admin/access';
import { oauthProvider } from '@better-auth/oauth-provider';
import { db } from './db/index';
import {
  API_SCOPES,
  DEFAULT_AGENT_SCOPES,
  SHORT_LIVED_API_SCOPE_EXPIRATIONS
} from './api/scopes';
import { agentResourceAudiences } from './oauth-resource-config';
import type { SiteDefinition } from '@carlinacms/core/site-definition';

export function createCmsSchemaAuth(siteDefinition: SiteDefinition) {
  if (!db) {
    throw new Error(
      'DATABASE_URL is required while generating the authentication schema.'
    );
  }

  return betterAuth({
    appName: siteDefinition.name,
    baseURL:
      process.env.ORIGIN ??
      process.env.PUBLIC_SITE_URL ??
      'http://127.0.0.1:5173',
    secret:
      process.env.BETTER_AUTH_SECRET ??
      'schema-generation-only-secret-change-me',
    database: drizzleAdapter(db, { provider: 'mysql' }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12
    },
    plugins: [
      admin({
        defaultRole: 'editor',
        adminRoles: ['admin'],
        // Keep in step with server/auth.ts so schema generation sees the
        // same three staff roles. Only `admin` carries admin permissions.
        roles: { admin: adminAc, publisher: userAc, editor: userAc }
      }),
      twoFactor({ issuer: siteDefinition.name }),
      jwt({
        jwt: {
          issuer: `${process.env.ORIGIN ?? process.env.PUBLIC_SITE_URL ?? 'http://127.0.0.1:5173'}/api/auth`
        }
      }),
      oauthProvider({
        loginPage: '/admin/login',
        consentPage: '/admin/oauth/consent',
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        allowPublicClientPrelogin: true,
        // Keep in step with server/auth.ts: the generated schema must see the
        // same provider configuration the runtime uses.
        resources: agentResourceAudiences(),
        clientRegistrationDefaultResources: agentResourceAudiences(),
        clientRegistrationAllowedResources: agentResourceAudiences(),
        enforcePerClientResources: false,
        // 1.7 treats a registration without `application_type` as a web client,
        // which may not use a loopback http redirect. Local agents register one
        // and omit the field, so let the provider infer native from the URI.
        clientRegistrationDefaultApplicationType: 'infer',
        scopes: [...API_SCOPES, 'offline_access'],
        advertisedMetadata: {
          scopes_supported: [...API_SCOPES, 'offline_access']
        },
        clientRegistrationDefaultScopes: DEFAULT_AGENT_SCOPES,
        clientRegistrationAllowedScopes: [...API_SCOPES, 'offline_access'],
        scopeExpirations: { ...SHORT_LIVED_API_SCOPE_EXPIRATIONS }
      })
    ]
  });
}
