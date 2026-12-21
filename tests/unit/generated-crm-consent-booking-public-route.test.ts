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

/** The Booking sources a mounted page factory answers from. */
async function bookingFlowSources() {
  const [page, actions, guard, form] = await Promise.all([
    readFile(
      'packages/modules/booking/src/server/public-booking-page.ts',
      'utf8'
    ),
    readFile(
      'packages/modules/booking/src/server/public-booking-actions.ts',
      'utf8'
    ),
    readFile(
      'packages/modules/booking/src/server/public-booking-guard.ts',
      'utf8'
    ),
    readFile(
      'packages/modules/booking/src/server/public-booking-form.ts',
      'utf8'
    )
  ]);
  return {
    page,
    actions,
    guard,
    form,
    flow: [page, actions, guard, form].join('\n')
  };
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
      // The generated route file is a call to Booking's page factory. The
      // statuses, headers, cookies, redirects and proofs it answers with stay
      // in the package sources read here, and the recipe route tests execute
      // them through this same file.
      const sources = await bookingFlowSources();

      expect(compactCode(sources.page)).toContain(
        compactCode("setHeaders({ 'cache-control': 'no-store' })")
      );
      expect(compactCode(sources.actions)).toContain(
        compactCode("event.setHeaders({ 'cache-control': 'no-store' })")
      );
      // The route reaches the guest flow, the legal evidence and the database
      // through the site composition; the package owns the coordinators.
      for (const statement of [
        "import { createBookingPublicPage } from '@carlinacms/module-booking/server/public-routes';",
        "import { siteComposition } from '#lib/site/server/composition.ts';",
        "import { booking, consent } from '#lib/site/server/selected-contributions.ts';",
        "import { getSiteDatabase } from '#lib/site/server/site-database.ts';",
        "import { getOperationRegistry } from '#lib/site/server/operations.ts';"
      ])
        expect(compactCode(page)).toContain(compactCode(statement));
      for (const wiring of [
        'composition: siteComposition',
        'contribution: booking',
        'database: getSiteDatabase',
        'operationRegistry: getOperationRegistry',
        "flow: 'request'",
        'legalDocuments:'
      ])
        expect(compactCode(page)).toContain(compactCode(wiring));
      expect(page).toContain(
        'export const load = page.load satisfies PageServerLoad;'
      );
      expect(page).toContain(
        'export const actions = page.actions satisfies Actions;'
      );
      for (const specifier of [
        './contribution',
        './public-reservation-coordinator'
      ])
        expect(sources.flow).toContain(`from '${specifier}';`);
      // The page always asks for the guest runtime of the route's locale: one
      // call in the load, one the offer, prepare and confirm actions share,
      // and submit's own. Nothing asks for the locale-free base runtime.
      expect(compactCode(sources.page)).toContain(
        compactCode(
          "bookingPublicReservationRuntime( bookingPublicServices( options, 'Booking is temporarily unavailable.' ), locale )"
        )
      );
      expect(compactCode(sources.actions)).toContain(
        compactCode(
          'bookingPublicReservationRuntime( bookingServices(options), locale )'
        )
      );
      // Three calls, each with the locale: the load, the start offer,
      // prepare and confirm share, and submit's own.
      expect(
        `${sources.page}${sources.actions}`.split(
          'bookingPublicReservationRuntime('
        )
      ).toHaveLength(4);
      expect(compactCode(page)).not.toContain(
        compactCode('bookingPublicReservationRuntime(')
      );
      await expect(
        access(
          path.join(
            target,
            'src/lib/site/server/booking-public-reservation-coordinator.ts'
          )
        )
      ).rejects.toThrow();
      expect(compactCode(sources.page)).toContain(
        compactCode('publicCsrfProtector.issue()')
      );
      expect(compactCode(sources.page)).toContain(compactCode('randomUUID()'));
      expect(compactCode(sources.page)).toContain(
        compactCode("action: '?/offer'")
      );
      for (const action of ["'?/confirm'", "'?/prepare-payment-details'"])
        expect(sources.page).toContain(action);
      expect(compactCode(sources.page)).toContain(
        compactCode("stage: 'offer'")
      );
      expect(compactCode(sources.page)).toContain(
        compactCode("stage: 'review'")
      );
      expect(sources.page).toContain(
        'createBookingPublicAvailabilityPageService'
      );
      expect(compactCode(sources.page)).toContain(
        compactCode("offerAction: '?/offer'")
      );
      expect(compactCode(sources.page)).toContain(
        compactCode('offerFields: BOOKING_PUBLIC_RESERVATION_OFFER_FORM_FIELDS')
      );
      expect(compactCode(sources.page)).toContain(
        compactCode('serverNow: new Date().toISOString()')
      );
      // The generated file assigns the factory's action table; the package
      // chooses the flow's actions.
      expect(compactCode(page)).toContain(
        compactCode('export const actions = page.actions')
      );
      expect(compactCode(sources.page)).toContain(
        compactCode("flow === 'payment'")
      );
      expect(page).toContain('legalDocuments');
      expect(compactCode(page)).toContain(
        compactCode(
          'const evidence = siteComposition.services(consent).evidence'
        )
      );
      expect(page).toContain('evidence.readPublishedDocumentVersion');
      // Every configured document is checked before the page issues a token.
      const legalCheck = sources.page.indexOf(
        'publishedBookingLegalDocuments('
      );
      const csrfIssue = sources.page.indexOf('publicCsrfProtector.issue()');
      expect(legalCheck).toBeGreaterThan(-1);
      expect(csrfIssue).toBeGreaterThan(-1);
      expect(legalCheck).toBeLessThan(csrfIssue);
      expect(compactCode(sources.guard)).toContain(
        compactCode('document.locale !== locale')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode("document.requirementCode === 'terms'")
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode("expectedKind = document.requirementCode === 'terms'")
      );
      expect(compactCode(sources.guard)).toContain(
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

      expect(sources.flow).toContain('guardPublicProtocolRequest');
      expect(compactCode(sources.guard)).toContain(
        compactCode('abuseProof: abuse.proofVerifier')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode('bookingAbuseProtection(services)')
      );
      expect(compactCode(sources.page)).toContain(
        compactCode(
          "bookingAbuseProtection(bookingPublicServices(options, 'Booking is temporarily unavailable.'))"
        )
      );
      expect(compactCode(sources.page)).toContain(
        compactCode('abuse.challengeUrl(')
      );
      expect(compactCode(sources.page)).toContain(
        compactCode('abuse.fallbackHref(locale)')
      );
      expect(sources.flow).not.toContain('booking-abuse-protection');
      expect(compactCode(sources.guard)).toContain(
        compactCode('site.operationRegistry()')
      );
      expect(compactCode(sources.actions)).toContain(
        compactCode('options.operationRegistry()')
      );
      expect(sources.actions).toContain('invokeGuardedPublicProtocolOperation');
      expect(sources.actions).toContain('retryPublicProtocolRequest');
      expect(sources.actions).toContain('publicProtocolBrowserRetryKey');
      expect(sources.actions).toContain(
        'BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES'
      );
      expect(sources.actions).toContain(
        'BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES'
      );
      expect(sources.actions).toContain(
        'BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES'
      );
      expect(sources.actions).toContain(
        'BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID'
      );
      expect(sources.actions).toContain(
        'BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID'
      );
      expect(sources.actions).toContain('publicProtocolReplayCorrelationId');
      expect(sources.guard).toContain('replayResumeCookie');
      expect(compactCode(sources.guard)).toContain(
        compactCode('publicResume.candidates(correlationId)')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode("kind: 'rejected'")
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode("kind: 'unavailable'")
      );
      expect(sources.actions).toContain(
        'recoverPublicReservationResumeCompletion'
      );
      expect(sources.actions).toContain('resolvePublicReservationResume');
      expect(sources.actions).toContain('previousCarrier');
      expect(sources.actions).toContain('carrier');
      expect(sources.guard).toContain('clearResumeCookie');
      expect(sources.guard).toContain('readUniquePublicProtocolCookie');
      expect(sources.guard).toContain('publicResume.cookie.name');
      expect(compactCode(sources.actions)).toContain(
        compactCode('publicResume.issue(guarded.correlationId)')
      );
      const resumeIssue = compactCode(sources.actions).indexOf(
        compactCode(
          'issuedToken = runtime.configuration.publicResume.issue(guarded.correlationId).token'
        )
      );
      const resumeIssueFailure = compactCode(sources.actions).indexOf(
        compactCode("return reportPublicActionUnavailable('configuration')"),
        resumeIssue
      );
      const offerRedirect = compactCode(sources.actions).indexOf(
        compactCode('redirect(303, bookingPath(locale));'),
        resumeIssue
      );
      expect(resumeIssue).toBeGreaterThan(-1);
      expect(resumeIssueFailure).toBeGreaterThan(resumeIssue);
      expect(offerRedirect).toBeGreaterThan(resumeIssueFailure);
      expect(compactCode(sources.guard)).toContain(
        compactCode('async function configuredBookingActionLocale(')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode('const siteLocale = await getSiteLocale(locale)')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode('async function publishedBookingLegalDocuments(')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode(
          'const legal = legalDocuments(locale, runtime.configuration.policy)'
        )
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode(
          'await publishedBookingLegalDocuments(locale, runtime, read)'
        )
      );
      expect(sources.flow).toContain(
        'before any quote, hold, flow, CRM, Consent, Booking, Payments, or Stripe Checkout write occurs'
      );
      // Every action checks the installed locale and the localized legal
      // policy before it reaches the guard: offer, prepare and confirm share
      // one ordered start, and submit builds its own guard after the check.
      const sharedStart = sources.actions.indexOf(
        'async function startGuardedAction('
      );
      const submitStart = sources.actions.indexOf(
        'export function bookingSubmitAction('
      );
      const confirmStart = sources.actions.indexOf(
        'export function bookingConfirmAction('
      );
      expect(sharedStart).toBeGreaterThan(-1);
      expect(submitStart).toBeGreaterThan(sharedStart);
      expect(confirmStart).toBeGreaterThan(submitStart);
      const sharedSource = compactCode(
        sources.actions.slice(sharedStart, submitStart)
      );
      const sharedLocale = sharedSource.indexOf(
        compactCode('configuredBookingActionLocale(')
      );
      const sharedGuard = sharedSource.indexOf(
        compactCode('publicBookingGuard(')
      );
      expect(sharedLocale).toBeGreaterThan(-1);
      expect(sharedGuard).toBeGreaterThan(-1);
      expect(sharedLocale).toBeLessThan(sharedGuard);
      const submitSource = compactCode(
        sources.actions.slice(submitStart, confirmStart)
      );
      const submitLocale = submitSource.indexOf(
        compactCode('configuredBookingActionLocale(')
      );
      const submitGuard = submitSource.indexOf(
        compactCode('guardPublicProtocolRequest(')
      );
      expect(submitLocale).toBeGreaterThan(-1);
      expect(submitGuard).toBeGreaterThan(-1);
      expect(submitLocale).toBeLessThan(submitGuard);
      const recoveryCheck = compactCode(sources.actions).indexOf(
        compactCode(
          'recoverPublicReservationResumeCompletion(token, locale, guarded.correlationId'
        )
      );
      const confirmInvocation = compactCode(sources.actions).indexOf(
        compactCode(
          'invokeGuardedPublicProtocolOperation<BookingPublicReservationConfirmResult>'
        )
      );
      expect(recoveryCheck).toBeGreaterThan(-1);
      expect(confirmInvocation).toBeGreaterThan(-1);
      expect(recoveryCheck).toBeLessThan(confirmInvocation);
      expect(compactCode(sources.form)).toContain(
        compactCode('return genericActionFailure(429, presentation)')
      );
      expect(compactCode(sources.form)).toContain(
        compactCode("setHeaders({ 'retry-after': retryAfter })")
      );
      expect(sources.actions).toContain('createPublicProtocolTransientFailure');
      expect(sources.actions).toContain(
        'isBookingPublicReservationTransientFailure'
      );
      expect(sources.guard).toContain('verifyPublicReservationHandoff');
      expect(compactCode(sources.guard)).toContain(
        compactCode('proofId: proof.id')
      );
      expect(compactCode(sources.guard)).toContain(
        compactCode('proofKind: proof.kind')
      );
      expect(compactCode(sources.actions)).toContain(
        compactCode('redirect(303, `${bookingPath(locale)}?submitted=1`)')
      );
      expect(sources.form).toContain('publicProtocolActionFailure');
      expect(sources.form).toContain('preservedFormPresentation');
      expect(sources.page).toContain(
        'BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS'
      );
      expect(compactCode(sources.actions)).toContain(
        compactCode('body: { result: { code: result.data.code } }')
      );
      expect(sources.flow).not.toContain(
        'reference: result.data.durableHandoffProof.id'
      );
      expect(sources.flow).not.toContain(
        'createBookingPublicReservationCoordinator'
      );
      expect(sources.flow).not.toContain('BOOKING_INTAKE_EVIDENCE_KEYS_JSON');
      expect(sources.flow).not.toContain('BOOKING_PUBLIC_PROTOCOL_HMAC_KEY');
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

      const loadStart = sources.page.indexOf('const load =');
      const loadEnd = sources.page.indexOf('return {');
      expect(loadStart).toBeGreaterThan(-1);
      expect(loadEnd).toBeGreaterThan(loadStart);
      const loadSource = sources.page.slice(loadStart, loadEnd);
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
