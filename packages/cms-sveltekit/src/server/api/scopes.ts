export const API_SCOPES = [
  'schema:read',
  'content:read',
  'content:write',
  'translations:write',
  'media:read',
  'media:write',
  'site:read',
  'site:write',
  'users:read',
  'users:write',
  'content:publish',
  'content:delete',
  'crm:read',
  'crm:write',
  'booking:read',
  'booking:write',
  'booking:attest',
  'crm:privacy',
  'payments:read',
  'payments:write',
  'payments:refund',
  'consent:read',
  'consent:write',
  'consent:publish',
  'calendar:read',
  'calendar:write',
  'credentials:manage'
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

export const DEFAULT_AGENT_SCOPES: ApiScope[] = [
  'schema:read',
  'content:read',
  'content:write',
  'translations:write',
  'media:read',
  'media:write',
  'site:read',
  'site:write'
];

/** Scopes only an administrator credential may exercise, except that a publisher may hold `content:publish`. */
export const ADMINISTRATOR_API_SCOPES = [
  'content:publish',
  'content:delete',
  'users:read',
  'users:write',
  'crm:read',
  'crm:write',
  'booking:read',
  'booking:write',
  'booking:attest',
  'crm:privacy',
  'payments:read',
  'payments:write',
  'payments:refund',
  'consent:read',
  'consent:write',
  'consent:publish',
  'calendar:read',
  'calendar:write',
  'credentials:manage'
] as const satisfies readonly ApiScope[];

export const API_SCOPE_DESCRIPTIONS: Readonly<Record<ApiScope, string>> =
  Object.freeze({
    'schema:read': 'Read the content model, locales, and agent guidance.',
    'content:read': 'Read pages, drafts, revisions, and translation status.',
    'content:write': 'Create and update page drafts.',
    'translations:write': 'Create and update linked translation drafts.',
    'content:publish':
      'Publish validated drafts to the public website. Publisher or administrator only.',
    'content:delete':
      'Permanently delete page drafts and localized records. Administrator only.',
    'media:read': 'Read media metadata and available variants.',
    'media:write': 'Upload media and update metadata.',
    'site:read':
      'Read site configuration, presentation, navigation, and redirects.',
    'site:write':
      'Update site configuration, presentation, navigation, and redirects.',
    'users:read':
      'Read managed users and provisioning state. Administrator only.',
    'users:write':
      'Provision users and change roles or suspension state. Administrator only.',
    'crm:read':
      'Read private CRM parties and relationship summaries. Administrator only.',
    'crm:write': 'Create and update private CRM records. Administrator only.',
    'booking:read':
      'Read private booking resources, policies, reservations and operational status. Administrator only.',
    'booking:write':
      'Manage booking inventory, policies, reservations and reviewed financial workflows. Administrator only.',
    'booking:attest':
      'Run Booking commands that need an operator attestation: request cancellations, publish reservation policies, and record arrivals and departures. Administrator only.',
    'crm:privacy':
      'Merge CRM parties, and export, restrict, rectify, or anonymize private CRM data. Administrator only.',
    'payments:read':
      'Read payment obligations, collection attempts, refunds and disputes. Administrator only.',
    'payments:write':
      'Create and cancel payment obligations, begin collection attempts and record disputes. Administrator only.',
    'payments:refund':
      'Request refunds of settled payments. Administrator only.',
    'consent:read':
      'Read the consent document catalogue, drafts included. Administrator only.',
    'consent:write':
      'Create and edit consent documents, versions and translations. Administrator only.',
    'consent:publish':
      'Publish or retire consent document versions on the live website. Administrator only.',
    'calendar:read':
      'Read calendar connections, events and availability publications. Administrator only.',
    'calendar:write':
      'Create, update, refresh and revoke calendar connections. Administrator only.',
    'credentials:manage':
      'List, create and revoke agent credentials and OAuth grants. Administrator only. A credential created through MCP can never hold this scope.'
  });

/**
 * Access-token lifetimes for scopes that publish, touch personal or
 * financial data, or manage access. Every OAuth server configuration reads
 * this one table.
 */
export const SHORT_LIVED_API_SCOPE_EXPIRATIONS = Object.freeze({
  'content:publish': '15m',
  'content:delete': '15m',
  'users:write': '15m',
  'crm:read': '15m',
  'crm:write': '15m',
  'crm:privacy': '15m',
  'booking:attest': '15m',
  'payments:read': '15m',
  'payments:write': '15m',
  'payments:refund': '15m',
  'consent:publish': '15m',
  'credentials:manage': '15m'
} as const satisfies Partial<Record<ApiScope, `${number}m`>>);

export const isAdministratorApiScope = (
  value: string
): value is (typeof ADMINISTRATOR_API_SCOPES)[number] =>
  ADMINISTRATOR_API_SCOPES.includes(
    value as (typeof ADMINISTRATOR_API_SCOPES)[number]
  );

/**
 * Applies the server-side role boundary to a previously validated scope list.
 * Keeping this policy beside the closed scope union makes every credential
 * ingestion path use the same rule: administrators keep every scope, a
 * publisher keeps `content:publish` but no other administrator scope, and an
 * editor keeps no administrator scope. `site:write` stays for non-admins as
 * before: it also grants `site:read`, and every operation it would add is
 * administrator-role anyway.
 */
export function filterApiScopesForRole(
  scopes: readonly ApiScope[],
  access: { isAdmin: boolean; canPublish?: boolean }
): ApiScope[] {
  const canPublish = access.canPublish ?? access.isAdmin;
  return scopes.filter((scope) => {
    if (access.isAdmin) return true;
    if (!isAdministratorApiScope(scope)) return true;
    return canPublish && scope === 'content:publish';
  });
}

export const isHighPrivilegeApiScope = (value: string): value is ApiScope =>
  isAdministratorApiScope(value) ||
  value === 'site:write' ||
  value === 'media:write';

export const AGENT_SCOPE_PROFILES = {
  reader: ['schema:read', 'content:read', 'media:read'],
  editor: [
    'schema:read',
    'content:read',
    'content:write',
    'translations:write',
    'media:read',
    'media:write',
    'site:read',
    'site:write'
  ],
  // Named for what the scopes do, not for a staff role: this preset is a
  // credential choice, and `publisher` now names a user role. Module scopes
  // (CRM, Booking, Payments, Consent, Calendar) and credential management
  // require deliberate administrator selection and never enter a preset. Preset names are not persisted (apiKeys store the scope list),
  // so renaming this key breaks no stored credential.
  'full-content': [
    'schema:read',
    'content:read',
    'content:write',
    'translations:write',
    'media:read',
    'media:write',
    'site:read',
    'site:write',
    'users:read',
    'users:write',
    'content:publish'
  ]
} as const satisfies Record<string, readonly ApiScope[]>;

export const isApiScope = (value: string): value is ApiScope =>
  API_SCOPES.includes(value as ApiScope);
