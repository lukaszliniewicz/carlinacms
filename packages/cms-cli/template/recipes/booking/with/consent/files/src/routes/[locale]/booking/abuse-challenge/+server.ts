import type { RequestHandler } from './$types';
import { getSiteLocale } from '@carlinacms/sveltekit/server/locale';
import { bookingAbuseProtection } from '@carlinacms/module-booking/server/contribution';
import { siteComposition } from '$lib/site/server/composition';
import { booking } from '$lib/site/server/selected-contributions';

const noStoreHeaders = Object.freeze({
  'cache-control': 'no-store, max-age=0',
  'x-content-type-options': 'nosniff'
});

function rejected(
  status: 400 | 403 | 404 | 429 | 503,
  retryAfterSeconds?: number
): Response {
  return new Response(null, {
    status,
    headers: {
      ...noStoreHeaders,
      ...(retryAfterSeconds === undefined
        ? {}
        : { 'retry-after': String(retryAfterSeconds) })
    }
  });
}

export const GET = (async ({ getClientAddress, params, request, url }) => {
  try {
    const locale = params.locale;
    if (!locale || !(await getSiteLocale(locale))) return rejected(404);
    const abuse = bookingAbuseProtection(siteComposition.services(booking));
    if (!abuse.isChallengeRequest(request)) return rejected(403);
    const protocols = url.searchParams.getAll('protocol');
    const protocolId = protocols[0];
    if (protocols.length !== 1 || !abuse.isProtocolId(protocolId))
      return rejected(400);
    const issued = await abuse.issueChallenge({
      protocolId,
      partition: `ip:${getClientAddress()}`
    });
    if (issued.kind === 'rate-limited')
      return rejected(429, issued.retryAfterSeconds);
    return issued.response;
  } catch {
    return rejected(503);
  }
}) satisfies RequestHandler;
