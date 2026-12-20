import { relations } from 'drizzle-orm';
import {
  mysqlTable,
  varchar,
  text,
  timestamp,
  boolean,
  int,
  json,
  index,
  uniqueIndex
} from 'drizzle-orm/mysql-core';

export const user = mysqlTable('user', {
  id: varchar('id', { length: 36 }).primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at', { fsp: 3 }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { fsp: 3 })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  role: text('role'),
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires', { fsp: 3 }),
  twoFactorEnabled: boolean('two_factor_enabled').default(false)
});

export const session = mysqlTable(
  'session',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    expiresAt: timestamp('expires_at', { fsp: 3 }).notNull(),
    token: varchar('token', { length: 255 }).notNull().unique(),
    createdAt: timestamp('created_at', { fsp: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { fsp: 3 })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by')
  },
  (table) => [index('session_userId_idx').on(table.userId)]
);

export const account = mysqlTable(
  'account',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { fsp: 3 }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { fsp: 3 }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { fsp: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { fsp: 3 })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull()
  },
  (table) => [index('account_userId_idx').on(table.userId)]
);

export const verification = mysqlTable(
  'verification',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    identifier: varchar('identifier', { length: 255 }).notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { fsp: 3 }).notNull(),
    createdAt: timestamp('created_at', { fsp: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { fsp: 3 })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull()
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)]
);

export const twoFactor = mysqlTable(
  'two_factor',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    secret: varchar('secret', { length: 255 }).notNull(),
    backupCodes: text('backup_codes').notNull(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    verified: boolean('verified').default(true),
    failedVerificationCount: int('failed_verification_count').default(0),
    lockedUntil: timestamp('locked_until', { fsp: 3 })
  },
  (table) => [
    index('twoFactor_secret_idx').on(table.secret),
    index('twoFactor_userId_idx').on(table.userId)
  ]
);

export const jwks = mysqlTable('jwks', {
  id: varchar('id', { length: 36 }).primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: timestamp('created_at', { fsp: 3 }).notNull(),
  expiresAt: timestamp('expires_at', { fsp: 3 }),
  alg: text('alg'),
  crv: text('crv')
});

export const oauthClient = mysqlTable(
  'oauth_client',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    clientId: varchar('client_id', { length: 255 }).notNull().unique(),
    clientSecret: text('client_secret'),
    clientDiscoveryId: text('client_discovery_id'),
    disabled: boolean('disabled').default(false),
    skipConsent: boolean('skip_consent'),
    enableEndSession: boolean('enable_end_session'),
    subjectType: text('subject_type'),
    scopes: json('scopes'),
    clientCredentialsScopes: json('client_credentials_scopes').default([]),
    userId: varchar('user_id', { length: 36 }).references(() => user.id, {
      onDelete: 'cascade'
    }),
    createdAt: timestamp('created_at', { fsp: 3 }),
    updatedAt: timestamp('updated_at', { fsp: 3 }),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: json('contacts'),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: json('redirect_uris').notNull(),
    postLogoutRedirectUris: json('post_logout_redirect_uris'),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: boolean(
      'backchannel_logout_session_required'
    ),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    applicationType: text('application_type'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: json('grant_types'),
    responseTypes: json('response_types'),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
    referenceId: text('reference_id'),
    metadata: json('metadata')
  },
  (table) => [index('oauthClient_userId_idx').on(table.userId)]
);

export const oauthResource = mysqlTable('oauth_resource', {
  id: varchar('id', { length: 36 }).primaryKey(),
  identifier: varchar('identifier', { length: 255 }).notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: int('access_token_ttl'),
  refreshTokenTtl: int('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: json('allowed_scopes'),
  customClaims: json('custom_claims'),
  dpopBoundAccessTokensRequired: boolean(
    'dpop_bound_access_tokens_required'
  ).default(false),
  disabled: boolean('disabled').default(false),
  createdAt: timestamp('created_at', { fsp: 3 }),
  updatedAt: timestamp('updated_at', { fsp: 3 }),
  policyVersion: int('policy_version').default(1),
  metadata: json('metadata')
});

export const oauthClientResource = mysqlTable(
  'oauth_client_resource',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    clientId: varchar('client_id', { length: 191 })
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    resourceId: varchar('resource_id', { length: 191 })
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: 'cascade' }),
    metadata: json('metadata'),
    createdAt: timestamp('created_at', { fsp: 3 })
  },
  (table) => [
    uniqueIndex('oauthClientResource_clientId_resourceId_uidx').on(
      table.clientId,
      table.resourceId
    ),
    index('oauthClientResource_clientId_idx').on(table.clientId),
    index('oauthClientResource_resourceId_idx').on(table.resourceId)
  ]
);

export const oauthRefreshToken = mysqlTable(
  'oauth_refresh_token',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    token: varchar('token', { length: 255 }).notNull().unique(),
    clientId: varchar('client_id', { length: 255 })
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: varchar('session_id', { length: 36 }).references(
      () => session.id,
      { onDelete: 'set null' }
    ),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: varchar('authorization_code_id', { length: 255 }),
    resources: json('resources'),
    requestedUserInfoClaims: json('requested_user_info_claims'),
    expiresAt: timestamp('expires_at', { fsp: 3 }).notNull(),
    createdAt: timestamp('created_at', { fsp: 3 }).notNull(),
    revoked: timestamp('revoked', { fsp: 3 }),
    rotatedAt: timestamp('rotated_at', { fsp: 3 }),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at', {
      fsp: 3
    }),
    authTime: timestamp('auth_time', { fsp: 3 }),
    confirmation: json('confirmation'),
    scopes: json('scopes').notNull()
  },
  (table) => [
    index('oauthRefreshToken_clientId_idx').on(table.clientId),
    index('oauthRefreshToken_sessionId_idx').on(table.sessionId),
    index('oauthRefreshToken_userId_idx').on(table.userId),
    index('oauthRefreshToken_authorizationCodeId_idx').on(
      table.authorizationCodeId
    )
  ]
);

