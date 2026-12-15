import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { turnstileCmsModule } from '@carlinacms/integration-turnstile/definition';
import {
  TURNSTILE_SITEVERIFY_ENDPOINT,
  createTurnstileAbuseProofVerifier,
  normalizeTurnstileWidgetConfiguration,
  type TurnstileFetch
} from '@carlinacms/integration-turnstile/server';

const protocolId = 'booking.public-reservation.submit';

function response(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init
  });
}

function verifier(fetch: TurnstileFetch) {
  return createTurnstileAbuseProofVerifier({
    secretKey: '0x4-test-secret',
    allowedHostnames: ['booking.example.test'],
    actions: { [protocolId]: 'booking_submit' },
    fetch
  });
}

function request(token = 'valid-token') {
  return {
    request: new Request('https://booking.example.test/pl/booking', {
      method: 'POST'
    }),
    protocolId,
    partition: 'public-booking',
    correlationId: '0dcb5dc5-46c3-4a87-b94f-c42ff66d7c78',
    token
  };
}

describe('Turnstile public-protocol integration', () => {
  it('contributes a schema-free integration module and publishable component export', async () => {
    expect(turnstileCmsModule).toMatchObject({
      id: 'turnstile',
      operations: []
    });
    const manifest = JSON.parse(
      await readFile('packages/integration-turnstile/package.json', 'utf8')
    );
    expect(manifest.carlinacms).toEqual({
      role: 'integration',
      releaseTrain: 'platform'
    });
    expect(manifest.exports['./components/*']).toBe(
      './src/components/*.svelte'
    );
    expect(manifest).not.toHaveProperty('carlinacms.schemaVersion');
  });

  it('posts only the secret and submitted token and accepts an exact hostname/action response', async () => {
    const fetch = vi.fn<TurnstileFetch>(async (url, init) => {
      expect(url).toBe(TURNSTILE_SITEVERIFY_ENDPOINT);
      expect(init).toMatchObject({
        method: 'POST',
        redirect: 'error'
      });
      expect(init?.headers).toEqual({
        'content-type': 'application/x-www-form-urlencoded'
      });
      expect(init?.body).toBeInstanceOf(URLSearchParams);
      expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
        idempotency_key: '0dcb5dc5-46c3-4a87-b94f-c42ff66d7c78',
        secret: '0x4-test-secret',
        response: 'valid-token'
      });
      return response({
        success: true,
        hostname: 'booking.example.test',
        action: 'booking_submit',
        'error-codes': []
      });
    });
    await expect(verifier(fetch).verify(request())).resolves.toEqual({
      outcome: 'accepted'
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('rejects absent, oversized, mismatched, expired, and malformed proof results', async () => {
    const fetch = vi.fn<TurnstileFetch>();
    await expect(
      verifier(fetch).verify({ ...request(), token: undefined })
    ).resolves.toEqual({ outcome: 'rejected' });
    await expect(
      verifier(fetch).verify(request('x'.repeat(2_049)))
    ).resolves.toEqual({ outcome: 'rejected' });
    expect(fetch).not.toHaveBeenCalled();

    for (const result of [
      { success: true, hostname: 'attacker.example', action: 'booking_submit' },
      {
        success: true,
        hostname: 'booking.example.test',
        action: 'contact_submit'
      },
      { success: false, 'error-codes': ['timeout-or-duplicate'] },
      { success: 'true' }
    ]) {
      const currentFetch = vi.fn<TurnstileFetch>(async () => response(result));
      const expected =
        typeof result.success === 'string' ? 'unavailable' : 'rejected';
      await expect(verifier(currentFetch).verify(request())).resolves.toEqual({
        outcome: expected
      });
    }
  });

  it('fails retryably for provider/network failures without leaking provider detail', async () => {
    const cases: TurnstileFetch[] = [
      async () => {
        throw new Error('secret provider detail');
      },
      async () => new Response('upstream unavailable', { status: 503 }),
      async () =>
        response({ success: false, 'error-codes': ['internal-error'] }),
      async () => new Response('x'.repeat(16 * 1024 + 1), { status: 200 })
    ];
    for (const fetch of cases) {
      await expect(verifier(fetch).verify(request())).resolves.toEqual({
        outcome: 'unavailable'
      });
    }
  });

  it('requires closed installation configuration and normalizes widget settings', () => {
    expect(() =>
      createTurnstileAbuseProofVerifier({
        secretKey: 'secret',
        allowedHostnames: ['*.example.test'],
        actions: { [protocolId]: 'booking_submit' }
      })
    ).toThrow(/hostnames/u);
    expect(() =>
      createTurnstileAbuseProofVerifier({
        secretKey: 'secret',
        allowedHostnames: ['booking.example.test'],
        actions: { [protocolId]: 'bad action' }
      })
    ).toThrow(/letters/u);
    expect(() =>
      createTurnstileAbuseProofVerifier({
        secretKey: 'secret',
        allowedHostnames: ['booking.example.test'],
        actions: { [protocolId]: 'booking_submit' },
        timeoutMs: 11_000
      })
    ).toThrow(/timeoutMs/u);

    expect(
      normalizeTurnstileWidgetConfiguration({
        siteKey: '0x4-test-site',
        responseField: 'browser_proof',
        action: 'booking_submit'
      })
    ).toEqual({
      siteKey: '0x4-test-site',
      responseField: 'browser_proof',
      action: 'booking_submit',
      theme: 'auto'
    });
  });

  it('requires an action for every protocol at verification time', async () => {
    const proof = createTurnstileAbuseProofVerifier({
      secretKey: 'secret',
      allowedHostnames: ['booking.example.test'],
      actions: { 'contact.submit': 'contact_submit' },
      fetch: async () => response({ success: true })
    });
    await expect(proof.verify(request())).rejects.toThrow(
      /No Turnstile action/u
    );
  });
});
