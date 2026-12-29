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
import {
  limitOAuthConsent,
  offerOAuthScopes
} from '@carlinacms/sveltekit/server/api/oauth-scope-offer';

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

  it('marks what the client asked for and ticks only its everyday part', () => {
    const projection = projectOAuthConsent({
      requestedScope: [...API_SCOPES, 'offline_access'].join(' '),
      askedScope: 'booking:read content:read',
      clientUri: null,
      isAdmin: true
    });
    expect(projection.preselectedScopes).toEqual([
      'content:read',
      'offline_access'
    ]);
    expect(projection.askedScopes).toEqual(['content:read', 'booking:read']);
    expect(projection.requestedScopes.slice(0, 3)).toEqual([
      'content:read',
      'offline_access',
      'booking:read'
    ]);
    expect(projection.requestedScopes).toHaveLength(API_SCOPES.length + 1);
  });

  it('offers an editor only what an editor may grant', () => {
    const everything = [...API_SCOPES, 'offline_access'].join(' ');
    const editor = projectOAuthConsent({
      requestedScope: everything,
      askedScope: 'content:read',
      clientUri: null,
      isAdmin: false
    });
    expect([...editor.requestedScopes].sort()).toEqual(
      [...DEFAULT_AGENT_SCOPES, 'offline_access'].sort()
    );
    // The client asked for nothing this account cannot give.
    expect(editor.privilegedWithheld).toBe(false);
    expect(
      projectOAuthConsent({
        requestedScope: everything,
        askedScope: 'crm:read',
        clientUri: null,
        isAdmin: false
      }).privilegedWithheld
    ).toBe(true);
  });

  it('ticks what the person granted this client before', () => {
    const projection = projectOAuthConsent({
      requestedScope: [...API_SCOPES, 'offline_access'].join(' '),
      askedScope: 'content:read content:write',
      grantedScopes: ['content:read', 'booking:read'],
      clientUri: null,
      isAdmin: true
    });
    expect(projection.preselectedScopes).toEqual([
      'content:read',
      'booking:read'
    ]);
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
      askedScopes: [],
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
      askedScopes: [],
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
      askedScopes: [],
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
      expect(source).toContain('askedScopes: consent.askedScopes');
      expect(source).toContain(
        'privilegedWithheld: consent.privilegedWithheld'
      );
    }
  });
});

describe('scopes offered to an OAuth client', () => {
  const request = {
    scope: 'content:read',
    askedScope: undefined,
    grantedScopes: undefined,
    consentRequired: false,
    mayRefresh: true
  };
  const everything = [...API_SCOPES, 'offline_access'];

  it('offers every scope at first and remembers what the client asked for', () => {
    const offer = offerOAuthScopes(request);
    expect(offer.scope.split(' ').sort()).toEqual([...everything].sort());
    expect(offer.askedScope).toBe('content:read');
    expect(
      offerOAuthScopes({ ...request, mayRefresh: false }).scope
    ).not.toContain('offline_access');
  });

  it('leaves the choice standing when the provider asks again after consent', () => {
    // The person ticked less than the client asked for.
    expect(
      offerOAuthScopes({
        ...request,
        scope: 'content:read site:read',
        askedScope: 'content:read content:write',
        grantedScopes: ['content:read', 'site:read']
      })
    ).toEqual({
      scope: 'content:read site:read',
      askedScope: 'content:read content:write'
    });
  });

  it('recognises an earlier grant after a sign-in on the way', () => {
    // The first pass ran signed out, so the request already offers everything.
    expect(
      offerOAuthScopes({
        ...request,
        scope: everything.join(' '),
        askedScope: 'content:read',
        grantedScopes: ['content:read', 'site:read']
      }).scope
    ).toBe('content:read site:read');
  });

  it('opens the whole list again when the client wants more or insists', () => {
    const granted = { ...request, grantedScopes: ['content:read'] };
    for (const next of [
      { ...granted, scope: 'content:read crm:read' },
      { ...granted, consentRequired: true }
    ])
      expect(offerOAuthScopes(next).scope.split(' ')).toHaveLength(
        everything.length
      );
  });

  it('keeps an unknown scope in the request, for the provider to refuse', () => {
    expect(
      offerOAuthScopes({ ...request, scope: 'content:read openid' }).scope
    ).toContain('openid');
  });
});

describe('scopes a consent records', () => {
  const answer = {
    scope: 'content:read payments:refund offline_access',
    oauthQuery: new URLSearchParams({
      scope: [...API_SCOPES, 'offline_access'].join(' '),
      carlina_asked_scope: 'content:read offline_access'
    }).toString(),
    personChose: true,
    isAdmin: true,
    canPublish: true
  };

  it('records what the person chose', () => {
    expect(limitOAuthConsent(answer)).toBe(answer.scope);
  });

  it('grants no administrator scope through a screen that may tick everything', () => {
    const everything = [...API_SCOPES, 'offline_access'].join(' ');
    for (const asked of [everything, ''])
      expect(
        limitOAuthConsent({
          ...answer,
          scope: everything,
          oauthQuery: new URLSearchParams({
            scope: everything,
            carlina_asked_scope: asked
          }).toString(),
          personChose: false
        })
          .split(' ')
          .sort()
      ).toEqual([...DEFAULT_AGENT_SCOPES, 'offline_access'].sort());
  });

  it('holds a screen that does not know the offer to what the client asked', () => {
    for (const scope of [
      answer.scope,
      [...API_SCOPES, 'offline_access'].join(' '),
      undefined
    ])
      expect(limitOAuthConsent({ ...answer, scope, personChose: false })).toBe(
        'content:read offline_access'
      );
  });

  it('records nothing the role does not cover', () => {
    const editor = { ...answer, isAdmin: false, canPublish: false };
    expect(limitOAuthConsent(editor)).toBe('content:read offline_access');
    expect(
      limitOAuthConsent({
        ...editor,
        canPublish: true,
        scope: 'content:publish crm:read'
      })
    ).toBe('content:publish');
  });
});
