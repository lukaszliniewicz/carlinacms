import { describe, expect, it, vi } from 'vitest';

import type { AvailabilityPublicationSnapshotV1 } from '@carlinacms/domain-contracts/calendar-channel-capabilities';
import {
  ICalendarIntegrationError,
  createICalendarChannelAdapter,
  createICalendarFeedClient,
  iCalendarAvailabilityCmsModule,
  parseICalendarAvailabilityFeed,
  publishICalendarAvailability
} from '@carlinacms/integration-icalendar/server';

function calendar(...events: string[]) {
  return [
    'BEGIN:VCALENDAR',
    'PRODID:-//Fixture//Availability//EN',
    'VERSION:2.0',
    ...events,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

function event(
  overrides: Partial<{
    uid: string;
    dtstamp: string;
    start: string;
    end: string;
    sequence: string;
    status: string;
    transp: string;
    extra: string[];
  }> = {}
) {
  return [
    'BEGIN:VEVENT',
    `UID:${overrides.uid ?? 'reservation-1@example.test'}`,
    `DTSTAMP:${overrides.dtstamp ?? '20260830T070000Z'}`,
    `SEQUENCE:${overrides.sequence ?? '2'}`,
    `DTSTART;VALUE=DATE:${overrides.start ?? '20260910'}`,
    `DTEND;VALUE=DATE:${overrides.end ?? '20260914'}`,
    `STATUS:${overrides.status ?? 'CONFIRMED'}`,
    `TRANSP:${overrides.transp ?? 'OPAQUE'}`,
    ...(overrides.extra ?? []),
    'END:VEVENT'
  ].join('\r\n');
}

const snapshot: AvailabilityPublicationSnapshotV1 = {
  snapshotVersion: 'availability-publication-snapshot-v1',
  snapshotHash: 'a'.repeat(64),
  generatedAt: '2026-08-30T07:00:00.000Z',
  resourceReference: 'seaside-villa',
  rangeStartDate: '2026-08-30',
  rangeEndDate: '2028-08-30',
  correlationId: 'calendar-publish-1',
  entries: [
    {
      publicationKey: 'airbnb-loop',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      revision: 1,
      updatedAt: '2026-08-30T07:02:00.000Z',
      origin: 'external',
      provenanceSource: 'airbnb-ical'
    },
    {
      publicationKey: 'booking-1',
      startDate: '2026-09-10',
      endDate: '2026-09-14',
      revision: 3,
      updatedAt: '2026-08-30T07:01:02.000Z',
      origin: 'internal'
    }
  ]
};

describe('iCalendar availability integration', () => {
  it('is route- and schema-free and depends only on Core and Calendar', () => {
    expect(iCalendarAvailabilityCmsModule).toMatchObject({
      id: 'icalendar-availability',
      dependencies: [
        { id: 'core', version: '^1.0.0' },
        { id: 'calendar', version: '^1.0.0' }
      ],
      operations: []
    });
  });

  it('normalizes date-only opaque events and omits transparent availability', () => {
    const parsed = parseICalendarAvailabilityFeed(
      calendar(
        event(),
        event({ uid: 'transparent@example.test', transp: 'TRANSPARENT' }),
        event({
          uid: 'cancelled@example.test',
          status: 'CANCELLED',
          transp: 'TRANSPARENT'
        })
      )
    );
    expect(parsed.snapshotVersion).toBe('icalendar-availability-snapshot-v1');
    expect(parsed.snapshotHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events.map((item) => item.providerEventKey)).toEqual(
      [...parsed.events.map((item) => item.providerEventKey)].sort()
    );
    const active = parsed.events.find((item) => item.state === 'active');
    expect(active).toMatchObject({
      providerEventReference: 'reservation-1@example.test',
      iCalendarUid: 'reservation-1@example.test',
      providerSequence: 2,
      startDate: '2026-09-10',
      endDate: '2026-09-14',
      observedAt: '2026-08-30T07:00:00.000Z'
    });
    expect(JSON.stringify(parsed)).not.toContain('summary');
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.events)).toBe(true);
  });

  it('fails closed for timed, recurring, duplicate, ambiguous, and malformed events', () => {
    for (const input of [
      calendar(event({ extra: ['RRULE:FREQ=DAILY;COUNT=2'] })),
      calendar(event(), event()),
      calendar(event({ status: 'DRAFT' })),
      calendar(event({ start: '20260914', end: '20260910' })),
      calendar(
        event().replace(
          'DTSTART;VALUE=DATE:20260910',
          'DTSTART:20260910T120000Z'
        )
      ),
      calendar(event({ extra: ['UID:second@example.test'] })),
      'BEGIN:VCALENDAR\r\nVERSION:1.0\r\nEND:VCALENDAR\r\n'
    ]) {
      expect(() => parseICalendarAvailabilityFeed(input)).toThrowError(
        ICalendarIntegrationError
      );
    }
  });

  it('publishes folded CRLF date-only busy events and suppresses same-source loops', () => {
    const published = publishICalendarAvailability(snapshot, {
      productId: '-//CarlinaCMS//Seaside Villa availability//EN',
      uidDomain: 'calendar.seaside-villa.pl',
      sourceCode: 'airbnb-ical',
      summary: 'Zarezerwowane — Seaside Villa, bez danych gościa'
    });
    expect(published.contentType).toBe('text/calendar; charset=utf-8');
    expect(published.etag).toMatch(/^"[a-f0-9]{64}"$/u);
    expect(published.lastModified).toBe('Sun, 30 Aug 2026 07:01:02 GMT');
    expect(published.body.endsWith('\r\n')).toBe(true);
    expect(published.body).not.toMatch(/(?<!\r)\n/u);
    expect(published.body).toContain('DTSTART;VALUE=DATE:20260910\r\n');
    expect(published.body).toContain('DTEND;VALUE=DATE:20260914\r\n');
    expect(published.body).toContain('STATUS:CONFIRMED\r\nTRANSP:OPAQUE');
    expect(published.body.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(published.body).not.toContain('airbnb-loop');
    expect(published.body).not.toContain('booking-1');
    for (const line of published.body.split('\r\n').filter(Boolean)) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
  });

  it('cancels a slow feed request when the worker signals shutdown', async () => {
    const shutdown = new AbortController();
    const client = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/private/token.ics',
      allowedOrigins: ['https://calendar.example.test'],
      // The client's own timeout is far away; only the shutdown can end it.
      timeoutMilliseconds: 60_000,
      fetch: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    });
    const reading = client.read(undefined, { signal: shutdown.signal });
    shutdown.abort();
    await expect(reading).rejects.toMatchObject({ retryable: true });
  });

  it('classifies an abort after the headers as a retryable feed timeout', async () => {
    const client = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/private/token.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode('BEGIN:VCALENDAR\r\n')
              );
            },
            pull(controller) {
              controller.error(
                new DOMException('The client went away.', 'AbortError')
              );
            }
          }),
          { status: 200, headers: { 'content-type': 'text/calendar' } }
        )
      )
    });
    // The body read rejects with the raw abort reason; direct callers must
    // still receive the feed client's typed, retryable answer.
    await expect(client.read()).rejects.toMatchObject({
      code: 'timeout',
      retryable: true
    });
  });

  it('sends conditional requests and handles a bounded snapshot and 304', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(calendar(event()), {
          status: 200,
          headers: {
            'content-type': 'text/calendar; charset=utf-8',
            etag: '"feed-v1"',
            'last-modified': 'Sun, 30 Aug 2026 07:00:00 GMT'
          }
        })
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 304, headers: { etag: '"feed-v1"' } })
      );
    const client = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/private/token.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: fetchMock,
      userAgent: 'CarlinaCMS/0.6'
    });
    await expect(client.read()).resolves.toMatchObject({
      kind: 'snapshot',
      etag: '"feed-v1"',
      value: { events: expect.any(Array) }
    });
    await expect(
      client.read({
        etag: '"feed-v1"',
        lastModified: 'Sun, 30 Aug 2026 07:00:00 GMT'
      })
    ).resolves.toEqual({ kind: 'not-modified', etag: '"feed-v1"' });
    const second = fetchMock.mock.calls[1]!;
    expect(second[0].toString()).not.toContain('undefined');
    expect(second[1]).toMatchObject({
      redirect: 'manual',
      headers: {
        'if-none-match': '"feed-v1"',
        'if-modified-since': 'Sun, 30 Aug 2026 07:00:00 GMT'
      }
    });
  });

  it('adapts feed snapshots to complete channel reads and 304 responses to empty deltas', async () => {
    const feedClient = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/private/token.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(calendar(event()), {
            status: 200,
            headers: {
              etag: '"feed-v1"',
              'last-modified': 'Sun, 30 Aug 2026 07:00:00 GMT'
            }
          })
        )
        .mockResolvedValueOnce(new Response(null, { status: 304 }))
    });
    const adapter = createICalendarChannelAdapter(feedClient);
    let checkpoints = 0;
    const context = {
      async checkpoint() {
        checkpoints += 1;
      }
    };
    const full = await adapter.synchronize({ mode: 'full' }, context);
    expect(full).toEqual(
      expect.objectContaining({
        mode: 'full',
        coverage: 'complete',
        snapshotHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
        events: expect.any(Array),
        cursor: expect.any(String)
      })
    );
    expect(JSON.parse(full.cursor!)).toEqual({
      version: 1,
      etag: '"feed-v1"',
      lastModified: 'Sun, 30 Aug 2026 07:00:00 GMT'
    });
    await expect(
      adapter.synchronize(
        {
          mode: 'incremental',
          cursor: full.cursor
        },
        context
      )
    ).resolves.toEqual({
      mode: 'incremental',
      coverage: 'delta',
      cursor: full.cursor,
      events: []
    });
    expect(checkpoints).toBe(4);
  });

  it('follows only allowlisted HTTPS redirects and never discloses a URL in errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example.test/feed/token.ics' }
        })
      )
      .mockResolvedValueOnce(new Response(calendar(event()), { status: 200 }));
    const client = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed/token.ics',
      allowedOrigins: [
        'https://calendar.example.test',
        'https://cdn.example.test'
      ],
      fetch: fetchMock
    });
    await expect(client.read()).resolves.toMatchObject({ kind: 'snapshot' });
    const blocked = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed/token.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: 'https://attacker.example/feed.ics' }
        })
      )
    });
    await expect(blocked.read()).rejects.toMatchObject({
      code: 'invalid-config'
    });
    await expect(blocked.read()).rejects.not.toThrow(
      /calendar\.example|attacker\.example|token/u
    );
  });

  it('rejects oversized, HTML, private-address, and retry-classified failures', async () => {
    expect(() =>
      createICalendarFeedClient({
        feedUrl: 'http://calendar.example.test/feed.ics',
        allowedOrigins: ['http://calendar.example.test']
      })
    ).toThrowError(ICalendarIntegrationError);
    expect(() =>
      createICalendarFeedClient({
        feedUrl: 'https://127.0.0.1/feed.ics',
        allowedOrigins: ['https://127.0.0.1']
      })
    ).toThrowError(ICalendarIntegrationError);
    const oversized = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed.ics',
      allowedOrigins: ['https://calendar.example.test'],
      maximumBytes: 8,
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response('123456789', { status: 200 }))
    });
    await expect(oversized.read()).rejects.toMatchObject({
      code: 'feed-too-large',
      retryable: false
    });
    const html = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response('<html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' }
        })
      )
    });
    await expect(html.read()).rejects.toMatchObject({
      code: 'invalid-feed',
      retryable: false
    });
    const throttled = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed.ics',
      allowedOrigins: ['https://calendar.example.test'],
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 429 }))
    });
    await expect(throttled.read()).rejects.toMatchObject({
      code: 'feed-unavailable',
      retryable: true
    });
  });
});