export const oauthAccessToken = mysqlTable(
  'oauth_access_token',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    token: varchar('token', { length: 255 }).notNull().unique(),
    clientId: varchar('client_id', { length: 255 })
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: varchar('session_id', { length: 36 }).references(
      () => session.id,
      { onDelete: 'set null' }
    ),
    userId: varchar('user_id', { length: 36 }).references(() => user.id, {
      onDelete: 'cascade'
    }),
    referenceId: text('reference_id'),
    authorizationCodeId: varchar('authorization_code_id', { length: 255 }),
    resources: json('resources'),
    requestedUserInfoClaims: json('requested_user_info_claims'),
    refreshId: varchar('refresh_id', { length: 36 }).references(
      () => oauthRefreshToken.id,
      { onDelete: 'cascade' }
    ),
    expiresAt: timestamp('expires_at', { fsp: 3 }).notNull(),
    createdAt: timestamp('created_at', { fsp: 3 }).notNull(),
    revoked: timestamp('revoked', { fsp: 3 }),
    confirmation: json('confirmation'),
    scopes: json('scopes').notNull()
  },
  (table) => [
    index('oauthAccessToken_clientId_idx').on(table.clientId),
    index('oauthAccessToken_sessionId_idx').on(table.sessionId),
    index('oauthAccessToken_userId_idx').on(table.userId),
    index('oauthAccessToken_authorizationCodeId_idx').on(
      table.authorizationCodeId
    ),
    index('oauthAccessToken_refreshId_idx').on(table.refreshId)
  ]
);

export const oauthConsent = mysqlTable(
  'oauth_consent',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    clientId: varchar('client_id', { length: 255 })
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    userId: varchar('user_id', { length: 36 }).references(() => user.id, {
      onDelete: 'cascade'
    }),
    referenceId: text('reference_id'),
    resources: json('resources'),
    requestedUserInfoClaims: json('requested_user_info_claims'),
    scopes: json('scopes').notNull(),
    createdAt: timestamp('created_at', { fsp: 3 }).notNull(),
    updatedAt: timestamp('updated_at', { fsp: 3 }).notNull()
  },
  (table) => [
    index('oauthConsent_clientId_idx').on(table.clientId),
    index('oauthConsent_userId_idx').on(table.userId)
  ]
);

export const oauthClientAssertion = mysqlTable('oauth_client_assertion', {
  id: varchar('id', { length: 36 }).primaryKey(),
  expiresAt: timestamp('expires_at', { fsp: 3 }).notNull()
});

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  twoFactors: many(twoFactor),
  oauthClients: many(oauthClient),
  oauthRefreshTokens: many(oauthRefreshToken),
  oauthAccessTokens: many(oauthAccessToken),
  oauthConsents: many(oauthConsent)
}));

export const sessionRelations = relations(session, ({ one, many }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id]
  }),
  oauthRefreshTokens: many(oauthRefreshToken),
  oauthAccessTokens: many(oauthAccessToken)
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id]
  })
}));

export const twoFactorRelations = relations(twoFactor, ({ one }) => ({
  user: one(user, {
    fields: [twoFactor.userId],
    references: [user.id]
  })
}));

export const oauthClientRelations = relations(oauthClient, ({ one, many }) => ({
  user: one(user, {
    fields: [oauthClient.userId],
    references: [user.id]
  }),
  oauthClientResources: many(oauthClientResource),
  oauthRefreshTokens: many(oauthRefreshToken),
  oauthAccessTokens: many(oauthAccessToken),
  oauthConsents: many(oauthConsent)
}));

export const oauthResourceRelations = relations(oauthResource, ({ many }) => ({
  oauthClientResources: many(oauthClientResource)
}));

export const oauthClientResourceRelations = relations(
  oauthClientResource,
  ({ one }) => ({
    oauthClient: one(oauthClient, {
      fields: [oauthClientResource.clientId],
      references: [oauthClient.clientId]
    }),
    oauthResource: one(oauthResource, {
      fields: [oauthClientResource.resourceId],
      references: [oauthResource.identifier]
    })
  })
);

export const oauthRefreshTokenRelations = relations(
  oauthRefreshToken,
  ({ one, many }) => ({
    oauthClient: one(oauthClient, {
      fields: [oauthRefreshToken.clientId],
      references: [oauthClient.clientId]
    }),
    session: one(session, {
      fields: [oauthRefreshToken.sessionId],
      references: [session.id]
    }),
    user: one(user, {
      fields: [oauthRefreshToken.userId],
      references: [user.id]
    }),
    oauthAccessTokens: many(oauthAccessToken)
  })
);

export const oauthAccessTokenRelations = relations(
  oauthAccessToken,
  ({ one }) => ({
    oauthClient: one(oauthClient, {
      fields: [oauthAccessToken.clientId],
      references: [oauthClient.clientId]
    }),
    session: one(session, {
      fields: [oauthAccessToken.sessionId],
      references: [session.id]
    }),
    user: one(user, {
      fields: [oauthAccessToken.userId],
      references: [user.id]
    }),
    oauthRefreshToken: one(oauthRefreshToken, {
      fields: [oauthAccessToken.refreshId],
      references: [oauthRefreshToken.id]
    })
  })
);

export const oauthConsentRelations = relations(oauthConsent, ({ one }) => ({
  oauthClient: one(oauthClient, {
    fields: [oauthConsent.clientId],
    references: [oauthClient.clientId]
  }),
  user: one(user, {
    fields: [oauthConsent.userId],
    references: [user.id]
  })
}));
