import { readStarterManifest } from '../../scripts/verification/crm-starter/manifest.mjs';
import { compactCode } from '../helpers/source-contracts';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { materializeProfile } from '../helpers/profile-recipes';

const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const routePrefix = 'src/routes/[locale]/booking';

async function materializedSite() {
  const root = await mkdtemp(
    path.join(tmpdir(), 'carlinacms-booking-public-route-')
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, 'crm-consent-booking');
  return { root, target };
}

describe('generated public Booking route', () => {
  it('materializes only the deliberate localized route files', async () => {
    const feature = (await readStarterManifest(
      packageDirectory,
      'crm-consent-booking'
    )) as { files: readonly { source: string; target: string }[] };
    const routeFiles = feature.files.filter(({ target }) =>
      target.startsWith(`${routePrefix}/`)
    );
    expect(routeFiles.map(({ target }) => target)).toEqual([
      `${routePrefix}/+page.server.ts`,
      `${routePrefix}/+page.svelte`,
      `${routePrefix}/abuse-challenge/+server.ts`
    ]);
    expect(routeFiles.map(({ source }) => source)).toEqual(
      routeFiles.map(({ target }) => target)
    );

    const { root, target } = await materializedSite();
    try {
      for (const routeFile of routeFiles) {
        await expect(
          access(path.join(target, routeFile.target))
        ).resolves.toBeUndefined();
      }
      await expect(
        access(path.join(target, 'src/routes/admin/booking/+page.server.ts'))
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps SSR, legal, protocol, and proof boundaries visible in generated source', async () => {
    const { root, target } = await materializedSite();
    try {
      const page = await readFile(
        path.join(target, `${routePrefix}/+page.server.ts`),
        'utf8'
      );
      const form = await readFile(
        path.join(target, `${routePrefix}/+page.svelte`),
        'utf8'
      );
      const challengeRoute = await readFile(
        path.join(target, `${routePrefix}/abuse-challenge/+server.ts`),
        'utf8'
      );

      expect(compactCode(page)).toContain(
        compactCode("setHeaders({ 'cache-control': 'no-store' })")
      );
      expect(compactCode(page)).toContain(
        compactCode("event.setHeaders({ 'cache-control': 'no-store' })")
      );
      // The route reaches the guest flow, the legal evidence and the database
      // through the site composition; the package owns the coordinators.
      for (const statement of [
        "import { siteComposition } from '$lib/site/server/composition';",
        "import { booking, consent } from '$lib/site/server/selected-contributions';",
        "import { getSiteDatabase } from '$lib/site/server/site-database';"
      ])
        expect(compactCode(page)).toContain(compactCode(statement));
      for (const specifier of [
        '@carlinacms/module-booking/server/contribution',
        '@carlinacms/module-booking/server/public-reservation-coordinator'
      ])
        expect(page).toContain(`from '${specifier}';`);
      // The load and the three actions each resolve the runtime of the route's
      // own locale, so the guest flow runs on that locale's policy.
      expect(
        compactCode(page).split(
          compactCode(
            'bookingPublicReservationRuntime( siteComposition.services(booking), locale )'
          )
        )
      ).toHaveLength(5);
      expect(compactCode(page)).not.toContain(
        compactCode(
          'bookingPublicReservationRuntime( siteComposition.services(booking) )'
        )
      );
      expect(page).toContain('getSiteDatabase()');
      await expect(
        access(
          path.join(
            target,
            'src/lib/site/server/booking-public-reservation-coordinator.ts'
          )
        )
      ).rejects.toThrow();
      expect(compactCode(page)).toContain(
        compactCode('publicCsrfProtector.issue()')
      );
      expect(compactCode(page)).toContain(compactCode('randomUUID()'));
      expect(compactCode(page)).toContain(compactCode("action: '?/offer'"));
      expect(compactCode(page)).toContain(compactCode("action: '?/confirm'"));
      expect(compactCode(page)).toContain(compactCode("stage: 'offer'"));
      expect(compactCode(page)).toContain(compactCode("stage: 'review'"));
      expect(page).toContain('createBookingPublicAvailabilityPageService');
      expect(compactCode(page)).toContain(
        compactCode("offerAction: '?/offer'")
      );
      expect(compactCode(page)).toContain(
        compactCode('offerFields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS')
      );
      expect(compactCode(page)).toContain(
        compactCode('serverNow: new Date().toISOString()')
      );
      expect(compactCode(page)).toContain(compactCode('export const actions'));
      expect(page).toContain('legalDocuments');
      expect(compactCode(page)).toContain(
        compactCode('document.locale !== locale')
      );
      expect(compactCode(page)).toContain(
        compactCode(
          'const evidence = siteComposition.services(consent).evidence'
        )
      );
      expect(page).toContain('evidence.readPublishedDocumentVersion');
      expect(
        page.indexOf('evidence.readPublishedDocumentVersion')
      ).toBeLessThan(page.indexOf('publicCsrfProtector.issue()'));
      expect(compactCode(page)).toContain(
        compactCode("document.requirementCode === 'terms'")
      );
      expect(compactCode(page)).toContain(
        compactCode("expectedKind = document.requirementCode === 'terms'")
      );
      expect(compactCode(page)).toContain(
        compactCode('document.kind !== expectedKind')
      );

      expect(form).toContain(
        '<meta name="robots" content="noindex, nofollow" />'
      );
      expect(form).toContain('method="POST"');
      for (const field of [
        'data.fields.locale',
        'data.offerFields.arrival',
        'data.offerFields.departure',
        'data.offerFields.adults',
        'data.offerFields.children',
        'data.offerFields.pets',
        'data.fields.givenName',
        'data.fields.familyName',
        'data.fields.email',
        'data.fields.phone',
        'data.fields.streetAddress',
        'data.fields.postalCode',
        'data.fields.locality',
        'data.fields.region',
        'data.fields.countryCode',
        'data.fields.specialWishes',
        'data.transportFields.csrf',
        'data.transportFields.idempotencyKey',
        'data.transportFields.honeypot',
        'data.transportFields.abuseProof',
        'document.fields.document_code',
        'document.fields.version_label',
        'document.fields.locale',
        'document.fields.evidence'
      ])
        expect(form).toContain(field);
      expect(form).toContain('BookingAvailabilityPicker');
      expect(form).toContain('BookingQuantityControl');
      expect(form).toContain('BookingOfferCountdown');
      expect(form).toContain('AltchaWidget');
      const hooks = await readFile(
        path.join(target, 'src/hooks.server.ts'),
        'utf8'
      );
      expect(hooks).toContain('createSiteHandle');
      expect(form).toContain('data.abuseChallengeUrl');
      expect(form).toContain('data.offerAbuseChallengeUrl');
      expect(form).toContain('class="booking-form-trap"');
      expect(form).toContain('type="checkbox"');
      expect(form).toContain('value="acknowledged"');
      expect(form).toContain('value="presented"');
      expect(form).toContain('autocomplete="street-address"');
      expect(form).toContain('autocomplete="country"');
      expect(form).toContain("pattern={'[A-Za-z]{2}'}");
      expect(form).toContain('role="alert"');
      expect(form).toContain('aria-invalid=');
      expect(form).toContain('aria-describedby=');
      expect(form).toContain('form?.values?.[field]');
      expect(form).toContain(
        'form?.retryIdempotencyKey ?? data.idempotencyKey'
      );

      expect(page).toContain('guardPublicProtocolRequest');
      expect(compactCode(page)).toContain(
        compactCode('abuseProof: abuse.proofVerifier')
      );
      expect(compactCode(page)).toContain(
        compactCode('bookingAbuseProtection(services)')
      );
      expect(compactCode(page)).toContain(
        compactCode('bookingAbuseProtection(siteComposition.services(booking))')
      );
      expect(compactCode(page)).toContain(compactCode('abuse.challengeUrl('));
      expect(compactCode(page)).toContain(
        compactCode('abuse.fallbackHref(locale)')
      );
      expect(page).not.toContain('booking-abuse-protection');
      expect(compactCode(page)).toContain(
        compactCode('getOperationRegistry()')
      );
      expect(page).toContain('invokeGuardedPublicProtocolOperation');
      expect(page).toContain('retryPublicProtocolRequest');
      expect(page).toContain('publicProtocolBrowserRetryKey');
      expect(page).toContain('BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES');
      expect(page).toContain(
        'BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES'
      );
      expect(page).toContain(
        'BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES'
      );
      expect(page).toContain('BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID');
      expect(page).toContain('BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID');
      expect(page).toContain('publicProtocolReplayCorrelationId');
      expect(page).toContain('replayResumeCookie');
      expect(compactCode(page)).toContain(
        compactCode('publicResume.candidates(correlationId)')
      );
      expect(compactCode(page)).toContain(compactCode("kind: 'rejected'"));
      expect(compactCode(page)).toContain(compactCode("kind: 'unavailable'"));
      expect(page).toContain('recoverPublicReservationResumeCompletion');
      expect(page).toContain('resolvePublicReservationResume');
      expect(page).toContain('previousCarrier');
      expect(page).toContain('carrier');
      expect(page).toContain('clearResumeCookie');
      expect(page).toContain('readUniquePublicProtocolCookie');
      expect(page).toContain('publicResume.cookie.name');
      expect(compactCode(page)).toContain(
        compactCode('publicResume.issue(guarded.correlationId)')
      );
      const resumeIssue = compactCode(page).indexOf(
        compactCode(
          'issuedToken = runtime.configuration.publicResume.issue(guarded.correlationId).token'
        )
      );
      const resumeIssueFailure = compactCode(page).indexOf(
        compactCode("return reportPublicActionUnavailable('configuration')"),
        resumeIssue
      );
      const offerRedirect = compactCode(page).indexOf(
        compactCode('redirect(303, bookingPath(locale));'),
        resumeIssue
      );
      expect(resumeIssue).toBeGreaterThan(-1);
      expect(resumeIssueFailure).toBeGreaterThan(resumeIssue);
      expect(offerRedirect).toBeGreaterThan(resumeIssueFailure);
      expect(compactCode(page)).toContain(
        compactCode('async function configuredBookingActionLocale(')
      );
      expect(compactCode(page)).toContain(
        compactCode('const siteLocale = await getSiteLocale(locale)')
      );
      expect(compactCode(page)).toContain(
        compactCode('async function publishedBookingLegalDocuments(')
      );
      expect(compactCode(page)).toContain(
        compactCode(
          'const legal = legalDocuments(locale, runtime.configuration.policy)'
        )
      );
      expect(compactCode(page)).toContain(
        compactCode('await publishedBookingLegalDocuments(locale, runtime)')
      );
      expect(page).toContain(
        'before any quote, hold, flow, CRM, Consent, or Booking write occurs'
      );
      expect(
        compactCode(page)
          .split(
            compactCode(
              'if (!(await configuredBookingActionLocale(locale, runtime)))'
            )
          )
          .slice(1)
      ).toHaveLength(3);
      for (const [actionName, guardCall] of [
        ['submit', 'guardPublicProtocolRequest'],
        ['offer', 'publicBookingGuard('],
        ['confirm', 'publicBookingGuard(']
      ] as const) {
        const actionStart = page.indexOf(`${actionName}: async (event) => {`);
        const nextAction = page.indexOf('\n  },\n\n  ', actionStart);
        const actionSource = compactCode(
          page.slice(actionStart, nextAction === -1 ? undefined : nextAction)
        );
        expect(
          actionSource.indexOf(
            compactCode('configuredBookingActionLocale(locale, runtime)')
          )
        ).toBeGreaterThan(-1);
        expect(
          actionSource.indexOf(
            compactCode('configuredBookingActionLocale(locale, runtime)')
          )
        ).toBeLessThan(actionSource.indexOf(compactCode(guardCall)));
      }
      expect(
        compactCode(page).indexOf(
          compactCode(
            'recoverPublicReservationResumeCompletion(token, locale, guarded.correlationId'
          )
        )
      ).toBeLessThan(
        compactCode(page).indexOf(
          compactCode(
            'invokeGuardedPublicProtocolOperation<BookingPublicReservationConfirmResult>'
          )
        )
      );
      expect(compactCode(page)).toContain(
        compactCode('return genericActionFailure(429, presentation)')
      );
      expect(compactCode(page)).toContain(
        compactCode("setHeaders({ 'retry-after': retryAfter })")
      );
      expect(page).toContain('createPublicProtocolTransientFailure');
      expect(page).toContain('isBookingPublicReservationTransientFailure');
      expect(page).toContain('verifyPublicReservationHandoff');
      expect(compactCode(page)).toContain(compactCode('proofId: proof.id'));
      expect(compactCode(page)).toContain(compactCode('proofKind: proof.kind'));
      expect(compactCode(page)).toContain(
        compactCode('redirect(303, `${bookingPath(locale)}?submitted=1`)')
      );
      expect(page).toContain('publicProtocolActionFailure');
      expect(page).toContain('preservedFormPresentation');
      expect(page).toContain('BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS');
      expect(compactCode(page)).toContain(
        compactCode('body: { result: { code: result.data.code } }')
      );
      expect(page).not.toContain(
        'reference: result.data.durableHandoffProof.id'
      );
      expect(page).not.toContain('createBookingPublicReservationCoordinator');
      expect(page).not.toContain('BOOKING_INTAKE_EVIDENCE_KEYS_JSON');
      expect(page).not.toContain('BOOKING_PUBLIC_PROTOCOL_HMAC_KEY');
      expect(page).not.toContain('review: resolved.data');
      // The challenge route is a call to Booking's factory; the protocol it
      // runs is pinned by the recipe route tests and the package.
      expect(compactCode(challengeRoute)).toContain(
        compactCode(
          'createBookingAbuseChallenge({ composition: siteComposition, contribution: booking })'
        )
      );
      const challengeFactory = await readFile(
        'packages/modules/booking/src/server/public-routes.ts',
        'utf8'
      );
      expect(challengeFactory).toContain('abuse.issueChallenge(');
      expect(challengeFactory).toContain('abuse.isChallengeRequest(request)');
      expect(challengeFactory).toContain('return issued.response;');
      expect(challengeFactory).not.toContain('booking-abuse-protection');
      expect(challengeFactory).not.toContain('altchaChallengeResponse');
      expect(compactCode(challengeFactory)).toContain(
        compactCode("'cache-control': 'no-store, max-age=0'")
      );
      expect(form).toContain("data.stage === 'offer'");
      expect(form).toContain('data.review.quote.grandTotalMinor');
      expect(form).toContain('data.messageKeys.reviewManualAddress');
      expect(form).not.toContain('publicResume');
      expect(form).not.toContain('carrier');

      const loadSource = page.slice(
        page.indexOf('export const load'),
        page.indexOf('export const actions')
      );
      expect(compactCode(loadSource)).toContain(
        compactCode('resolvePublicReservationResume(token, locale)')
      );
      expect(loadSource).not.toContain('preparePublicReservationResume');
      expect(loadSource).not.toContain('revokePublicReservationResume');
      expect(loadSource).not.toContain(
        'materializeExpiredPublicReservationResumes'
      );
      expect(loadSource).not.toContain('pruneTerminalPublicReservationResumes');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
