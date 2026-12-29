import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { is } from 'drizzle-orm';
import { MySqlTable } from 'drizzle-orm/mysql-core';
import { admin, jwt, twoFactor } from 'better-auth/plugins';
import { adminAc, userAc } from 'better-auth/plugins/admin/access';
import { oauthProvider } from '@better-auth/oauth-provider';
import { db } from '@carlinacms/sveltekit/server/db';
import * as authSchema from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { createSmtpMailDelivery } from '@carlinacms/sveltekit/server/mail';
import {
  API_SCOPES,
  SHORT_LIVED_API_SCOPE_EXPIRATIONS
} from '@carlinacms/sveltekit/server/api/scopes';
import { offerEveryOAuthScope } from '@carlinacms/sveltekit/server/api/oauth-scope-offer';
import { agentResourceAudiences } from '@carlinacms/sveltekit/server/oauth-resource-config';
import { resolveCmsAuthSecretConfiguration } from '@carlinacms/sveltekit/server/auth-secrets';
import { randomBytes } from 'node:crypto';
import type { SiteDefinition } from '@carlinacms/core/site-definition';

const nonRuntimeSecret = randomBytes(32).toString('base64url');

// Better Auth's memory adapter creates a model's array on its first insert but
// throws when it reads a model it has not seen. The OAuth provider reads
// `oauthResource` at startup to seed the agent resource, so every build or test
// without a database logged that read as an error. Start every auth table empty.
function emptyMemoryAuthTables(): Record<string, unknown[]> {
  return Object.fromEntries(
    Object.entries(authSchema)
      .filter(([, value]) => is(value, MySqlTable))
      .map(([model]) => [model, []])
  );
}

export function createCmsAuth(siteDefinition: SiteDefinition) {
  const memoryDb = emptyMemoryAuthTables();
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
    hooks: { before: offerEveryOAuthScope },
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
        // Better Auth 1.7 replaces audiences with protected resources. The
        // agent endpoint is the only one, and every dynamically registered
        // client is linked to it: per-client resource enforcement rejects a
        // token request for a resource the client is not linked to.
        resources: agentResourceAudiences(),
        clientRegistrationDefaultResources: agentResourceAudiences(),
        clientRegistrationAllowedResources: agentResourceAudiences(),
        // Existing clients registered before 1.7 have no
        // `oauth_client_resource` row, and the resource identifier depends on
        // the deployment origin, so a site migration cannot link them. There
        // is one resource, and any enabled client may request it.
        enforcePerClientResources: false,
        // 1.7 treats a registration without `application_type` as a web client,
        // which may not use a loopback http redirect. Local agents register one
        // and omit the field, so let the provider infer native from the URI.
        clientRegistrationDefaultApplicationType: 'infer',
        scopes: [...API_SCOPES, 'offline_access'],
        advertisedMetadata: {
          scopes_supported: [...API_SCOPES, 'offline_access']
        },
        // Any client may be granted any of these: the consent screen offers them
        // all and the person decides (see `offerEveryOAuthScope`).
        clientRegistrationAllowedScopes: [...API_SCOPES, 'offline_access'],
        scopeExpirations: { ...SHORT_LIVED_API_SCOPE_EXPIRATIONS }
      })
    ]
  });
}

export type Auth = ReturnType<typeof createCmsAuth>;
