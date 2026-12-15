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
  'crm:read',
  'crm:write',
  'booking:read',
  'booking:write',
  'crm:privacy'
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
  'users:read',
  'users:write',
  'crm:read',
  'crm:write',
  'booking:read',
  'booking:write',
  'crm:privacy'
] as const satisfies readonly ApiScope[];

export const API_SCOPE_DESCRIPTIONS: Readonly<Record<ApiScope, string>> =
  Object.freeze({
    'schema:read': 'Read the content model, locales, and agent guidance.',
    'content:read': 'Read pages, drafts, revisions, and translation status.',
    'content:write': 'Create and update page drafts.',
    'translations:write': 'Create and update linked translation drafts.',
    'content:publish':
      'Publish validated drafts to the public website. Publisher or administrator only.',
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
    'crm:privacy':
      'Export, restrict, rectify, or anonymize private CRM data. Administrator only.'
  });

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
  // credential choice, and `publisher` now names a user role. Private CRM
  // scopes require deliberate administrator selection and never enter a
  // preset. Preset names are not persisted (apiKeys store the scope list),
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
