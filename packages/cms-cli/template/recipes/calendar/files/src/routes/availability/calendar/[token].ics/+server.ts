import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { publishICalendarAvailability } from '@carlinacms/integration-icalendar/server';
import { hashCalendarBearerToken } from '@carlinacms/module-calendar/server/configuration';
import { siteComposition } from '#lib/site/server/composition.ts';
import { calendar } from '#lib/site/server/selected-contributions.ts';

function civilDate(value: Date, offset: number): string {
  return new Date(
    Date.UTC(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate() + offset
    )
  )
    .toISOString()
    .slice(0, 10);
}

const PRIVATE_FEED_HEADERS = Object.freeze({
  'cache-control': 'private, no-cache',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive'
});

export const GET: RequestHandler = async ({ params, request }) => {
  const tokenHash = hashCalendarBearerToken(params.token);
  const feeds = siteComposition.services(calendar).feeds;
  const feed = tokenHash ? feeds.find(tokenHash) : undefined;
  if (!feed) error(404, 'Calendar feed not found.');
  const now = new Date();
  const correlationId = `ical-feed:${tokenHash.slice(0, 32)}:${now.toISOString().slice(0, 10)}`;
  const result = await feeds.readAvailability(
    Object.freeze({
      resourceReference: feed.resourceReference,
      rangeStartDate: civilDate(now, -feed.rangePastDays),
      rangeEndDate: civilDate(now, feed.rangeFutureDays),
      correlationId
    })
  );
  if (!result.ok) error(503, 'Calendar feed is temporarily unavailable.');
  const publication = publishICalendarAvailability(result.value, {
    productId: feed.productId,
    uidDomain: feed.uidDomain,
    sourceCode: feed.sourceCode,
    summary: feed.summary
  });
  if (request.headers.get('if-none-match') === publication.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ...PRIVATE_FEED_HEADERS,
        etag: publication.etag
      }
    });
  }
  return new Response(publication.body, {
    headers: {
      ...PRIVATE_FEED_HEADERS,
      'content-type': publication.contentType,
      'content-disposition': 'inline; filename="availability.ics"',
      etag: publication.etag,
      'last-modified': publication.lastModified
    }
  });
};
