import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeSignature, symmetricEncrypt } from 'better-auth/crypto';
import { createCmsAuth } from '@carlinacms/sveltekit/server/auth';
import { inspectCmsAuthSigningKey } from '@carlinacms/sveltekit/server/auth-readiness';
import { resolveCmsAuthSecretConfiguration } from '@carlinacms/sveltekit/server/auth-secrets';
import { createEditorSessionUnavailableResponse } from '@carlinacms/sveltekit/server/auth-session';
import {
  editorSessionFailureAffectsRequest,
  hasEditorAuthCookie
} from '@carlinacms/sveltekit/server/edit-mode';
import { northstarSiteDefinition } from '$lib/site/definition';

const originalEnvironment = {
  origin: process.env.ORIGIN,
  secret: process.env.BETTER_AUTH_SECRET,
  secrets: process.env.BETTER_AUTH_SECRETS
};

afterEach(() => {
  if (originalEnvironment.origin === undefined) delete process.env.ORIGIN;
  else process.env.ORIGIN = originalEnvironment.origin;
  if (originalEnvironment.secret === undefined) {
    delete process.env.BETTER_AUTH_SECRET;
  } else {
    process.env.BETTER_AUTH_SECRET = originalEnvironment.secret;
  }
  if (originalEnvironment.secrets === undefined) {
    delete process.env.BETTER_AUTH_SECRETS;
  } else {
    process.env.BETTER_AUTH_SECRETS = originalEnvironment.secrets;
  }
});

