import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  GOOGLE_CALENDAR_LIST_READ_SCOPE,
  GOOGLE_CALENDAR_OWNED_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SHARED_EVENTS_SCOPE,
  GoogleCalendarIntegrationError,
  createGoogleCalendarApiClient,
  createGoogleCalendarOAuthClient,
  createGoogleCalendarPublicationAdapter,
  googleCalendarCmsModule,
  googleCalendarWatchTokenHash,
  isVerifiedGoogleCalendarNotification,
  verifyGoogleCalendarNotification
} from '@carlinacms/integration-google-calendar';

const calendarId = 'seaside-villa@example.com';
const tokenProvider = Object.freeze({
  async getAccessToken() {
    return 'access-token';
  }
});
const now = new Date('2026-08-30T10:00:00.000Z');

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function event(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: 'event12345',
    iCalUID: 'event12345@google.com',
    etag: '"etag-1"',
    status: 'confirmed',
    sequence: 2,
    start: { date: '2026-09-10' },
    end: { date: '2026-09-12' },
    updated: '2026-08-30T09:00:00.000Z',
    ...overrides
  };
}

describe('Google Calendar integration', () => {
  it('declares a schema- and route-free Calendar adapter', () => {
    expect(googleCalendarCmsModule).toMatchObject({
      id: 'google-calendar',
      dependencies: [{ id: 'core' }, { id: 'calendar' }],
      operations: []
    });
  });

  it('prepares offline PKCE authorization with the exact least-privilege scope profile', async () => {
    const owned = createGoogleCalendarOAuthClient({
      clientId: 'client.apps.googleusercontent.com',
      clientSecret: 'client-secret',
      redirectUri: 'https://cms.example.com/integrations/google/callback',
      permissionProfile: 'owned'
    });
    const prepared = await owned.prepareAuthorization({
      state: 'a'.repeat(48)
    });
    const url = new URL(prepared.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(
      /^[A-Za-z0-9_-]{43}$/u
    );
    expect(prepared.codeVerifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/u);
    expect(new Set(url.searchParams.get('scope')?.split(' '))).toEqual(
      new Set([
        GOOGLE_CALENDAR_OWNED_EVENTS_SCOPE,
        GOOGLE_CALENDAR_LIST_READ_SCOPE
      ])
    );

    const shared = createGoogleCalendarOAuthClient({
      clientId: 'client.apps.googleusercontent.com',
      clientSecret: 'client-secret',
      redirectUri: 'http://127.0.0.1:5173/integrations/google/callback',
      permissionProfile: 'shared'
    });
    const sharedUrl = new URL(
      (await shared.prepareAuthorization({ state: 'b'.repeat(48) })).url
    );
    expect(new Set(sharedUrl.searchParams.get('scope')?.split(' '))).toEqual(
      new Set([
        GOOGLE_CALENDAR_SHARED_EVENTS_SCOPE,
        GOOGLE_CALENDAR_LIST_READ_SCOPE
      ])
    );
  });

  it('cancels a slow provider request when the worker signals shutdown', async () => {
    const shutdown = new AbortController();
    const seen: AbortSignal[] = [];
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'shared',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Seaside Villa — unavailable',
      // The client's own timeout is far away; only the shutdown can end it.
      timeoutMilliseconds: 60_000,
      fetch: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init!.signal!;
          seen.push(signal);
          signal.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    });
    const syncing = client.sync(
      { mode: 'full', timeMin: '2026-08-01T00:00:00.000Z' },
      { checkpoint: async () => undefined, signal: shutdown.signal }
    );
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    shutdown.abort();
    await expect(syncing).rejects.toMatchObject({ retryable: true });
    const secondShutdown = new AbortController();
    const publishing = client.publish(
      {
        publicationKey: 'a'.repeat(64),
        sourceRevision: 1,
        state: 'active',
        startDate: '2026-09-10',
        endDate: '2026-09-12'
      },
      { signal: secondShutdown.signal }
    );
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1]!.aborted).toBe(false);
    // The second request saw a signal of its own, which can be cancelled
    // without touching the first: end it and wait, so no request outlives
    // the test.
    secondShutdown.abort();
    await expect(publishing).rejects.toMatchObject({ retryable: true });
  });

  it('stops waiting for a token provider that never settles when the worker stops', async () => {
    const shutdown = new AbortController();
    const providerFetch = vi.fn(async () =>
      json({ kind: 'calendar#calendarList', items: [] })
    );
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'shared',
      accessTokenProvider: {
        getAccessToken: () => new Promise<string>(() => undefined)
      },
      publicationSummary: 'Seaside Villa — unavailable',
      timeoutMilliseconds: 60_000,
      fetch: providerFetch
    });
    const syncing = client.sync(
      { mode: 'full', timeMin: '2026-08-01T00:00:00.000Z' },
      { checkpoint: async () => undefined, signal: shutdown.signal }
    );
    // The client is waiting for the token; nothing reached the provider.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(providerFetch).not.toHaveBeenCalled();
    shutdown.abort();
    await expect(syncing).rejects.toMatchObject({ retryable: true });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it('keeps cancellation retryable while a 403 body is being read', async () => {
    const shutdown = new AbortController();
    const seen: AbortSignal[] = [];
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'shared',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Seaside Villa — unavailable',
      timeoutMilliseconds: 60_000,
      fetch: async (_input, init) => {
        const signal = init!.signal!;
        seen.push(signal);
        // A complete-looking 403 whose body never ends: only cancelling the
        // request ends the read, and that is not evidence about permission.
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"error":'));
            signal.addEventListener('abort', () =>
              controller.error(new DOMException('Aborted', 'AbortError'))
            );
          }
        });
        return new Response(body, {
          status: 403,
          headers: { 'content-type': 'application/json' }
        });
      }
    });
    const syncing = client.sync(
      { mode: 'full', timeMin: '2026-08-01T00:00:00.000Z' },
      { checkpoint: async () => undefined, signal: shutdown.signal }
    );
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    shutdown.abort();
    await expect(syncing).rejects.toMatchObject({ retryable: true });
  });

  it('passes the job signal from the publication adapter to the provider client', async () => {
    const shutdown = new AbortController();
    const client = {
      publish: vi.fn(async () => ({
        kind: 'created' as const,
        providerEventReference: 'event12345',
        evidenceHash: 'a'.repeat(64)
      })),
      cancelPublication: vi.fn(async () => ({
        kind: 'cancelled' as const,
        providerEventReference: 'event12345',
        evidenceHash: 'b'.repeat(64)
      }))
    };
    const adapter = createGoogleCalendarPublicationAdapter(client as never);
    const context = {
      checkpoint: async () => undefined,
      signal: shutdown.signal
    };
    await adapter.publish(
      {
        publicationKey: 'a'.repeat(64),
        sourceRevision: 1,
        startDate: '2026-09-10',
        endDate: '2026-09-12'
      } as never,
      context
    );
    await adapter.cancel(
      {
        publicationKeyHash: 'a'.repeat(64),
        sourceRevision: 2,
        providerEventReference: 'event12345'
      } as never,
      context
    );
    expect(client.publish).toHaveBeenCalledWith(expect.anything(), {
      signal: shutdown.signal
    });
    expect(client.cancelPublication).toHaveBeenCalledWith(expect.anything(), {
      signal: shutdown.signal
    });
  });

  it('verifies the exact configured target and required writer role without exposing its ID', async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'shared',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Seaside Villa — unavailable',
      fetch: async (input, init) => {
        calls.push({ url: new URL(String(input)), init });
        return json({
          id: calendarId,
          accessRole: 'writer',
          timeZone: 'Europe/Warsaw'
        });
      }
    });
    await expect(client.verifyTarget()).resolves.toEqual({
      providerCalendarKey: expect.stringMatching(/^[0-9a-f]{64}$/u),
      accessRole: 'writer',
      timezone: 'Europe/Warsaw'
    });
    expect(calls[0]?.url.pathname).toContain(encodeURIComponent(calendarId));
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe(
      'Bearer access-token'
    );
    expect(JSON.stringify(await client.verifyTarget())).not.toContain(
      calendarId
    );

    const owned = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      fetch: async () =>
        json({
          id: calendarId,
          accessRole: 'writer',
          timeZone: 'Europe/Warsaw'
        })
    });
    await expect(owned.verifyTarget()).rejects.toMatchObject({
      code: 'forbidden',
      retryable: false
    });
  });

  it('paginates a full sync, commits only the terminal token, and emits privacy-minimal evidence', async () => {
    const urls: URL[] = [];
    let page = 0;
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      fetch: async (input) => {
        urls.push(new URL(String(input)));
        page += 1;
        return page === 1
          ? json({ items: [event()], nextPageToken: 'page-2' })
          : json({
              items: [
                event({
                  id: 'event54321',
                  iCalUID: 'event54321@google.com',
                  etag: '"etag-2"',
                  status: 'cancelled',
                  start: undefined,
                  end: undefined
                })
              ],
              nextSyncToken: 'next-sync-token'
            });
      }
    });
    const result = await client.sync({
      mode: 'full',
      timeMin: '2026-08-29T00:00:00.000Z'
    });
    expect(result.mode).toBe('full');
    expect(result.nextSyncToken).toBe('next-sync-token');
    expect(result.events).toHaveLength(2);
    expect(result.events.find((entry) => entry.state === 'active')).toEqual(
      expect.objectContaining({
        state: 'active',
        startDate: '2026-09-10',
        endDate: '2026-09-12',
        providerSequence: 2
      })
    );
    expect(result.events.find((entry) => entry.state === 'cancelled')).toEqual(
      expect.objectContaining({ state: 'cancelled' })
    );
    expect(result).not.toHaveProperty('sourceRevision');
    expect(JSON.stringify(result)).not.toMatch(
      /summary|attendee|description|seaside-villa@example/u
    );
    expect(urls[0]?.searchParams.get('timeMin')).toBe(
      '2026-08-29T00:00:00.000Z'
    );
    expect(urls[1]?.searchParams.get('pageToken')).toBe('page-2');
    expect(urls[1]?.searchParams.get('timeMin')).toBe(
      '2026-08-29T00:00:00.000Z'
    );
    expect(urls[0]?.searchParams.get('fields')).not.toMatch(
      /summary|attendee|description/u
    );
  });

  it('uses the opaque incremental token and maps HTTP 410 to a full-sync reset', async () => {
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      fetch: async (input) => {
        expect(new URL(String(input)).searchParams.get('syncToken')).toBe(
          'stale-token'
        );
        return json({ error: { code: 410 } }, 410);
      }
    });
    await expect(
      client.sync({ mode: 'incremental', syncToken: 'stale-token' })
    ).rejects.toMatchObject({ code: 'full-sync-required', retryable: false });
  });

  it('fails closed for timed and recurring events instead of inventing civil-date availability', async () => {
    for (const unsupported of [
      event({ start: { dateTime: '2026-09-10T10:00:00+02:00' } }),
      event({ recurrence: ['RRULE:FREQ=WEEKLY'] })
    ]) {
      const client = createGoogleCalendarApiClient({
        calendarId,
        permissionProfile: 'owned',
        accessTokenProvider: tokenProvider,
        publicationSummary: 'Unavailable',
        fetch: async () => json({ items: [unsupported], nextSyncToken: 'next' })
      });
      await expect(
        client.sync({ mode: 'full', timeMin: '2026-08-29T00:00:00.000Z' })
      ).rejects.toMatchObject({ code: 'unsupported-event', retryable: false });
    }
  });

  it('creates, replays, conditionally updates, and cancels one deterministic private event', async () => {
    let stored: Record<string, unknown> | null = null;
    const methods: string[] = [];
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Seaside Villa — unavailable',
      fetch: async (_input, init) => {
        const method = init?.method ?? 'GET';
        methods.push(method);
        if (method === 'GET')
          return stored ? json(stored) : json({ error: 'missing' }, 404);
        if (method === 'POST') {
          const submitted = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          stored = { ...submitted, etag: '"etag-created"' };
          return json({ id: submitted.id, etag: '"etag-created"' });
        }
        if (method === 'PATCH') {
          expect(new Headers(init?.headers).get('if-match')).toBe(
            '"etag-created"'
          );
          const submitted = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >;
          const storedId = stored?.id;
          expect(submitted).not.toHaveProperty('id');
          stored = { ...submitted, id: storedId, etag: '"etag-updated"' };
          return json({ id: storedId, etag: '"etag-updated"' });
        }
        if (method === 'DELETE') {
          expect(new Headers(init?.headers).get('if-match')).toBe(
            '"etag-updated"'
          );
          stored = null;
          return new Response(null, { status: 204 });
        }
        throw new Error('unexpected method');
      }
    });
    const initial = {
      publicationKey: 'booking-publication-1',
      sourceRevision: 1,
      state: 'active' as const,
      startDate: '2026-09-10',
      endDate: '2026-09-12'
    };
    const created = await client.publish(initial);
    expect(created).toMatchObject({
      kind: 'created',
      providerEtag: '"etag-created"'
    });
    expect(stored).toEqual(
      expect.objectContaining({
        summary: 'Seaside Villa — unavailable',
        visibility: 'private',
        transparency: 'opaque',
        sequence: 1
      })
    );
    expect(stored).not.toHaveProperty('description');
    expect(stored).not.toHaveProperty('attendees');
    await expect(client.publish(initial)).resolves.toMatchObject({
      kind: 'replay'
    });
    await expect(
      client.publish({ ...initial, sourceRevision: 2, endDate: '2026-09-13' })
    ).resolves.toMatchObject({
      kind: 'updated',
      providerEtag: '"etag-updated"'
    });
    const publicationKeyHash = createHash('sha256')
      .update(initial.publicationKey, 'utf8')
      .digest('hex');
    await expect(
      client.cancelPublication({
        publicationKeyHash,
        sourceRevision: 3,
        providerEventReference: created.providerEventReference,
        providerEtag: '"etag-updated"'
      })
    ).resolves.toMatchObject({ kind: 'cancelled' });
    await expect(
      client.cancelPublication({
        publicationKeyHash,
        sourceRevision: 3,
        providerEventReference: created.providerEventReference,
        providerEtag: '"etag-updated"'
      })
    ).resolves.toMatchObject({ kind: 'replay' });
    expect(methods).toEqual([
      'GET',
      'POST',
      'GET',
      'GET',
      'PATCH',
      'GET',
      'DELETE',
      'GET'
    ]);
  });

  it('refuses to mutate a deterministic-ID collision without the CarlinaCMS ownership marker', async () => {
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      fetch: async () =>
        json({
          id: 'collision',
          etag: '"foreign"',
          start: { date: '2026-09-10' },
          end: { date: '2026-09-12' }
        })
    });
    await expect(
      client.publish({
        publicationKey: 'booking-publication-1',
        sourceRevision: 1,
        state: 'active',
        startDate: '2026-09-10',
        endDate: '2026-09-12'
      })
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('creates and stops expiring watch channels without treating notifications as event payloads', async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      clock: { now: () => now },
      fetch: async (input, init) => {
        calls.push({ url: new URL(String(input)), init });
        if (String(input).endsWith('/channels/stop'))
          return new Response(null, { status: 204 });
        return json({
          id: 'watch-channel-1',
          resourceId: 'provider-resource-1',
          resourceUri: `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`,
          expiration: String(new Date('2026-08-31T10:00:00.000Z').getTime())
        });
      }
    });
    const channelToken = 'secret-channel-token-which-is-long-enough';
    await expect(
      client.createWatch({
        channelId: 'watch-channel-1',
        channelToken,
        callbackUrl:
          'https://cms.example.com/integrations/google/notifications',
        expiration: '2026-08-31T10:00:00.000Z'
      })
    ).resolves.toEqual({
      channelId: 'watch-channel-1',
      resourceId: 'provider-resource-1',
      resourceUri: `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`,
      expiration: '2026-08-31T10:00:00.000Z'
    });
    const submitted = JSON.parse(String(calls[0]?.init?.body));
    expect(submitted).toEqual(
      expect.objectContaining({
        id: 'watch-channel-1',
        type: 'web_hook',
        token: channelToken,
        expiration: String(new Date('2026-08-31T10:00:00.000Z').getTime())
      })
    );
    await client.stopWatch({
      channelId: 'watch-channel-1',
      resourceId: 'provider-resource-1'
    });
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      id: 'watch-channel-1',
      resourceId: 'provider-resource-1'
    });

    const expectation = {
      channelId: 'watch-channel-1',
      resourceId: 'provider-resource-1',
      channelTokenHash: googleCalendarWatchTokenHash(channelToken)
    };
    const verified = verifyGoogleCalendarNotification(
      new Headers({
        'x-goog-channel-id': 'watch-channel-1',
        'x-goog-resource-id': 'provider-resource-1',
        'x-goog-channel-token': channelToken,
        'x-goog-resource-state': 'exists',
        'x-goog-message-number': '17',
        'x-goog-channel-expiration': 'Mon, 31 Aug 2026 10:00:00 GMT'
      }),
      expectation
    );
    expect(verified).toEqual({
      resourceState: 'exists',
      messageNumber: '17',
      expiration: '2026-08-31T10:00:00.000Z'
    });
    expect(isVerifiedGoogleCalendarNotification(verified)).toBe(true);
    expect(isVerifiedGoogleCalendarNotification({ ...verified })).toBe(false);
    expect(verified).not.toHaveProperty('channelId');
    expect(verified).not.toHaveProperty('resourceId');
    expect(verified).not.toHaveProperty('event');
    expect(() =>
      verifyGoogleCalendarNotification(
        new Headers({
          'x-goog-channel-id': 'watch-channel-1',
          'x-goog-resource-id': 'provider-resource-1',
          'x-goog-channel-token': 'wrong-secret-channel-token-long-enough',
          'x-goog-resource-state': 'exists',
          'x-goog-message-number': '18'
        }),
        expectation
      )
    ).toThrowError(GoogleCalendarIntegrationError);
  });

  it('uses generic bounded errors that do not disclose provider credentials or calendar identity', async () => {
    const client = createGoogleCalendarApiClient({
      calendarId,
      permissionProfile: 'owned',
      accessTokenProvider: tokenProvider,
      publicationSummary: 'Unavailable',
      fetch: async () =>
        json({ error: { message: `leaked ${calendarId} access-token` } }, 500)
    });
    let thrown: unknown;
    try {
      await client.verifyTarget();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'unavailable', retryable: true });
    expect(String((thrown as Error).message)).not.toMatch(
      /villa|access-token/u
    );
  });
});
