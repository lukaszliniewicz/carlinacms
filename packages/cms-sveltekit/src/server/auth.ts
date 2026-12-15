import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, jwt, twoFactor } from 'better-auth/plugins';
import { adminAc, userAc } from 'better-auth/plugins/admin/access';
import { oauthProvider } from '@better-auth/oauth-provider';
import { db } from '@carlinacms/sveltekit/server/db';
import * as authSchema from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { createSmtpMailDelivery } from '@carlinacms/sveltekit/server/mail';
import {
  API_SCOPES,
  DEFAULT_AGENT_SCOPES
} from '@carlinacms/sveltekit/server/api/scopes';
import { mcpValidAudiences } from '@carlinacms/sveltekit/server/api/mcp-config';
import { resolveCmsAuthSecretConfiguration } from '@carlinacms/sveltekit/server/auth-secrets';
import { randomBytes } from 'node:crypto';
import type { SiteDefinition } from '@carlinacms/core/site-definition';

const nonRuntimeSecret = randomBytes(32).toString('base64url');

export function createCmsAuth(siteDefinition: SiteDefinition) {
  const memoryDb: Record<string, unknown[]> = {};
  const secretConfiguration = resolveCmsAuthSecretConfiguration(
    process.env,
    // SvelteKit imports the auth graph while analysing a production build,
    // before deployment-only environment variables are available. Runtime
    // requests remain gated by validateRuntimeConfiguration().
    nonRuntimeSecret
  );
  const mailDelivery = createSmtpMailDelivery(siteDefinition.mail.defaultFrom);

  return betterAuth({
    appName: siteDefinition.name,
    baseURL:
      process.env.ORIGIN ??
      process.env.PUBLIC_SITE_URL ??
      'http://127.0.0.1:5173',
    ...(secretConfiguration.legacySecret
      ? { secret: secretConfiguration.legacySecret }
      : {}),
    ...(secretConfiguration.versionedSecrets
      ? { secrets: [...secretConfiguration.versionedSecrets] }
      : {}),
    database: db
      ? drizzleAdapter(db, { provider: 'mysql', schema: authSchema })
      : memoryAdapter(memoryDb),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await mailDelivery.send({
          to: user.email,
          subject: `Reset your ${siteDefinition.name} editor password`,
          text: `A password reset was requested for your ${siteDefinition.name} editor account.\n\n${url}\n\nIf you did not request this, you can ignore this message.`
        });
      }
    },
    advanced: {
      cookiePrefix: siteDefinition.auth.cookiePrefix,
      useSecureCookies: (process.env.ORIGIN ?? '').startsWith('https://'),
      ipAddress: {
        // The hosting proxy overwrites this single-value header at the public
        // Nginx boundary.
        ipAddressHeaders: ['x-real-ip']
      }
    },
    plugins: [
      admin({
        defaultRole: 'editor',
        adminRoles: ['admin'],
        // Declaring our three staff roles makes 'publisher' a valid role for
        // Better Auth's typed setRole/createUser surface and its runtime
        // role check. Only `admin` carries admin-plugin permissions;
        // publisher and editor share the empty user role there. CarlinaCMS
        // publish rights are enforced by its own operation registry. No
        // custom `ac` is passed: the plugin's server permission checks read
        // each role's own statements and fall back to the default statements.
        roles: { admin: adminAc, publisher: userAc, editor: userAc }
      }),
      twoFactor({ issuer: siteDefinition.name }),
      jwt({
        // CarlinaCMS uses the OAuth provider for service tokens. Ordinary
        // editor-session reads must not require an OAuth signing operation.
        disableSettingJwtHeader: true,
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
        validAudiences: mcpValidAudiences(),
        scopes: [...API_SCOPES, 'offline_access'],
        advertisedMetadata: {
          scopes_supported: [...API_SCOPES, 'offline_access']
        },
        clientRegistrationDefaultScopes: DEFAULT_AGENT_SCOPES,
        clientRegistrationAllowedScopes: [...API_SCOPES, 'offline_access'],
        scopeExpirations: {
          'content:publish': '15m',
          'users:write': '15m',
          'crm:read': '15m',
          'crm:write': '15m',
          'crm:privacy': '15m'
        },
        silenceWarnings: { oauthAuthServerConfig: true }
      })
    ]
  });
}

export type Auth = ReturnType<typeof createCmsAuth>;