describe('editor authentication resilience', () => {
  it('keeps cookie sessions independent from OAuth signing-key readiness', async () => {
    process.env.ORIGIN = 'http://127.0.0.1:5173';
    process.env.BETTER_AUTH_SECRET =
      'test-secret-that-is-at-least-32-characters-long';
    delete process.env.BETTER_AUTH_SECRETS;

    const auth = createCmsAuth(northstarSiteDefinition);
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser(
      {
        email: 'auth-resilience@example.test',
        name: 'Auth Resilience',
        emailVerified: true,
        role: 'admin'
      },
      { method: 'admin' }
    );
    const session = await context.internalAdapter.createSession(user.id, false);
    expect(session).toBeTruthy();

    await context.adapter.create({
      model: 'jwks',
      data: {
        publicKey: '{}',
        privateKey: JSON.stringify('00'),
        createdAt: new Date(),
        expiresAt: null
      }
    });

    const signature = await makeSignature(session!.token, context.secret);
    const cookieName = context.authCookies.sessionToken.name;
    const current = await auth.api.getSession({
      headers: new Headers({
        cookie: `${cookieName}=${session!.token}.${signature}`
      })
    });

    expect(current).toMatchObject({
      user: { id: user.id },
      session: { id: session!.id }
    });

    const jwtPlugin = context.options.plugins?.find(
      (plugin) => plugin.id === 'jwt'
    );
    expect(jwtPlugin?.options).toMatchObject({
      disableSettingJwtHeader: true
    });
  });

  it('seeds the agent resource in memory without logging an error', async () => {
    process.env.ORIGIN = 'http://127.0.0.1:5173';
    process.env.BETTER_AUTH_SECRET =
      'test-secret-that-is-at-least-32-characters-long';
    delete process.env.BETTER_AUTH_SECRETS;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const context = await createCmsAuth(northstarSiteDefinition).$context;
      const resources = await context.adapter.findMany<{ identifier: string }>({
        model: 'oauthResource'
      });

      expect(resources.map((resource) => resource.identifier)).toContain(
        'http://127.0.0.1:5173/api/mcp'
      );
      expect(logged.mock.calls.flat().map(String).join('\n')).not.toContain(
        'could not seed'
      );

      const signIn = await createCmsAuth(northstarSiteDefinition).handler(
        new Request('http://127.0.0.1:5173/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://127.0.0.1:5173'
          },
          body: JSON.stringify({
            email: 'nobody@example.test',
            password: 'not-a-real-password'
          })
        })
      );
      expect(signIn.status).toBe(401);
    } finally {
      logged.mockRestore();
    }
  });

  it('keeps legacy encrypted signing keys readable during versioned secret rotation', async () => {
    const oldSecret = 'old-auth-secret-that-is-at-least-32-characters';
    const newSecret = 'new-auth-secret-that-is-at-least-32-characters';
    const privateKey = JSON.stringify({
      kty: 'OKP',
      crv: 'Ed25519',
      x: 'public',
      d: 'private'
    });
    const legacyCiphertext = JSON.stringify(
      await symmetricEncrypt({
        key: oldSecret,
        data: privateKey
      })
    );

    await expect(
      inspectCmsAuthSigningKey(
        { privateKey: legacyCiphertext, expiresAt: null },
        {
          BETTER_AUTH_SECRET: oldSecret,
          BETTER_AUTH_SECRETS: `2:${newSecret},1:${oldSecret}`
        }
      )
    ).resolves.toMatchObject({
      ok: true,
      code: 'signing-key-compatible'
    });

    await expect(
      inspectCmsAuthSigningKey(
        { privateKey: legacyCiphertext, expiresAt: null },
        {
          BETTER_AUTH_SECRETS: `2:${newSecret},1:${oldSecret}`
        }
      )
    ).resolves.toMatchObject({
      ok: false,
      code: 'signing-key-unreadable'
    });
  });

  it('reads versioned encrypted keys without retaining the legacy fallback', async () => {
    const firstSecret = 'first-version-secret-that-is-at-least-32-characters';
    const secondSecret = 'second-version-secret-that-is-at-least-32-characters';
    const firstConfiguration = resolveCmsAuthSecretConfiguration({
      BETTER_AUTH_SECRETS: `1:${firstSecret}`
    });
    const ciphertext = JSON.stringify(
      await symmetricEncrypt({
        key: firstConfiguration.encryptionKey,
        data: JSON.stringify({
          kty: 'OKP',
          crv: 'Ed25519',
          x: 'public',
          d: 'private'
        })
      })
    );

    await expect(
      inspectCmsAuthSigningKey(
        { privateKey: ciphertext, expiresAt: null },
        {
          BETTER_AUTH_SECRETS: `2:${secondSecret},1:${firstSecret}`
        }
      )
    ).resolves.toMatchObject({
      ok: true,
      code: 'signing-key-compatible'
    });
  });

  it('rejects weak or ambiguous production secret configuration', () => {
    expect(() => resolveCmsAuthSecretConfiguration({})).toThrow(
      'BETTER_AUTH_SECRET or BETTER_AUTH_SECRETS is required'
    );
    expect(() =>
      resolveCmsAuthSecretConfiguration({
        BETTER_AUTH_SECRET: 'too-short'
      })
    ).toThrow('BETTER_AUTH_SECRET must contain at least 32 characters');
    expect(() =>
      resolveCmsAuthSecretConfiguration({
        BETTER_AUTH_SECRETS:
          '1:first-secret-that-is-at-least-32-characters,1:second-secret-that-is-at-least-32-characters'
      })
    ).toThrow(
      'BETTER_AUTH_SECRETS versions must be unique non-negative integers'
    );
  });

  it('detects editor cookies without matching unrelated cookies', () => {
    expect(
      hasEditorAuthCookie('__Secure-northstar.session_token=signed-value')
    ).toBe(true);
    expect(
      hasEditorAuthCookie('__Host-northstar.two_factor=signed-value')
    ).toBe(true);
    expect(hasEditorAuthCookie('another.session_token=signed-value')).toBe(
      false
    );
    expect(
      editorSessionFailureAffectsRequest(
        '/admin',
        'northstar.session_token=signed-value',
        null
      )
    ).toBe(true);
    expect(
      editorSessionFailureAffectsRequest(
        '/en/about',
        'northstar.session_token=signed-value',
        null
      )
    ).toBe(false);
  });

  it('returns a retryable, non-diagnostic authentication outage response', async () => {
    const html = createEditorSessionUnavailableResponse(
      new Request('https://example.test/admin', {
        headers: { accept: 'text/html' }
      })
    );
    expect(html.status).toBe(503);
    expect(html.headers.get('retry-after')).toBe('60');
    expect(await html.text()).toContain('Editor authentication unavailable');

    const api = createEditorSessionUnavailableResponse(
      new Request('https://example.test/api/admin/pages', {
        method: 'POST',
        headers: { accept: 'application/json' }
      })
    );
    expect(api.status).toBe(503);
    await expect(api.json()).resolves.toEqual({
      error:
        'Editor authentication is temporarily unavailable. Please try again shortly or contact the site administrator.',
      code: 'EDITOR_AUTH_UNAVAILABLE'
    });
  });
});
