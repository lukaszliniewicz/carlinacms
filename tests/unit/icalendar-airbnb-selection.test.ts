import { describe, expect, it, vi } from 'vitest';
import {
  createICalendarChannelAdapter,
  createICalendarFeedClient,
  parseICalendarAvailabilityFeed
} from '@carlinacms/integration-icalendar/server';

const productId = '-//Airbnb Inc//Hosting Calendar 1.0//EN';
const reservationDescription =
  'DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/details/TESTBOOKING1\\nPhone Number: synthetic-private-data';

function event(uid: string, start: string, end: string, ...fields: string[]) {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}@airbnb.test`,
    'DTSTAMP:20261015T000000Z',
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    ...fields,
    'END:VEVENT'
  ].join('\r\n');
}

function feed(...events: string[]) {
  return [
    'BEGIN:VCALENDAR',
    `PRODID:${productId}`,
    'VERSION:2.0',
    ...events,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

const reserved = event(
  'reservation-1',
  '20261223',
  '20261228',
  'SUMMARY:Reserved',
  reservationDescription
);
const blocked = event(
  'blocked-1',
  '20261231',
  '20270102',
  'SUMMARY:Airbnb (Not available)'
);

describe('explicit Airbnb reservation selection', () => {
  it('keeps reservations, removes known unavailable events and preserves the generic default', () => {
    const input = feed(
      reserved,
      blocked,
      event(
        'blocked-2',
        '20270712',
        '20271016',
        'SUMMARY:Airbnb (Not available)'
      )
    );
    const all = parseICalendarAvailabilityFeed(input);
    expect(parseICalendarAvailabilityFeed(input, 'all-events')).toEqual(all);
    expect(all.events).toHaveLength(3);
    const selected = parseICalendarAvailabilityFeed(
      input,
      'airbnb-reservations'
    );
    expect(selected.events).toHaveLength(1);
    expect(selected.events[0]).toMatchObject({
      startDate: '2026-12-23',
      endDate: '2026-12-28',
      state: 'active'
    });
    expect(selected.snapshotHash).not.toBe(all.snapshotHash);
    expect(JSON.stringify(selected)).not.toMatch(
      /Reserved|SUMMARY|DESCRIPTION|hosting\/reservations|TESTBOOKING1|synthetic-private-data/u
    );
  });

  it('accepts an explicit cancellation without reservation display fields', () => {
    const input = feed(
      event('reservation-1', '20261223', '20261228', 'STATUS:CANCELLED')
    );
    expect(
      parseICalendarAvailabilityFeed(input, 'airbnb-reservations').events[0]
    ).toMatchObject({ state: 'cancelled' });
  });

  it.each([
    feed(reserved).replace(productId, '-//Other provider//EN'),
    feed(reserved).replace(
      'SUMMARY:Reserved',
      'SUMMARY:Unknown provider shape'
    ),
    feed(reserved).replace('www.airbnb.com', 'www.airbnb.com.attacker.test'),
    feed(reserved).replace('/hosting/reservations/details/', '/other/'),
    feed(reserved).replace(
      'SUMMARY:Reserved',
      'SUMMARY:Airbnb (Not available)'
    ),
    feed(event('unknown', '20261223', '20261228', 'SUMMARY:Reserved')),
    feed(
      reserved,
      event(
        'reservation-1',
        '20261231',
        '20270102',
        'SUMMARY:Airbnb (Not available)'
      )
    )
  ])(
    'rejects an ambiguous provider shape instead of silently dropping inventory',
    (input) => {
      expect(() =>
        parseICalendarAvailabilityFeed(input, 'airbnb-reservations')
      ).toThrow('iCalendar availability integration failed.');
    }
  );

  it('rejects unsupported configuration values', () => {
    expect(() =>
      createICalendarFeedClient({
        feedUrl: 'https://calendar.example.test/feed.ics',
        allowedOrigins: ['https://calendar.example.test'],
        // @ts-expect-error Exercise runtime input validation.
        eventSelection: 'reserved'
      })
    ).toThrow('iCalendar availability integration failed.');
  });

  it('forces a fresh complete snapshot when selection changes, then retains conditional requests', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(feed(reserved, blocked), {
          status: 200,
          headers: { etag: '"unchanged-provider-body"' }
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const client = createICalendarFeedClient({
      feedUrl: 'https://calendar.example.test/feed.ics',
      allowedOrigins: ['https://calendar.example.test'],
      eventSelection: 'airbnb-reservations',
      fetch: fetchMock
    });
    const adapter = createICalendarChannelAdapter(client);
    const context = { checkpoint: async () => {} };
    await expect(
      adapter.synchronize(
        {
          mode: 'incremental',
          cursor: JSON.stringify({
            version: 1,
            etag: '"unchanged-provider-body"'
          })
        },
        context
      )
    ).rejects.toMatchObject({ code: 'full-sync-required' });
    expect(fetchMock).not.toHaveBeenCalled();
    const full = await adapter.synchronize({ mode: 'full' }, context);
    expect(full.coverage).toBe('complete');
    expect(full.events).toHaveLength(1);
    expect(JSON.parse(full.cursor!)).toMatchObject({
      snapshotProfile: 'airbnb-reservations-v1'
    });
    const unchanged = await adapter.synchronize(
      { mode: 'incremental', cursor: full.cursor },
      context
    );
    expect(unchanged).toMatchObject({ coverage: 'delta', events: [] });
    expect(fetchMock.mock.calls[0]![1]!.headers).not.toHaveProperty(
      'if-none-match'
    );
    expect(fetchMock.mock.calls[1]![1]!.headers).toHaveProperty(
      'if-none-match',
      '"unchanged-provider-body"'
    );
    const generic = createICalendarChannelAdapter({ read: vi.fn() });
    await expect(
      generic.synchronize({ mode: 'incremental', cursor: full.cursor }, context)
    ).rejects.toMatchObject({ code: 'full-sync-required' });
  });
});
