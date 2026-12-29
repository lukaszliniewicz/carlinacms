import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATOR_API_SCOPES,
  AGENT_SCOPE_PROFILES,
  API_SCOPES,
  API_SCOPE_DESCRIPTIONS,
  DEFAULT_AGENT_SCOPES,
  filterApiScopesForRole,
  isAdministratorApiScope,
  isHighPrivilegeApiScope,
  SHORT_LIVED_API_SCOPE_EXPIRATIONS
} from '@carlinacms/sveltekit/server/api/scopes';
import { projectOAuthConsent } from '@carlinacms/sveltekit/server/api/oauth-consent';

describe('API scope policy', () => {
  it('keeps booking scopes opt-in and administrator-only', () => {
    for (const scope of [
      'booking:read',
      'booking:write',
      'booking:attest'
    ] as const) {
      expect(API_SCOPES).toContain(scope);
      expect(ADMINISTRATOR_API_SCOPES).toContain(scope);
      expect(DEFAULT_AGENT_SCOPES).not.toContain(scope);
      for (const profile of Object.values(AGENT_SCOPE_PROFILES))
        expect(profile).not.toContain(scope);
      expect(filterApiScopesForRole([scope], { isAdmin: false })).toEqual([]);
      expect(
        filterApiScopesForRole([scope], { isAdmin: false, canPublish: true })
      ).toEqual([]);
      expect(filterApiScopesForRole([scope], { isAdmin: true })).toEqual([
        scope
      ]);
    }
  });
  it('gives booking:attest short-lived tokens and its own description', () => {
    expect(SHORT_LIVED_API_SCOPE_EXPIRATIONS['booking:attest']).toBe('15m');
    expect(API_SCOPE_DESCRIPTIONS['booking:attest']).toMatch(/attestation/u);
    expect(API_SCOPE_DESCRIPTIONS['booking:write']).not.toMatch(/attestation/u);
  });

  it('registers CRM scopes without adding them to defaults or presets', () => {
    expect(API_SCOPES).toEqual(
      expect.arrayContaining(['crm:read', 'crm:write', 'crm:privacy'])
    );
    expect(DEFAULT_AGENT_SCOPES).not.toEqual(
      expect.arrayContaining(['crm:read', 'crm:write', 'crm:privacy'])
    );
    for (const profile of Object.values(AGENT_SCOPE_PROFILES)) {
      expect(profile).not.toEqual(
        expect.arrayContaining(['crm:read', 'crm:write', 'crm:privacy'])
      );
    }
    expect(AGENT_SCOPE_PROFILES['full-content']).toEqual([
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
    ]);
  });

  it('marks CRM scopes administrator-only and gives each consent copy', () => {
    for (const scope of ['crm:read', 'crm:write', 'crm:privacy'] as const) {
      expect(ADMINISTRATOR_API_SCOPES).toContain(scope);
      expect(isAdministratorApiScope(scope)).toBe(true);
      expect(isHighPrivilegeApiScope(scope)).toBe(true);
      expect(API_SCOPE_DESCRIPTIONS[scope]).toContain('Administrator only.');
    }
    expect(isAdministratorApiScope('content:read')).toBe(false);
    expect(isHighPrivilegeApiScope('site:write')).toBe(true);
  });

  it('strips administrator-only scopes for non-admin credentials', () => {
    const requested = [
      'schema:read',
      'crm:read',
      'crm:write',
      'crm:privacy',
      'content:publish'
    ] as const;

    expect(filterApiScopesForRole(requested, { isAdmin: false })).toEqual([
      'schema:read'
    ]);
    expect(filterApiScopesForRole(requested, { isAdmin: true })).toEqual(
      requested
    );
  });

  it('keeps only content:publish among privileged scopes for a publisher', () => {
    const requested = [
      'schema:read',
      'content:publish',
      'users:read',
      'users:write',
      'site:write',
      'crm:read'
    ] as const;

    expect(
      filterApiScopesForRole(requested, { isAdmin: false, canPublish: true })
    ).toEqual(['schema:read', 'content:publish', 'site:write']);
    // Editors keep site:write as before: it implies site:read.
    expect(
      filterApiScopesForRole(requested, { isAdmin: false, canPublish: false })
    ).toEqual(['schema:read', 'site:write']);
    expect(API_SCOPE_DESCRIPTIONS['content:publish']).toContain(
      'Publisher or administrator only.'
    );
    expect(Object.keys(AGENT_SCOPE_PROFILES)).not.toContain('publisher');
    expect(Object.keys(AGENT_SCOPE_PROFILES)).toContain('full-content');
  });

  it('lists every scope an administrator may grant and ticks only the defaults', () => {
    const everything = [...API_SCOPES, 'offline_access'];
    const projection = projectOAuthConsent({
      requestedScope: everything.join(' '),
      clientUri: null,
      isAdmin: true
    });
    const ticked = [...DEFAULT_AGENT_SCOPES, 'offline_access'];
    expect(projection.preselectedScopes).toEqual(ticked);
    // The ticked scopes lead the list, so none of them hides at its end.
    expect(projection.requestedScopes.slice(0, ticked.length)).toEqual(ticked);
    expect([...projection.requestedScopes].sort()).toEqual(everything.sort());
  });

  it('projects consent scopes and client URIs identically for every mount', () => {
    expect(
      projectOAuthConsent({
        requestedScope: 'content:read crm:read content:read offline_access',
        clientUri: 'https://client.example/path',
        isAdmin: false
      })
    ).toEqual({
      requestedScopes: ['content:read', 'offline_access'],
      preselectedScopes: ['content:read', 'offline_access'],
      privilegedWithheld: true,
      clientUri: 'https://client.example/path'
    });
    expect(
      projectOAuthConsent({
        requestedScope: 'crm:read crm:write crm:privacy',
        clientUri: 'javascript:alert(1)',
        isAdmin: true
      })
    ).toEqual({
      requestedScopes: ['crm:read', 'crm:write', 'crm:privacy'],
      preselectedScopes: [],
      privilegedWithheld: false,
      clientUri: null
    });

    expect(
      projectOAuthConsent({
        requestedScope: 'content:publish users:write crm:read',
        clientUri: 'https://client.example/path',
        isAdmin: false,
        canPublish: true
      })
    ).toEqual({
      requestedScopes: ['content:publish'],
      preselectedScopes: [],
      privilegedWithheld: true,
      clientUri: 'https://client.example/path'
    });

    const loaders = [
      readFileSync(
        new URL(
          '../../packages/cms-sveltekit/src/server/admin/screens.ts',
          import.meta.url
        ),
        'utf8'
      )
    ];

    for (const source of loaders) {
      expect(source).toContain('projectOAuthConsent');
      expect(source).toContain('clientUri: client.client_uri');
      expect(source).toContain('requestedScopes: consent.requestedScopes');
      expect(source).toContain('preselectedScopes: consent.preselectedScopes');
      expect(source).toContain(
        'privilegedWithheld: consent.privilegedWithheld'
      );
    }
  });
});
