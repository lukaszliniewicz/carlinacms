import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import { solveChallenge } from 'altcha-lib';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import path from 'node:path';

export function createPublicVerification(context) {
  const {
    assert,
    bookingPublicFixture,
    compareBinary,
    consentContentHash,
    database,
    includesBooking,
    includesCalendar,
    includesConsent,
    includesPayments,
    isCombined,
    isStripeCheckout,
    pnpm,
    queryDatabase,
    siteDirectory,
    verifyDevAdmin,
    verifyWorkers,
    withServer
  } = context;

  /*
   * The Calendar contribution reads its settings when the site composes, so
   * readiness fails without them. No channel, credential or export is
   * configured; the key ring is the one setting with a value.
   */
  const calendarEnvironment = includesCalendar
    ? {
        CALENDAR_CHANNELS_JSON: '[]',
        CALENDAR_CREDENTIALS_JSON: '[]',
        CALENDAR_ICALENDAR_EXPORTS_JSON: '[]',
        CALENDAR_PROTECTED_ACTIVE_KEY_ID: 'calendar-active',
        CALENDAR_PROTECTED_KEYS_JSON: JSON.stringify([
          {
            id: 'calendar-active',
            key: Buffer.alloc(32, 31).toString('base64url')
          }
        ])
      }
    : {};

  /*
   * The engine's admin/[...path] route answers every /admin path, so the admin
   * layout redirects an anonymous request before any screen is resolved. A
   * screen is absent when no route file serves it and anonymous callers are
   * only ever sent to sign-in.
   */
  async function assertAdminScreenAbsent(origin, pathname, label) {
    const response = await fetch(`${origin}${pathname}`, {
      redirect: 'manual'
    });
    // A deeper screen, such as admin/booking/reservations, leaves this path
    // to the engine route; only a route file in the directory itself serves it.
    let routeFile = false;
    for (const file of ['+page.svelte', '+page.server.ts', '+server.ts']) {
      try {
        await access(path.join(siteDirectory, 'src', 'routes', pathname, file));
        routeFile = true;
      } catch {
        // Absent.
      }
    }
    assert(
      response.status === 303 &&
        response.headers.get('location')?.endsWith('/admin/login') &&
        !routeFile,
      `Generated profile unexpectedly mounted a ${label} admin route (${response.status}${routeFile ? ', route file present' : ''}).`
    );
  }

  function decodeHtmlAttribute(value) {
    return value
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  }

  function inputElementByName(html, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return html.match(
      new RegExp(`<input\\b[^>]*\\bname="${escaped}"[^>]*>`, 'u')
    )?.[0];
  }

  function hiddenInputValue(html, name) {
    const input = inputElementByName(html, name);
    const value = input?.match(/\bvalue="([^"]*)"/u)?.[1];
    assert(
      value !== undefined,
      `Generated Booking form is missing hidden field ${name}.`
    );
    return decodeHtmlAttribute(value);
  }

  async function bookingAbuseToken(origin, protocolId) {
    const challengeResponse = await fetch(
      `${origin}/en/booking/abuse-challenge?protocol=${encodeURIComponent(protocolId)}`,
      {
        headers: {
          accept: 'application/json',
          referer: `${origin}/en/booking`,
          'sec-fetch-site': 'same-origin'
        }
      }
    );
    assert(
      challengeResponse.status === 200,
      `Generated Booking abuse challenge for ${protocolId} returned ${challengeResponse.status}.`
    );
    const challenge = await challengeResponse.json();
    const solution = await solveChallenge({
      challenge,
      deriveKey,
      timeout: 90_000
    });
    assert(
      solution,
      `Generated Booking abuse challenge for ${protocolId} was not solvable.`
    );
    return Buffer.from(
      JSON.stringify({ challenge, solution }),
      'utf8'
    ).toString('base64');
  }

  async function assertPublicAndPrivateBoundaries() {
    const placeholderEnvironment = {
      DATABASE_URL: database.url,
      ...(includesBooking
        ? {
            BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
            BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
              'replace-with-internal-recipient',
            BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN:
              'replace-with-message-id-domain',
            BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
            BOOKING_LEGAL_HOLD_REASON_CODE:
              'replace-with-controller-owned-reason-code',
            BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'replace-with-active-key-id',
            BOOKING_INTAKE_EVIDENCE_KEYS_JSON:
              '[{"id":"replace-with-active-key-id","key":"replace-with-a-distinct-base64url-32-byte-or-longer-key"}]'
          }
        : {}),
      CRM_DEFAULT_PHONE_COUNTRY: 'PL',
      CRM_LOOKUP_ACTIVE_KEY_ID: 'replace-with-active-key-id',
      CRM_LOOKUP_KEYS_JSON:
        '[{"id":"replace-with-active-key-id","key":"replace-with-a-base64url-32-byte-or-longer-key"}]',
      CRM_RECTIFICATION_HMAC_KEY:
        'replace-with-a-distinct-base64url-32-byte-or-longer-key',
      ...(includesConsent
        ? {
            CONSENT_LEGAL_HOLD_REASON_CODE:
              'replace-with-controller-owned-reason-code',
            CONSENT_CSRF_ACTIVE_KEY_ID: 'replace-with-active-key-id',
            CONSENT_CSRF_KEYS_JSON:
              '[{"id":"replace-with-active-key-id","key":"replace-with-a-distinct-base64url-32-byte-or-longer-key"}]',
            CONSENT_PUBLIC_PROTOCOL_HMAC_KEY:
              'replace-with-a-distinct-base64url-32-byte-or-longer-key',
            CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'replace-with-active-key-id',
            CONSENT_SUBJECT_TOKEN_KEYS_JSON:
              '[{"id":"replace-with-active-key-id","key":"replace-with-a-distinct-base64url-32-byte-or-longer-key"}]'
          }
        : {})
    };
    await withServer(placeholderEnvironment, async (origin) => {
      const health = await fetch(`${origin}/healthz`);
      assert(
        health.status === 503,
        `Placeholder CRM configuration returned health ${health.status}, expected 503.`
      );
      assert(
        JSON.stringify(await health.json()) ===
          JSON.stringify({ status: 'unavailable' }),
        'Health failure response is not terse.'
      );
      const publicPage = await fetch(`${origin}/en`);
      assert(
        publicPage.status === 200,
        `Public page failed while CRM configuration was missing: ${publicPage.status}.`
      );
      const admin = await fetch(`${origin}/admin/crm`, { redirect: 'manual' });
      assert(
        [302, 303, 401, 403].includes(admin.status),
        `Anonymous CRM admin route returned ${admin.status}.`
      );
      await assertAdminScreenAbsent(origin, '/admin/booking', 'Booking');
      if (includesBooking) {
        const publicBooking = await fetch(`${origin}/en/booking`, {
          headers: { accept: 'text/html' }
        });
        assert(
          isCombined
            ? publicBooking.status === 503 &&
                publicBooking.headers.get('cache-control') === 'no-store'
            : publicBooking.status === 404,
          `Generated profile returned an unexpected public Booking placeholder status (${publicBooking.status}).`
        );
      }
      if (includesConsent) {
        const consentAdmin = await fetch(`${origin}/admin/consent`, {
          redirect: 'manual'
        });
        assert(
          [302, 303, 401, 403].includes(consentAdmin.status),
          `Anonymous Consent admin route returned ${consentAdmin.status}.`
        );
      }
    });

    const lookupKey = Buffer.alloc(32, 7).toString('base64url');
    const rectificationKey = Buffer.alloc(32, 9).toString('base64url');
    const validEnvironment = {
      DATABASE_URL: database.url,
      ...(includesBooking
        ? {
            BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
            BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
              'booking-internal@example.invalid',
            BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN:
              'booking-verifier.example.invalid',
            BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
            BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
            BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-active',
            BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
              {
                id: 'booking-active',
                key: Buffer.alloc(32, 16).toString('base64url')
              },
              {
                id: 'booking-retiring',
                key: Buffer.alloc(32, 17).toString('base64url')
              }
            ]),
            ...(isCombined
              ? {
                  ALTCHA_MASTER_SECRET: Buffer.alloc(32, 23).toString(
                    'base64url'
                  ),
                  BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
                    en: '/en/contact'
                  }),
                  BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID:
                    'booking-public-csrf-active',
                  BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
                    {
                      id: 'booking-public-csrf-active',
                      key: Buffer.alloc(32, 19).toString('base64url')
                    },
                    {
                      id: 'booking-public-csrf-retiring',
                      key: Buffer.alloc(32, 20).toString('base64url')
                    }
                  ]),
                  BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: Buffer.alloc(
                    32,
                    18
                  ).toString('base64url'),
                  BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '120',
                  BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
                  BOOKING_PUBLIC_RESERVATION_POLICY_VERSION:
                    'booking-public-v1',
                  BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
                    bookingPublicFixture.resourceId,
                  BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID:
                    'booking-public-reservation-v1',
                  BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE:
                    'terms-and-conditions',
                  BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
                  BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
                  BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID:
                    'booking-public-resume-active',
                  BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
                    {
                      id: 'booking-public-resume-active',
                      key: Buffer.alloc(32, 21).toString('base64url')
                    },
                    {
                      id: 'booking-public-resume-retiring',
                      key: Buffer.alloc(32, 22).toString('base64url')
                    }
                  ]),
                  BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE:
                    'privacy-policy',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL:
                    '2026-08-01',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en'
                }
              : {})
          }
        : {}),
      CRM_DEFAULT_PHONE_COUNTRY: 'PL',
      CRM_LOOKUP_ACTIVE_KEY_ID: 'active',
      CRM_LOOKUP_KEYS_JSON: JSON.stringify([{ id: 'active', key: lookupKey }]),
      CRM_RECTIFICATION_HMAC_KEY: rectificationKey,
      ...(includesConsent
        ? {
            CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
            CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-active',
            CONSENT_CSRF_KEYS_JSON: JSON.stringify([
              {
                id: 'consent-csrf-active',
                key: Buffer.alloc(32, 12).toString('base64url')
              },
              {
                id: 'consent-csrf-retiring',
                key: Buffer.alloc(32, 13).toString('base64url')
              }
            ]),
            CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: Buffer.alloc(32, 14).toString(
              'base64url'
            ),
            CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-active',
            CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
              {
                id: 'consent-active',
                key: Buffer.alloc(32, 11).toString('base64url')
              },
              {
                id: 'consent-retiring',
                key: Buffer.alloc(32, 15).toString('base64url')
              }
            ])
          }
        : {}),
      ...(isStripeCheckout
        ? {
            STRIPE_CHECKOUT_MODE: 'test',
            STRIPE_CHECKOUT_RESTRICTED_API_KEY: 'rk_test_verifier',
            STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET: 'whsec_current_verifier',
            STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: 'whsec_previous_verifier',
            STRIPE_CHECKOUT_SUCCESS_URL:
              'https://example.invalid/booking/payment/complete',
            STRIPE_CHECKOUT_CANCEL_URL:
              'https://example.invalid/booking/payment/cancel',
            // The fixture's required deposit is due within one hour. The payment
            // hold covers that exact business deadline without relying on Stripe's
            // rounded 24-hour upper boundary; adapter unit tests own both limits.
            STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: '3600',
            STRIPE_CHECKOUT_PRODUCT_LABEL: 'Reservation payment'
          }
        : {}),
      ...calendarEnvironment
    };
    await withServer(validEnvironment, async (origin) => {
      const health = await fetch(`${origin}/healthz`);
      assert(
        health.status === 200,
        `Valid CRM configuration returned health ${health.status}.`
      );
      assert(
        JSON.stringify(await health.json()) ===
          JSON.stringify({ status: 'ok' }),
        'Healthy response is not terse.'
      );
      const publicPage = await fetch(`${origin}/en`);
      assert(
        publicPage.status === 200,
        `Public page failed with valid CRM configuration: ${publicPage.status}.`
      );
      const privacySettings = await fetch(`${origin}/en/privacy-settings`, {
        headers: { accept: 'text/html' }
      });
      if (!includesConsent) {
        assert(
          privacySettings.status === 404,
          `CRM-only profile unexpectedly mounted privacy settings (${privacySettings.status}).`
        );
        const absentLegalDocument = await fetch(
          `${origin}/en/privacy-documents/verification-notice/v1`,
          { headers: { accept: 'text/html' } }
        );
        assert(
          absentLegalDocument.status === 404,
          `CRM-only profile unexpectedly mounted legal documents (${absentLegalDocument.status}).`
        );
      } else {
        assert(
          privacySettings.status === 200,
          `Necessary-only privacy settings route returned ${privacySettings.status}.`
        );
        assert(
          (privacySettings.headers.getSetCookie?.() ?? []).length === 0,
          'Necessary-only privacy settings unexpectedly issued subject or CSRF cookies.'
        );
        const privacySettingsBody = await privacySettings.text();
        assert(
          privacySettingsBody.includes('noindex, nofollow') &&
            privacySettingsBody.includes('consent.preferences.title') &&
            privacySettingsBody.includes(
              'consent.preferences.necessaryOnlyConfigured'
            ),
          'Necessary-only privacy settings did not render the guarded, neutral preference surface.'
        );
        const exactV1 = await fetch(
          `${origin}/en/privacy-documents/verification-notice/v1`,
          {
            headers: { accept: 'text/html' }
          }
        );
        assert(
          exactV1.status === 200,
          `Published v1 legal document returned ${exactV1.status}.`
        );
        assert(
          (exactV1.headers.getSetCookie?.() ?? []).length === 0,
          'Versioned legal-document route unexpectedly issued cookies.'
        );
        const exactV1Body = await exactV1.text();
        assert(
          exactV1Body.includes('Verification notice version one') &&
            exactV1Body.includes(
              '<p>Immutable verification notice version one.</p>'
            ) &&
            exactV1Body.includes('noindex, nofollow') &&
            !exactV1Body.includes('Verification notice version two') &&
            !exactV1Body.includes('verification-notice-document') &&
            !exactV1Body.includes('verification-notice-v1-en'),
          'Versioned legal-document route did not project the exact public v1 document safely.'
        );
        const exactV2 = await fetch(
          `${origin}/en/privacy-documents/verification-notice/v2`,
          {
            headers: { accept: 'text/html' }
          }
        );
        assert(
          exactV2.status === 200,
          `Published v2 legal document returned ${exactV2.status}.`
        );
        const exactV2Body = await exactV2.text();
        assert(
          exactV2Body.includes('Verification notice version two') &&
            exactV2Body.includes(
              '<p>Current verification notice version two.</p>'
            ),
          'Versioned legal-document route did not render the current v2 document.'
        );
        const missingDocument = await fetch(
          `${origin}/en/privacy-documents/verification-notice/missing`,
          {
            headers: { accept: 'text/html' }
          }
        );
        assert(
          missingDocument.status === 404,
          `Missing legal document returned ${missingDocument.status}.`
        );
        const wrongLocale = await fetch(
          `${origin}/pl/privacy-documents/verification-notice/v1`,
          {
            headers: { accept: 'text/html' }
          }
        );
        assert(
          wrongLocale.status === 404,
          `Unavailable localized legal document returned ${wrongLocale.status}.`
        );
        const disabledPreferenceSubmission = await fetch(
          `${origin}/en/privacy-settings/submit`,
          {
            method: 'POST',
            headers: {
              accept: 'text/html',
              'content-type': 'application/x-www-form-urlencoded',
              origin
            },
            body: 'consent.preference.replace=disabled'
          }
        );
        assert(
          disabledPreferenceSubmission.status === 404,
          `Necessary-only preference submission returned ${disabledPreferenceSubmission.status}, expected 404.`
        );
      }
      const openApi = await fetch(`${origin}/api/v1/openapi.json`);
      const openApiBody = await openApi.json();
      const openApiOperations = Object.entries(
        openApiBody?.paths ?? {}
      ).flatMap(([route, methods]) =>
        Object.values(methods ?? {}).map((operation) => ({ route, operation }))
      );
      assert(
        openApi.status === 200 &&
          openApiOperations.every(({ route, operation }) => {
            const identifiers = [
              route,
              operation?.operationId,
              operation?.['x-carlinacms-operation-id'],
              ...(operation?.tags ?? [])
            ].filter((value) => typeof value === 'string');
            return identifiers.every(
              (value) =>
                !/(?:^|[./_-])(?:crm|consent|booking|payments)(?:[./_-]|$)/iu.test(
                  value
                )
            );
          }),
        'OpenAPI exposed a private CRM, Consent, Booking, or Payments operation.'
      );
      assert(
        openApiOperations.every(
          ({ route }) => !route.includes('/privacy-documents/')
        ),
        'OpenAPI unexpectedly exposed the generated legal-document route.'
      );
      const sitemap = await fetch(`${origin}/sitemap.xml`);
      const sitemapBody = await sitemap.text();
      assert(
        sitemap.status === 200 && !sitemapBody.includes('/privacy-documents/'),
        'Sitemap unexpectedly exposed generated legal-document versions.'
      );
      const discovery = await fetch(`${origin}/.well-known/opencode`);
      const discoveryBody = await discovery.json();
      const discoveryServers = Object.values(discoveryBody?.mcp ?? {});
      assert(
        discovery.status === 200 &&
          discoveryServers.length === 1 &&
          discoveryServers.every(
            (server) =>
              server?.type === 'remote' &&
              server?.url === `${origin}/api/mcp` &&
              server?.enabled === true
          ),
        'OpenCode discovery exposed an unexpected CRM endpoint.'
      );
      const unauthenticatedMcp = await fetch(`${origin}/api/mcp`);
      const mcpBody = await unauthenticatedMcp.json();
      assert(
        unauthenticatedMcp.status === 401 &&
          !Array.isArray(mcpBody?.tools) &&
          !Array.isArray(mcpBody?.operations),
        'MCP exposed operations to anonymous callers.'
      );
      await assertAdminScreenAbsent(origin, '/admin/booking', 'Booking');
      if (includesPayments) {
        for (const paymentPath of [
          '/en/payments',
          '/payments',
          '/api/payments',
          '/api/payments/webhook'
        ]) {
          const paymentRoute = await fetch(`${origin}${paymentPath}`, {
            redirect: 'manual'
          });
          assert(
            paymentRoute.status === 404,
            `Generated Payments profile unexpectedly mounted ${paymentPath} (${paymentRoute.status}).`
          );
        }
        if (isStripeCheckout) {
          for (const stripePath of [
            '/en/booking/payment/complete',
            '/en/booking/payment/cancel'
          ]) {
            const stripeRoute = await fetch(`${origin}${stripePath}`, {
              redirect: 'manual'
            });
            const body = await stripeRoute.text();
            assert(
              stripeRoute.status === 200,
              `Generated Stripe Checkout status route ${stripePath} returned ${stripeRoute.status}.`
            );
            assert(
              stripeRoute.headers.get('cache-control') === 'no-store',
              `Generated Stripe Checkout status route ${stripePath} is cacheable.`
            );
            assert(
              stripeRoute.headers.get('x-robots-tag') === 'noindex, nofollow',
              `Generated Stripe Checkout status route ${stripePath} is indexable.`
            );
            assert(
              body.includes('payment-status-title'),
              `Generated Stripe Checkout status route ${stripePath} omitted its bounded presentation.`
            );
            assert(
              !body.includes('providerAttemptReference') &&
                !body.includes('providerEventReference'),
              `Generated Stripe Checkout status route ${stripePath} leaked provider evidence.`
            );
          }
          for (const stripePath of [
            '/en/booking/payment/return',
            '/booking/payment/complete',
            '/booking/payment/cancel',
            '/booking/payment/return',
            '/stripe/webhook'
          ]) {
            const stripeRoute = await fetch(`${origin}${stripePath}`, {
              redirect: 'manual'
            });
            assert(
              stripeRoute.status === 404,
              `Generated Stripe Checkout profile unexpectedly mounted ${stripePath} (${stripeRoute.status}).`
            );
          }
          const webhookGet = await fetch(`${origin}/api/stripe/webhook`, {
            redirect: 'manual'
          });
          assert(
            webhookGet.status === 405,
            `Generated Stripe Checkout webhook accepts GET (${webhookGet.status}).`
          );
          const unsignedWebhook = await fetch(`${origin}/api/stripe/webhook`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
            redirect: 'manual'
          });
          assert(
            unsignedWebhook.status === 400,
            `Generated Stripe Checkout webhook accepted an unsigned payload (${unsignedWebhook.status}).`
          );
          assert(
            unsignedWebhook.headers.get('cache-control') === 'no-store',
            'Generated Stripe Checkout webhook rejection is cacheable.'
          );
        }
      }
      if (includesBooking) {
        const absentPublicBooking = await fetch(`${origin}/en/booking`, {
          headers: { accept: 'text/html' }
        });
        if (isCombined) {
          assert(
            absentPublicBooking.status === 200,
            `Generated combined profile Booking route returned ${absentPublicBooking.status}.`
          );
          const bookingBody = await absentPublicBooking.text();
          const bookingCookies =
            absentPublicBooking.headers.getSetCookie?.() ?? [];
          assert(
            bookingCookies.length === 1,
            'Generated Booking GET did not issue exactly one CSRF cookie.'
          );
          assert(
            bookingCookies[0].startsWith('carlinacms_booking_csrf='),
            'Generated Booking GET issued an unexpected cookie.'
          );
          assert(
            bookingBody.includes('noindex, nofollow'),
            'Generated Booking route is not noindex/nofollow.'
          );
          assert(
            !bookingBody.includes('booking-public-reservation-v1'),
            'Generated Booking route leaked the private system actor identifier.'
          );
          assert(
            !bookingBody.includes(bookingPublicFixture.resourceId),
            'Generated Booking route leaked the configured resource identifier.'
          );

          const futureArrival = new Date();
          futureArrival.setUTCDate(futureArrival.getUTCDate() + 370);
          const futureDeparture = new Date(futureArrival);
          futureDeparture.setUTCDate(futureDeparture.getUTCDate() + 2);
          const bookingArrival = futureArrival.toISOString().slice(0, 10);
          const bookingDeparture = futureDeparture.toISOString().slice(0, 10);
          // Keep the offer-stage sentinel within the date input's ten-character
          // presentation bound; the same opaque value is safe in the later
          // confirmation email field, where it remains bounded and non-PII.
          const replaySentinel = `x${randomUUID().slice(0, 8)}`;
          const cookieJar = new Map();
          const absorbSetCookies = (setCookies) => {
            for (const setCookie of setCookies) {
              const pair = setCookie.split(';', 1)[0];
              const separator = pair.indexOf('=');
              if (separator <= 0) continue;
              const name = pair.slice(0, separator);
              const value = pair.slice(separator + 1);
              if (
                value === '' ||
                /(?:^|;)\s*Max-Age=0(?:;|$)/iu.test(setCookie)
              )
                cookieJar.delete(name);
              else cookieJar.set(name, value);
            }
          };
          const cookieHeader = () =>
            [...cookieJar.entries()]
              .map(([name, value]) => `${name}=${value}`)
              .join('; ');
          absorbSetCookies(bookingCookies);
          assert(
            cookieJar.has('carlinacms_booking_csrf'),
            'Generated Booking GET did not populate its CSRF cookie.'
          );
          assert(
            inputElementByName(bookingBody, 'legal.terms.document_code') ===
              undefined &&
              inputElementByName(bookingBody, 'legal.privacy.document_code') ===
                undefined,
            'Generated Booking offer form rendered confirmation legal inputs.'
          );
          assert(
            inputElementByName(bookingBody, 'booking_contact_company') !==
              undefined,
            'Generated Booking offer form omitted its honeypot transport field.'
          );
          assert(
            bookingBody.includes('name="booking_abuse_proof"'),
            'Generated Booking offer form omitted its active abuse-proof transport field.'
          );
          const invalidOffer = new URLSearchParams({
            locale: 'en',
            arrival: bookingArrival,
            departure: replaySentinel,
            adults: '2',
            children: '0',
            pets: '0',
            booking_contact_company: '',
            booking_csrf_token: hiddenInputValue(
              bookingBody,
              'booking_csrf_token'
            ),
            booking_idempotency_key: hiddenInputValue(
              bookingBody,
              'booking_idempotency_key'
            )
          });
          const offerBooking = async (
            body = invalidOffer,
            cookies = cookieHeader()
          ) => {
            const protectedBody = new URLSearchParams(body);
            protectedBody.set(
              'booking_abuse_proof',
              await bookingAbuseToken(
                origin,
                'booking.public-reservation.offer'
              )
            );
            const response = await fetch(`${origin}/en/booking?/offer`, {
              method: 'POST',
              redirect: 'manual',
              headers: {
                accept: 'text/html',
                'content-type': 'application/x-www-form-urlencoded',
                cookie: cookies,
                origin,
                'sec-fetch-site': 'same-origin'
              },
              body: protectedBody
            });
            absorbSetCookies(response.headers.getSetCookie?.() ?? []);
            return response;
          };
          const initialOfferCookieHeader = cookieHeader();
          const invalidResponse = await offerBooking(
            invalidOffer,
            initialOfferCookieHeader
          );
          const invalidBody = await invalidResponse.text();
          assert(
            invalidResponse.status === 422,
            `Generated Booking offer validation returned ${invalidResponse.status}.`
          );
          assert(
            invalidResponse.headers.get('cache-control') === 'no-store',
            'Generated Booking offer validation is cacheable.'
          );
          assert(
            invalidBody.includes('Please check the highlighted fields.'),
            'Generated Booking offer omitted its accessible error summary.'
          );
          assert(
            invalidBody.includes('Enter a valid value.'),
            'Generated Booking offer omitted the localized field error.'
          );
          assert(
            invalidBody.includes(replaySentinel),
            'Generated Booking offer did not preserve a bounded visible field value.'
          );
          assert(
            !invalidBody.includes('validation_failed'),
            'Generated Booking offer exposed the stored protocol envelope.'
          );

          const claimRows = await queryDatabase(
            `SELECT status, response_status AS responseStatus, response
             FROM public_protocol_idempotency_claims
            WHERE protocol_id = 'booking.public-reservation.offer'
              AND response_status = 422`
          );
          assert(
            claimRows.length === 1,
            `Generated Booking offer validation created ${claimRows.length} idempotency claims.`
          );
          const storedResponse =
            typeof claimRows[0].response === 'string'
              ? JSON.parse(claimRows[0].response)
              : claimRows[0].response;
          assert(
            claimRows[0].status === 'completed' &&
              Number(claimRows[0].responseStatus) === 422 &&
              storedResponse?.error?.fields?.departure === 'invalid',
            'Generated Booking offer validation did not store the bounded replay response.'
          );
          assert(
            !JSON.stringify(claimRows[0]).includes(replaySentinel),
            'Generated Booking offer idempotency state stored submitted PII.'
          );
          const auditRows = await queryDatabase(
            `SELECT facts FROM public_protocol_audit_events
            WHERE protocol_id = 'booking.public-reservation.offer'`
          );
          assert(
            auditRows.length >= 2,
            'Generated Booking offer validation omitted protocol audit events.'
          );
          assert(
            !JSON.stringify(auditRows).includes(replaySentinel),
            'Generated Booking offer protocol audit stored submitted PII.'
          );

          const replayedInvalid = await offerBooking(
            invalidOffer,
            initialOfferCookieHeader
          );
          const replayedInvalidBody = await replayedInvalid.text();
          assert(
            replayedInvalid.status === 422,
            `Generated Booking offer replay returned ${replayedInvalid.status}.`
          );
          assert(
            replayedInvalidBody.includes('Enter a valid value.'),
            'Generated Booking offer replay lost its bounded field error.'
          );
          assert(
            !replayedInvalidBody.includes(replaySentinel),
            'Generated Booking offer replay re-exposed submitted PII from durable state.'
          );

          // Start the successful browser journey from a fresh read-only GET.
          // The replay assertion above intentionally resubmits the original
          // double-submit CSRF pair; its rendered action state is not a new
          // browser navigation and must not be coupled to the next fixture.
          const freshOfferPage = await fetch(`${origin}/en/booking`, {
            headers: { accept: 'text/html', cookie: cookieHeader() }
          });
          absorbSetCookies(freshOfferPage.headers.getSetCookie?.() ?? []);
          const freshOfferBody = await freshOfferPage.text();
          assert(
            freshOfferPage.status === 200 &&
              inputElementByName(freshOfferBody, 'booking_csrf_token') !==
                undefined &&
              inputElementByName(freshOfferBody, 'booking_idempotency_key') !==
                undefined,
            `Generated Booking fresh offer page returned ${freshOfferPage.status}.`
          );
          const successfulOffer = new URLSearchParams({
            locale: 'en',
            arrival: bookingArrival,
            departure: bookingDeparture,
            adults: '2',
            children: '0',
            pets: '0',
            booking_contact_company: '',
            booking_csrf_token: hiddenInputValue(
              freshOfferBody,
              'booking_csrf_token'
            ),
            booking_idempotency_key: hiddenInputValue(
              freshOfferBody,
              'booking_idempotency_key'
            )
          });
          const successfulOfferResponse = await offerBooking(successfulOffer);
          const successfulOfferBody = await successfulOfferResponse.text();
          assert(
            successfulOfferResponse.status === 303 &&
              successfulOfferResponse.headers.get('location') === '/en/booking',
            `Generated Booking offer returned ${successfulOfferResponse.status} ${successfulOfferResponse.headers.get('location') ?? ''}.`
          );
          assert(
            !successfulOfferBody.includes(bookingPublicFixture.resourceId),
            'Generated Booking offer response exposed the private resource identifier.'
          );
          if (isStripeCheckout) {
            const resumeCookie = (
              successfulOfferResponse.headers.getSetCookie?.() ?? []
            ).find((value) => value.startsWith('carlinacms_booking_resume='));
            assert(
              typeof resumeCookie === 'string' &&
                /;\s*SameSite=Lax(?:;|$)/iu.test(resumeCookie),
              'Generated Stripe Booking resume cookie is unavailable on the hosted Checkout return navigation.'
            );
          }
          const resumeToken = cookieJar.get('carlinacms_booking_resume');
          assert(
            typeof resumeToken === 'string' && resumeToken.length > 0,
            'Generated Booking offer did not issue a resume cookie.'
          );
          const reviewResponse = await fetch(`${origin}/en/booking`, {
            headers: { accept: 'text/html', cookie: cookieHeader() }
          });
          absorbSetCookies(reviewResponse.headers.getSetCookie?.() ?? []);
          const reviewBody = await reviewResponse.text();
          assert(
            reviewResponse.status === 200 &&
              reviewBody.includes('booking-review'),
            'Generated Booking offer did not render its review stage.'
          );
          assert(
            !reviewBody.includes(resumeToken),
            'Generated Booking review leaked its bearer resume token.'
          );
          assert(
            !reviewBody.includes(bookingPublicFixture.resourceId),
            'Generated Booking review leaked the private resource identifier.'
          );
          const reviewCsrfToken = hiddenInputValue(
            reviewBody,
            'booking_csrf_token'
          );
          const legalFields = {
            'legal.terms.document_code': hiddenInputValue(
              reviewBody,
              'legal.terms.document_code'
            ),
            'legal.terms.version_label': hiddenInputValue(
              reviewBody,
              'legal.terms.version_label'
            ),
            'legal.terms.locale': hiddenInputValue(
              reviewBody,
              'legal.terms.locale'
            ),
            'legal.terms.evidence': 'acknowledged',
            'legal.privacy.document_code': hiddenInputValue(
              reviewBody,
              'legal.privacy.document_code'
            ),
            'legal.privacy.version_label': hiddenInputValue(
              reviewBody,
              'legal.privacy.version_label'
            ),
            'legal.privacy.locale': hiddenInputValue(
              reviewBody,
              'legal.privacy.locale'
            ),
            'legal.privacy.evidence': 'presented'
          };
          const invalidConfirm = new URLSearchParams({
            locale: 'en',
            given_name: '',
            family_name: 'Action verifier',
            email: replaySentinel,
            phone: '+48123123123',
            street_address: '1 Verification Street',
            postal_code: '00-001',
            locality: 'Warsaw',
            region: '',
            country_code: 'PL',
            special_wishes: 'A bounded action-error presentation value.',
            booking_contact_company: '',
            booking_csrf_token: reviewCsrfToken,
            booking_idempotency_key: randomUUID(),
            ...legalFields
          });
          const postBookingAction = async (
            action,
            body,
            cookies = cookieHeader()
          ) => {
            const protocolId = {
              offer: 'booking.public-reservation.offer',
              confirm: 'booking.public-reservation.confirm',
              'prepare-payment-details':
                'booking.public-reservation.prepare-payment-details'
            }[action];
            const protectedBody = new URLSearchParams(body);
            if (protocolId) {
              protectedBody.set(
                'booking_abuse_proof',
                await bookingAbuseToken(origin, protocolId)
              );
            }
            const response = await fetch(`${origin}/en/booking?/${action}`, {
              method: 'POST',
              redirect: 'manual',
              headers: {
                accept: 'text/html',
                'content-type': 'application/x-www-form-urlencoded',
                cookie: cookies,
                origin,
                'sec-fetch-site': 'same-origin'
              },
              body: protectedBody
            });
            absorbSetCookies(response.headers.getSetCookie?.() ?? []);
            return response;
          };
          const confirmBooking = (body, cookies = cookieHeader()) =>
            postBookingAction('confirm', body, cookies);
          const invalidConfirmationCookieHeader = cookieHeader();
          const invalidConfirmResponse = await confirmBooking(
            invalidConfirm,
            invalidConfirmationCookieHeader
          );
          const invalidConfirmBody = await invalidConfirmResponse.text();
          assert(
            invalidConfirmResponse.status === 422,
            `Generated Booking confirmation validation returned ${invalidConfirmResponse.status}.`
          );
          assert(
            invalidConfirmResponse.headers.get('cache-control') === 'no-store',
            'Generated Booking confirmation validation is cacheable.'
          );
          assert(
            invalidConfirmBody.includes('Please check the highlighted fields.'),
            'Generated Booking confirmation omitted its accessible error summary.'
          );
          assert(
            invalidConfirmBody.includes('This field is required.'),
            'Generated Booking confirmation omitted the localized field error.'
          );
          assert(
            invalidConfirmBody.includes(replaySentinel),
            'Generated Booking confirmation did not preserve a bounded visible field value.'
          );
          assert(
            !invalidConfirmBody.includes('validation_failed'),
            'Generated Booking confirmation exposed the stored protocol envelope.'
          );
          const confirmClaimRows = await queryDatabase(
            `SELECT status, response_status AS responseStatus, response
             FROM public_protocol_idempotency_claims
            WHERE protocol_id = 'booking.public-reservation.confirm'
              AND response_status = 422`
          );
          assert(
            confirmClaimRows.length === 1,
            `Generated Booking confirmation validation created ${confirmClaimRows.length} idempotency claims.`
          );
          const storedConfirmResponse =
            typeof confirmClaimRows[0].response === 'string'
              ? JSON.parse(confirmClaimRows[0].response)
              : confirmClaimRows[0].response;
          assert(
            confirmClaimRows[0].status === 'completed' &&
              Number(confirmClaimRows[0].responseStatus) === 422 &&
              storedConfirmResponse?.error?.fields?.given_name === 'required',
            'Generated Booking confirmation validation did not store the bounded replay response.'
          );
          assert(
            !JSON.stringify(confirmClaimRows[0]).includes(replaySentinel),
            'Generated Booking confirmation idempotency state stored submitted PII.'
          );
          const confirmAuditRows = await queryDatabase(
            `SELECT facts FROM public_protocol_audit_events
            WHERE protocol_id = 'booking.public-reservation.confirm'`
          );
          assert(
            confirmAuditRows.length >= 2,
            'Generated Booking confirmation validation omitted protocol audit events.'
          );
          assert(
            !JSON.stringify(confirmAuditRows).includes(replaySentinel),
            'Generated Booking confirmation protocol audit stored submitted PII.'
          );
          const replayedInvalidConfirm = await confirmBooking(
            invalidConfirm,
            invalidConfirmationCookieHeader
          );
          const replayedInvalidConfirmBody =
            await replayedInvalidConfirm.text();
          assert(
            replayedInvalidConfirm.status === 422,
            `Generated Booking confirmation replay returned ${replayedInvalidConfirm.status}.`
          );
          assert(
            replayedInvalidConfirmBody.includes('This field is required.'),
            'Generated Booking confirmation replay lost its bounded field error.'
          );
          assert(
            !replayedInvalidConfirmBody.includes(replaySentinel),
            'Generated Booking confirmation replay re-exposed submitted PII from durable state.'
          );

          const successEmail = `booking-success-${randomUUID()}@example.invalid`;
          const successGivenName = 'Ada';
          const successFamilyName = 'Successful Booking';
          const successPhone = '+48500111222';
          const successStreet = '42 Verification Avenue';
          const successPostalCode = '00-042';
          const successLocality = 'Warsaw';
          const successRegion = 'Mazovia';
          const successWishes = 'Please prepare one cot.';
          const successPrivateValues = Object.freeze([
            successEmail,
            successGivenName,
            successFamilyName,
            successPhone,
            successStreet,
            successPostalCode,
            successLocality,
            successRegion,
            successWishes
          ]);
          const containsSuccessPrivateValue = (value) =>
            successPrivateValues.some((privateValue) =>
              value.includes(privateValue)
            );
          const currentCsrfToken = hiddenInputValue(
            replayedInvalidConfirmBody,
            'booking_csrf_token'
          );
          const currentCookieHeader = cookieHeader();
          const unicodeBoundary = new URLSearchParams(invalidConfirm);
          unicodeBoundary.set('booking_csrf_token', currentCsrfToken);
          unicodeBoundary.set('booking_idempotency_key', randomUUID());
          unicodeBoundary.set('special_wishes', 'ą'.repeat(4_000));
          assert(
            Buffer.byteLength(unicodeBoundary.toString(), 'utf8') > 16 * 1024,
            'Generated Booking Unicode boundary fixture no longer exceeds the old raw-form ceiling.'
          );
          const unicodeBoundaryResponse = await confirmBooking(
            unicodeBoundary,
            currentCookieHeader
          );
          assert(
            unicodeBoundaryResponse.status === 422,
            `Generated Booking rejected a contract-valid Unicode form envelope with ${unicodeBoundaryResponse.status}.`
          );
          const rateLimitedOffer = new URLSearchParams(successfulOffer);
          rateLimitedOffer.set('booking_csrf_token', currentCsrfToken);
          rateLimitedOffer.set('departure', replaySentinel);
          // Isolate the boundary from earlier requests and proof-solving time:
          // the complete journey can legitimately outlast the 60-second window.
          // Seed the disposable limiter at 19, then exercise its final allowed
          // request and first rejected request through the real HTTP adapter.
          await queryDatabase(
            `UPDATE public_protocol_rate_limits
              SET request_count = 19, window_started_at = UTC_TIMESTAMP(6),
                  window_expires_at = DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 60 SECOND)
            WHERE protocol_id = 'booking.public-reservation.offer'`
          );
          const boundedInvalid = new URLSearchParams(rateLimitedOffer);
          boundedInvalid.set('booking_idempotency_key', randomUUID());
          const lastAllowed = await offerBooking(
            boundedInvalid,
            currentCookieHeader
          );
          assert(
            lastAllowed.status === 422,
            `Generated Booking offer's last allowed attempt returned ${lastAllowed.status}.`
          );
          const rateLimitedBody = new URLSearchParams(rateLimitedOffer);
          rateLimitedBody.set('booking_idempotency_key', randomUUID());
          const rateLimited = await offerBooking(
            rateLimitedBody,
            currentCookieHeader
          );
          assert(
            rateLimited.status === 429,
            `Generated Booking offer rate limit returned ${rateLimited.status}.`
          );
          assert(
            /^[1-9][0-9]*$/u.test(rateLimited.headers.get('retry-after') ?? ''),
            'Generated Booking offer rate limit omitted its bounded Retry-After header.'
          );

          if (isStripeCheckout) {
            const paymentDetails = new URLSearchParams({
              locale: 'en',
              given_name: successGivenName,
              family_name: successFamilyName,
              email: successEmail,
              phone: successPhone,
              street_address: successStreet,
              postal_code: successPostalCode,
              locality: successLocality,
              region: successRegion,
              country_code: 'PL',
              special_wishes: successWishes,
              booking_contact_company: '',
              booking_csrf_token: currentCsrfToken,
              booking_idempotency_key: randomUUID(),
              ...legalFields
            });
            const paidDomainRowCounts = async () => {
              const rows = await queryDatabase(`
              SELECT 'booking_reservations' AS carlinacms_table_name, COUNT(*) AS carlinacms_row_count FROM booking_reservations
              UNION ALL SELECT 'booking_quotes', COUNT(*) FROM booking_quotes
              UNION ALL SELECT 'booking_holds', COUNT(*) FROM booking_holds
              UNION ALL SELECT 'booking_public_reservation_resume_flows', COUNT(*) FROM booking_public_reservation_resume_flows
              UNION ALL SELECT 'booking_command_receipts', COUNT(*) FROM booking_command_receipts
              UNION ALL SELECT 'booking_reservation_intakes', COUNT(*) FROM booking_reservation_intakes
              UNION ALL SELECT 'booking_reservation_guest_snapshots', COUNT(*) FROM booking_reservation_guest_snapshots
              UNION ALL SELECT 'booking_reservation_special_wishes', COUNT(*) FROM booking_reservation_special_wishes
              UNION ALL SELECT 'booking_reservation_legal_receipt_snapshots', COUNT(*) FROM booking_reservation_legal_receipt_snapshots
              UNION ALL SELECT 'crm_parties', COUNT(*) FROM crm_parties
              UNION ALL SELECT 'crm_party_names', COUNT(*) FROM crm_party_names
              UNION ALL SELECT 'crm_contact_points', COUNT(*) FROM crm_contact_points
              UNION ALL SELECT 'crm_addresses', COUNT(*) FROM crm_addresses
              UNION ALL SELECT 'crm_party_addresses', COUNT(*) FROM crm_party_addresses
              UNION ALL SELECT 'crm_party_sources', COUNT(*) FROM crm_party_sources
              UNION ALL SELECT 'consent_subjects', COUNT(*) FROM consent_subjects
              UNION ALL SELECT 'consent_document_receipts', COUNT(*) FROM consent_document_receipts
              UNION ALL SELECT 'consent_preference_actions', COUNT(*) FROM consent_preference_actions
              UNION ALL SELECT 'consent_purpose_events', COUNT(*) FROM consent_purpose_events
              UNION ALL SELECT 'public_protocol_idempotency_claims', COUNT(*) FROM public_protocol_idempotency_claims
              UNION ALL SELECT 'public_protocol_audit_events', COUNT(*) FROM public_protocol_audit_events
            `);
              return Object.fromEntries(
                rows
                  .map((row) => [
                    row.carlinacms_table_name,
                    Number(row.carlinacms_row_count)
                  ])
                  .sort(([left], [right]) => compareBinary(left, right))
              );
            };
            const beforeLegacySubmit = await paidDomainRowCounts();
            const legacySubmit = await postBookingAction(
              'submit',
              paymentDetails,
              currentCookieHeader
            );
            const legacySubmitBody = await legacySubmit.text();
            const afterLegacySubmit = await paidDomainRowCounts();
            assert(
              legacySubmit.status === 404 &&
                !legacySubmitBody.includes('reservation_confirmed') &&
                JSON.stringify(afterLegacySubmit) ===
                  JSON.stringify(beforeLegacySubmit),
              `Generated Stripe Booking legacy submit surface remained active or changed paid-domain state (${legacySubmit.status}).`
            );
            const refusedConfirmation = await confirmBooking(
              paymentDetails,
              currentCookieHeader
            );
            const refusedConfirmationBody = await refusedConfirmation.text();
            assert(
              refusedConfirmation.status === 400 &&
                refusedConfirmation.headers.get('cache-control') ===
                  'no-store' &&
                !refusedConfirmationBody.includes('reservation_confirmed'),
              `Generated Stripe Booking direct confirmation was not safely refused (${refusedConfirmation.status}).`
            );
            const reservationCountBeforeDetails = await queryDatabase(
              `SELECT COUNT(*) AS count FROM booking_reservations
              WHERE resource_id = ? AND arrival = ? AND departure = ?`,
              [
                bookingPublicFixture.resourceId,
                bookingArrival,
                bookingDeparture
              ]
            );
            assert(
              Number(reservationCountBeforeDetails[0]?.count) === 0,
              'Refused Stripe confirmation created a reservation.'
            );

            const refreshedReview = await fetch(`${origin}/en/booking`, {
              headers: { accept: 'text/html', cookie: cookieHeader() }
            });
            absorbSetCookies(refreshedReview.headers.getSetCookie?.() ?? []);
            const refreshedReviewBody = await refreshedReview.text();
            assert(
              refreshedReview.status === 200,
              `Generated Stripe Booking refresh returned ${refreshedReview.status}.`
            );
            paymentDetails.set(
              'booking_csrf_token',
              hiddenInputValue(refreshedReviewBody, 'booking_csrf_token')
            );
            paymentDetails.set('booking_idempotency_key', randomUUID());
            const detailsCookieHeader = cookieHeader();
            const detailsResponse = await postBookingAction(
              'prepare-payment-details',
              paymentDetails,
              detailsCookieHeader
            );
            const detailsBody = await detailsResponse.text();
            assert(
              detailsResponse.status === 303 &&
                detailsResponse.headers.get('location') ===
                  '/en/booking/payment' &&
                detailsResponse.headers.get('cache-control') === 'no-store',
              `Generated Stripe payment-details action returned ${detailsResponse.status} ${detailsResponse.headers.get('location') ?? ''}.`
            );
            assert(
              !containsSuccessPrivateValue(detailsBody) &&
                !detailsBody.includes(bookingPublicFixture.resourceId),
              'Generated Stripe payment-details response exposed submitted PII or a private identifier.'
            );
            const detailsClaims = await queryDatabase(
              `SELECT correlation_id AS correlationId, status, response_status AS responseStatus, response
               FROM public_protocol_idempotency_claims
              WHERE protocol_id = 'booking.public-reservation.prepare-payment-details'
                AND response_status = 200`
            );
            assert(
              detailsClaims.length === 1 &&
                detailsClaims[0].status === 'completed',
              'Generated Stripe details action did not complete exactly one durable claim.'
            );
            const storedDetailsResponse =
              typeof detailsClaims[0].response === 'string'
                ? JSON.parse(detailsClaims[0].response)
                : detailsClaims[0].response;
            assert(
              storedDetailsResponse?.result?.code === 'payment_details_ready' &&
                Object.keys(storedDetailsResponse?.result ?? {}).length === 1 &&
                !containsSuccessPrivateValue(JSON.stringify(detailsClaims)) &&
                !JSON.stringify(detailsClaims).includes(
                  bookingPublicFixture.resourceId
                ),
              'Generated Stripe details claim stored unsafe replay data.'
            );
            const detailAudits = await queryDatabase(
              `SELECT outcome, facts FROM public_protocol_audit_events
              WHERE protocol_id = 'booking.public-reservation.prepare-payment-details'
                AND correlation_id = ?`,
              [detailsClaims[0].correlationId]
            );
            assert(
              detailAudits.some((row) => row.outcome === 'accepted') &&
                detailAudits.some((row) => row.outcome === 'completed') &&
                !containsSuccessPrivateValue(JSON.stringify(detailAudits)) &&
                !JSON.stringify(detailAudits).includes(
                  bookingPublicFixture.resourceId
                ),
              'Generated Stripe details audit is incomplete or unsafe.'
            );
            const flowRows = await queryDatabase(
              `SELECT state, stage, details_public_protocol_correlation_id AS detailsCorrelationId,
                    payment_public_protocol_correlation_id AS paymentCorrelationId
               FROM booking_public_reservation_resume_flows
              WHERE resource_id = ? ORDER BY created_at DESC LIMIT 1`,
              [bookingPublicFixture.resourceId]
            );
            assert(
              flowRows.length === 1 &&
                flowRows[0].state === 'active' &&
                flowRows[0].stage === 'offer-review' &&
                flowRows[0].detailsCorrelationId ===
                  detailsClaims[0].correlationId &&
                flowRows[0].paymentCorrelationId === null,
              'Generated Stripe details flow did not retain the exact pre-payment durable state.'
            );
            const readDetailsSideEffects = async () => {
              const intakeRows = await queryDatabase(
                `SELECT COUNT(*) AS count FROM booking_reservation_intakes
                WHERE resource_id = ? AND state = 'prepared'`,
                [bookingPublicFixture.resourceId]
              );
              const partyRows = await queryDatabase(
                `SELECT COUNT(DISTINCT party_id) AS count FROM crm_contact_points
                WHERE kind = 'email' AND value = ?`,
                [successEmail]
              );
              const receiptRows = await queryDatabase(
                `SELECT COUNT(*) AS count FROM consent_document_receipts
                WHERE subject_id IN (
                  SELECT id FROM booking_reservation_intakes WHERE resource_id = ?
                )`,
                [bookingPublicFixture.resourceId]
              );
              return Object.freeze({
                intakes: Number(intakeRows[0]?.count),
                parties: Number(partyRows[0]?.count),
                receipts: Number(receiptRows[0]?.count)
              });
            };
            const detailsSideEffects = await readDetailsSideEffects();
            assert(
              JSON.stringify(detailsSideEffects) ===
                JSON.stringify({ intakes: 1, parties: 1, receipts: 2 }),
              'Generated Stripe details action did not create exactly one prepared intake, party, and legal receipt set.'
            );
            const replayedDetails = await postBookingAction(
              'prepare-payment-details',
              paymentDetails,
              detailsCookieHeader
            );
            assert(
              replayedDetails.status === 303 &&
                replayedDetails.headers.get('location') ===
                  '/en/booking/payment',
              `Generated Stripe details replay returned ${replayedDetails.status}.`
            );
            const replayedDetailsBody = await replayedDetails.text();
            assert(
              !containsSuccessPrivateValue(replayedDetailsBody),
              'Generated Stripe details replay exposed submitted PII.'
            );
            assert(
              JSON.stringify(await readDetailsSideEffects()) ===
                JSON.stringify(detailsSideEffects),
              'Generated Stripe details replay duplicated CRM, Consent, or Booking intake writes.'
            );

            const interstitial = await fetch(`${origin}/en/booking/payment`, {
              headers: { accept: 'text/html', cookie: cookieHeader() }
            });
            const interstitialBody = await interstitial.text();
            const interstitialCookies =
              interstitial.headers.getSetCookie?.() ?? [];
            absorbSetCookies(interstitialCookies);
            assert(
              interstitial.status === 200 &&
                interstitial.headers.get('cache-control') === 'no-store' &&
                interstitial.headers.get('x-robots-tag') ===
                  'noindex, nofollow' &&
                inputElementByName(interstitialBody, 'booking_csrf_token') &&
                inputElementByName(
                  interstitialBody,
                  'booking_idempotency_key'
                ) &&
                interstitialBody.includes('action="/en/booking/payment/start"'),
              'Generated Stripe payment interstitial is missing its fresh guarded transport form.'
            );
            assert(
              !containsSuccessPrivateValue(interstitialBody) &&
                !interstitialBody.includes(bookingPublicFixture.resourceId) &&
                !/providerAttempt|checkoutSession|obligationId|flowId/iu.test(
                  interstitialBody
                ),
              'Generated Stripe payment interstitial leaked PII or server-only payment state.'
            );
            const paymentClaimCookie = interstitialCookies.find((value) =>
              value.startsWith('carlinacms_booking_payment_claim=')
            );
            assert(
              typeof paymentClaimCookie === 'string' &&
                /;\s*HttpOnly(?:;|$)/iu.test(paymentClaimCookie) &&
                /;\s*SameSite=Lax(?:;|$)/iu.test(paymentClaimCookie),
              'Generated Stripe payment interstitial did not retain its cross-site-return-safe replay claim.'
            );
            const paymentStart = new URLSearchParams({
              booking_csrf_token: hiddenInputValue(
                interstitialBody,
                'booking_csrf_token'
              ),
              booking_idempotency_key: hiddenInputValue(
                interstitialBody,
                'booking_idempotency_key'
              ),
              booking_contact_company: ''
            });
            paymentStart.set(
              'booking_abuse_proof',
              await bookingAbuseToken(
                origin,
                'booking.public-reservation.payment'
              )
            );
            assert(
              cookieJar.get('carlinacms_booking_payment_claim') ===
                paymentStart.get('booking_idempotency_key'),
              'Generated Stripe payment claim cookie is not bound to the guarded browser command.'
            );
            const paymentStartResponse = await fetch(
              `${origin}/en/booking/payment/start`,
              {
                method: 'POST',
                redirect: 'manual',
                headers: {
                  accept: 'text/html',
                  'content-type': 'application/x-www-form-urlencoded',
                  cookie: cookieHeader(),
                  origin,
                  'sec-fetch-site': 'same-origin'
                },
                body: paymentStart
              }
            );
            const paymentStartBody = await paymentStartResponse.text();
            assert(
              paymentStartResponse.status === 303 &&
                /^https:\/\/checkout\.stripe\.com\//u.test(
                  paymentStartResponse.headers.get('location') ?? ''
                ),
              `Generated Stripe payment start did not redirect to Checkout (${paymentStartResponse.status}).`
            );
            assert(
              !containsSuccessPrivateValue(paymentStartBody) &&
                !paymentStartBody.includes('cs_test_packed_verifier'),
              'Generated Stripe payment start exposed PII or provider references.'
            );
            absorbSetCookies(
              paymentStartResponse.headers.getSetCookie?.() ?? []
            );
            const paymentClaims = await queryDatabase(
              `SELECT correlation_id AS correlationId, response FROM public_protocol_idempotency_claims
              WHERE protocol_id = 'booking.public-reservation.payment' AND response_status = 200`
            );
            const storedPaymentResponse =
              typeof paymentClaims[0]?.response === 'string'
                ? JSON.parse(paymentClaims[0].response)
                : paymentClaims[0]?.response;
            assert(
              paymentClaims.length === 1 &&
                storedPaymentResponse?.result?.code === 'payment_ready',
              'Generated Stripe payment start did not store a bounded durable proof result.'
            );
            assert(
              !containsSuccessPrivateValue(JSON.stringify(paymentClaims)) &&
                !JSON.stringify(paymentClaims).includes(
                  'cs_test_packed_verifier'
                ),
              'Generated Stripe payment claim leaked PII or provider references.'
            );
            const paymentFlowRows = await queryDatabase(
              `SELECT state, stage, payment_public_protocol_correlation_id AS paymentCorrelationId
               FROM booking_public_reservation_resume_flows
              WHERE resource_id = ? ORDER BY created_at DESC LIMIT 1`,
              [bookingPublicFixture.resourceId]
            );
            assert(
              paymentFlowRows.length === 1 &&
                paymentFlowRows[0].state === 'active' &&
                paymentFlowRows[0].stage === 'payment-pending' &&
                paymentFlowRows[0].paymentCorrelationId ===
                  paymentClaims[0].correlationId,
              'Generated Stripe payment start did not persist the exact payment-pending flow state.'
            );
            const paymentAudits = await queryDatabase(
              `SELECT facts FROM public_protocol_audit_events
              WHERE protocol_id = 'booking.public-reservation.payment' AND correlation_id = ?`,
              [paymentClaims[0].correlationId]
            );
            assert(
              !containsSuccessPrivateValue(JSON.stringify(paymentAudits)) &&
                !JSON.stringify(paymentAudits).includes(
                  'cs_test_packed_verifier'
                ),
              'Generated Stripe payment audit leaked PII or provider references.'
            );

            const cancelReturn = await fetch(
              `${origin}/en/booking/payment/cancel`,
              {
                headers: {
                  accept: 'text/html',
                  cookie: cookieHeader(),
                  'sec-fetch-site': 'cross-site'
                }
              }
            );
            const cancelReturnBody = await cancelReturn.text();
            assert(
              cancelReturn.status === 200 &&
                cancelReturn.headers.get('cache-control') === 'no-store' &&
                cancelReturnBody.includes('href="/en/booking/payment"') &&
                cancelReturnBody.includes('Continue payment') &&
                !containsSuccessPrivateValue(cancelReturnBody),
              'Generated Stripe cancel return does not offer a safe local payment-resume path.'
            );
            const resumedInterstitial = await fetch(
              `${origin}/en/booking/payment`,
              {
                headers: { accept: 'text/html', cookie: cookieHeader() }
              }
            );
            const resumedInterstitialBody = await resumedInterstitial.text();
            absorbSetCookies(
              resumedInterstitial.headers.getSetCookie?.() ?? []
            );
            assert(
              resumedInterstitial.status === 200 &&
                resumedInterstitialBody.includes('Continue your payment') &&
                resumedInterstitialBody.includes(
                  'action="/en/booking/payment/start"'
                ) &&
                hiddenInputValue(
                  resumedInterstitialBody,
                  'booking_idempotency_key'
                ) === paymentStart.get('booking_idempotency_key') &&
                !containsSuccessPrivateValue(resumedInterstitialBody) &&
                !/providerAttempt|checkoutSession|obligationId|flowId/iu.test(
                  resumedInterstitialBody
                ),
              'Generated Stripe payment-pending interstitial did not preserve its exact safe replay path.'
            );
            const resumedPaymentStart = new URLSearchParams({
              booking_csrf_token: hiddenInputValue(
                resumedInterstitialBody,
                'booking_csrf_token'
              ),
              booking_idempotency_key: hiddenInputValue(
                resumedInterstitialBody,
                'booking_idempotency_key'
              ),
              booking_contact_company: ''
            });
            resumedPaymentStart.set(
              'booking_abuse_proof',
              await bookingAbuseToken(
                origin,
                'booking.public-reservation.payment'
              )
            );
            const replayedPaymentStart = await fetch(
              `${origin}/en/booking/payment/start`,
              {
                method: 'POST',
                redirect: 'manual',
                headers: {
                  accept: 'text/html',
                  'content-type': 'application/x-www-form-urlencoded',
                  cookie: cookieHeader(),
                  origin,
                  'sec-fetch-site': 'same-origin'
                },
                body: resumedPaymentStart
              }
            );
            const replayedPaymentStartBody = await replayedPaymentStart.text();
            assert(
              replayedPaymentStart.status === 303 &&
                replayedPaymentStart.headers.get('location') ===
                  paymentStartResponse.headers.get('location') &&
                !containsSuccessPrivateValue(replayedPaymentStartBody) &&
                !replayedPaymentStartBody.includes('cs_test_packed_verifier'),
              `Generated Stripe payment replay did not recover its exact Checkout redirect (${replayedPaymentStart.status}).`
            );
          } else {
            const successfulBooking = new URLSearchParams({
              locale: 'en',
              given_name: successGivenName,
              family_name: successFamilyName,
              email: successEmail,
              phone: successPhone,
              street_address: successStreet,
              postal_code: successPostalCode,
              locality: successLocality,
              region: successRegion,
              country_code: 'PL',
              special_wishes: successWishes,
              booking_contact_company: '',
              booking_csrf_token: currentCsrfToken,
              booking_idempotency_key: randomUUID(),
              ...legalFields
            });
            const confirmationCookieHeader = currentCookieHeader;
            const successfulResponse = await confirmBooking(
              successfulBooking,
              confirmationCookieHeader
            );
            const successfulBody = await successfulResponse.text();
            assert(
              successfulResponse.status === 303 &&
                successfulResponse.headers.get('location') ===
                  '/en/booking?submitted=1',
              `Generated Booking confirmation returned ${successfulResponse.status} ${successfulResponse.headers.get('location') ?? ''}.`
            );
            assert(
              !containsSuccessPrivateValue(successfulBody) &&
                !successfulBody.includes(bookingPublicFixture.resourceId),
              'Generated Booking successful response exposed submitted PII or the private resource identifier.'
            );

            const successClaimRows = await queryDatabase(
              `SELECT id, correlation_id AS correlationId, status,
                  response_status AS responseStatus, response
             FROM public_protocol_idempotency_claims
            WHERE protocol_id = 'booking.public-reservation.confirm'
              AND status = 'completed'
              AND response_status = 200`
            );
            assert(
              successClaimRows.length === 1,
              `Generated Booking success created ${successClaimRows.length} durable success claims.`
            );
            const successClaim = successClaimRows[0];
            const storedSuccessResponse =
              typeof successClaim.response === 'string'
                ? JSON.parse(successClaim.response)
                : successClaim.response;
            assert(
              storedSuccessResponse &&
                Object.keys(storedSuccessResponse).length === 1 &&
                Object.keys(storedSuccessResponse.result ?? {}).length === 1 &&
                storedSuccessResponse.result?.code === 'reservation_confirmed',
              'Generated Booking success stored more than the bounded public result code.'
            );
            assert(
              !containsSuccessPrivateValue(JSON.stringify(successClaim)) &&
                !JSON.stringify(successClaim).includes(
                  bookingPublicFixture.resourceId
                ),
              'Generated Booking success idempotency state stored submitted PII or a private resource identifier.'
            );
            const successCorrelationId = successClaim.correlationId;

            const readSuccessfulBookingAggregate = async () => {
              const reservationRows = await queryDatabase(
                `SELECT id, resource_id AS resourceId, hold_id AS holdId,
                    quote_id AS quoteId, quote_snapshot_hash AS quoteSnapshotHash,
                    intake_id AS intakeId, intake_snapshot_hash AS intakeSnapshotHash,
                    arrival, departure, state
               FROM booking_reservations
              WHERE resource_id = ? AND arrival = ? AND departure = ?`,
                [
                  bookingPublicFixture.resourceId,
                  bookingArrival,
                  bookingDeparture
                ]
              );
              assert(
                reservationRows.length === 1,
                `Generated Booking success created ${reservationRows.length} matching reservations.`
              );
              const reservation = reservationRows[0];
              assert(
                reservation.resourceId === bookingPublicFixture.resourceId &&
                  reservation.state === 'confirmed' &&
                  reservation.intakeId &&
                  reservation.holdId &&
                  reservation.quoteId,
                'Generated Booking success did not create a linked confirmed reservation.'
              );

              const intakeRows = await queryDatabase(
                `SELECT id, resource_id AS resourceId, hold_id AS holdId,
                    quote_id AS quoteId, state, privacy_state AS privacyState,
                    party_id AS partyId, party_version AS partyVersion,
                    snapshot_version AS snapshotVersion, snapshot_hash AS snapshotHash
               FROM booking_reservation_intakes
              WHERE id = ?`,
                [reservation.intakeId]
              );
              assert(
                intakeRows.length === 1,
                `Generated Booking success created ${intakeRows.length} matching reservation intakes.`
              );
              const intake = intakeRows[0];
              assert(
                intake.resourceId === reservation.resourceId &&
                  intake.holdId === reservation.holdId &&
                  intake.quoteId === reservation.quoteId &&
                  intake.state === 'confirmed' &&
                  intake.privacyState === 'active' &&
                  intake.partyId &&
                  Number(intake.partyVersion) === 1 &&
                  intake.snapshotVersion === 'booking-reservation-intake-v1' &&
                  /^[0-9a-f]{64}$/u.test(intake.snapshotHash ?? ''),
                'Generated Booking success did not persist a confirmed intake snapshot.'
              );

              const guestRows = await queryDatabase(
                `SELECT party_id AS partyId, party_version AS partyVersion,
                    preferred_locale AS preferredLocale, given_name AS givenName,
                    family_name AS familyName, email, phone,
                    street_address AS streetAddress, postal_code AS postalCode,
                    locality, region, country_code AS countryCode,
                    snapshot_version AS snapshotVersion, snapshot_hash AS snapshotHash
               FROM booking_reservation_guest_snapshots
              WHERE intake_id = ?`,
                [reservation.intakeId]
              );
              assert(
                guestRows.length === 1,
                `Generated Booking success created ${guestRows.length} guest snapshots.`
              );
              assert(
                guestRows[0].partyId === intake.partyId &&
                  Number(guestRows[0].partyVersion) === 1 &&
                  guestRows[0].preferredLocale === 'en' &&
                  guestRows[0].givenName === successGivenName &&
                  guestRows[0].familyName === successFamilyName &&
                  guestRows[0].email === successEmail &&
                  guestRows[0].phone === successPhone &&
                  guestRows[0].streetAddress === successStreet &&
                  guestRows[0].postalCode === successPostalCode &&
                  guestRows[0].locality === successLocality &&
                  guestRows[0].region === successRegion &&
                  guestRows[0].countryCode === 'PL' &&
                  guestRows[0].snapshotVersion ===
                    'booking-guest-snapshot-v1' &&
                  /^[0-9a-f]{64}$/u.test(guestRows[0].snapshotHash ?? ''),
                'Generated Booking success did not persist the expected guest snapshot.'
              );

              const wishesRows = await queryDatabase(
                `SELECT content, content_hash AS contentHash
               FROM booking_reservation_special_wishes
              WHERE intake_id = ?`,
                [reservation.intakeId]
              );
              assert(
                wishesRows.length === 1 &&
                  wishesRows[0].content === successWishes &&
                  /^[0-9a-f]{64}$/u.test(wishesRows[0].contentHash ?? ''),
                'Generated Booking success did not persist bounded special wishes.'
              );

              const expectedLegal = [
                {
                  requirementCode: 'privacy',
                  documentCode: 'privacy-policy',
                  versionLabel: '2026-08-01',
                  locale: 'en',
                  kind: 'presented',
                  contentHash: consentContentHash({
                    documentCode: 'privacy-policy',
                    versionLabel: '2026-08-01',
                    locale: 'en',
                    title: 'Booking privacy policy',
                    bodyHtml: '<p>Verification booking privacy policy.</p>'
                  })
                },
                {
                  requirementCode: 'terms',
                  documentCode: 'terms-and-conditions',
                  versionLabel: '2026-08-01',
                  locale: 'en',
                  kind: 'acknowledged',
                  contentHash: consentContentHash({
                    documentCode: 'terms-and-conditions',
                    versionLabel: '2026-08-01',
                    locale: 'en',
                    title: 'Booking terms and conditions',
                    bodyHtml:
                      '<p>Verification booking terms and conditions.</p>'
                  })
                }
              ];
              const legalSnapshotRows = await queryDatabase(
                `SELECT requirement_code AS requirementCode,
                    party_id AS partyId, subject_id AS subjectId,
                    document_code AS documentCode, version_label AS versionLabel,
                    locale, content_hash AS contentHash, kind, channel,
                    snapshot_version AS snapshotVersion, snapshot_hash AS snapshotHash
               FROM booking_reservation_legal_receipt_snapshots
              WHERE intake_id = ?
              ORDER BY requirement_code`,
                [reservation.intakeId]
              );
              assert(
                legalSnapshotRows.length === expectedLegal.length,
                `Generated Booking success created ${legalSnapshotRows.length} legal snapshots.`
              );
              assert(
                JSON.stringify(
                  legalSnapshotRows.map((row) => ({
                    requirementCode: row.requirementCode,
                    partyId: row.partyId,
                    subjectId: row.subjectId,
                    documentCode: row.documentCode,
                    versionLabel: row.versionLabel,
                    locale: row.locale,
                    contentHash: row.contentHash,
                    kind: row.kind,
                    channel: row.channel,
                    snapshotVersion: row.snapshotVersion,
                    snapshotHash: /^[0-9a-f]{64}$/u.test(row.snapshotHash ?? '')
                  }))
                ) ===
                  JSON.stringify(
                    expectedLegal.map((expected) => ({
                      requirementCode: expected.requirementCode,
                      partyId: intake.partyId,
                      subjectId: reservation.intakeId,
                      documentCode: expected.documentCode,
                      versionLabel: expected.versionLabel,
                      locale: expected.locale,
                      contentHash: expected.contentHash,
                      kind: expected.kind,
                      channel: 'web',
                      snapshotVersion: 'booking-legal-receipt-snapshot-v1',
                      snapshotHash: true
                    }))
                  ),
                'Generated Booking success legal snapshots are not bound to the exact configured evidence.'
              );

              const receiptRows = await queryDatabase(
                `SELECT id, subject_id AS subjectId, document_code AS documentCode,
                    version_label AS versionLabel, locale, content_hash AS contentHash,
                    kind, channel_code AS channelCode, request_id AS requestId
               FROM consent_document_receipts
              WHERE subject_id = ?
              ORDER BY document_code`,
                [reservation.intakeId]
              );
              assert(
                receiptRows.length === expectedLegal.length,
                `Generated Booking success created ${receiptRows.length} Consent receipts.`
              );
              assert(
                JSON.stringify(
                  receiptRows.map((row) => ({
                    documentCode: row.documentCode,
                    subjectId: row.subjectId,
                    versionLabel: row.versionLabel,
                    locale: row.locale,
                    contentHash: row.contentHash,
                    kind: row.kind,
                    channelCode: row.channelCode,
                    hasReceiptId:
                      typeof row.id === 'string' && row.id.length > 0,
                    hasRequestId:
                      typeof row.requestId === 'string' &&
                      row.requestId.length > 0
                  }))
                ) ===
                  JSON.stringify(
                    expectedLegal
                      .slice()
                      .sort((left, right) =>
                        left.documentCode.localeCompare(right.documentCode)
                      )
                      .map((expected) => ({
                        documentCode: expected.documentCode,
                        subjectId: reservation.intakeId,
                        versionLabel: expected.versionLabel,
                        locale: expected.locale,
                        contentHash: expected.contentHash,
                        kind: expected.kind,
                        channelCode: 'web',
                        hasReceiptId: true,
                        hasRequestId: true
                      }))
                  ),
                'Generated Booking success Consent receipts are not bound to the exact configured document versions.'
              );

              const subjectRows = await queryDatabase(
                `SELECT id, party_id AS partyId, state
               FROM consent_subjects
              WHERE id = ?`,
                [reservation.intakeId]
              );
              assert(
                subjectRows.length === 1 &&
                  subjectRows[0].partyId === intake.partyId &&
                  subjectRows[0].state === 'active',
                'Generated Booking success did not bind one active Consent subject to the CRM party.'
              );

              const partyRows = await queryDatabase(
                `SELECT DISTINCT p.id, p.kind, p.state
               FROM crm_parties p
               JOIN crm_contact_points c ON c.party_id = p.id
              WHERE c.kind = 'email' AND c.value = ?`,
                [successEmail]
              );
              assert(
                partyRows.length === 1,
                `Generated Booking success created ${partyRows.length} CRM parties for the submitted email.`
              );
              assert(
                partyRows[0].id === intake.partyId &&
                  partyRows[0].kind === 'person' &&
                  partyRows[0].state === 'active',
                'Generated Booking success CRM party does not match the Booking intake.'
              );
              const partyId = partyRows[0].id;
              const nameRows = await queryDatabase(
                `SELECT purpose, given_name AS givenName, family_name AS familyName,
                    display_name AS displayName, preferred, sort_order AS sortOrder
               FROM crm_party_names
              WHERE party_id = ?`,
                [partyId]
              );
              assert(
                nameRows.length === 1 &&
                  nameRows[0].purpose === 'display' &&
                  nameRows[0].givenName === successGivenName &&
                  nameRows[0].familyName === successFamilyName &&
                  nameRows[0].displayName ===
                    `${successGivenName} ${successFamilyName}` &&
                  Number(nameRows[0].preferred) === 1 &&
                  Number(nameRows[0].sortOrder) === 0,
                'Generated Booking success CRM name projection is incomplete.'
              );
              const contactRows = await queryDatabase(
                `SELECT kind, value, preferred
               FROM crm_contact_points
              WHERE party_id = ?
              ORDER BY kind`,
                [partyId]
              );
              assert(
                JSON.stringify(
                  contactRows.map((row) => ({
                    kind: row.kind,
                    value: row.value,
                    preferred: Number(row.preferred)
                  }))
                ) ===
                  JSON.stringify([
                    { kind: 'email', value: successEmail, preferred: 1 },
                    { kind: 'phone', value: successPhone, preferred: 0 }
                  ]),
                'Generated Booking success CRM contact projection is incomplete.'
              );
              const addressRows = await queryDatabase(
                `SELECT pa.role, pa.label, pa.preferred,
                    a.line1, a.postal_code AS postalCode, a.locality,
                    a.region, a.country_code AS countryCode
               FROM crm_party_addresses pa
               JOIN crm_addresses a ON a.id = pa.address_id
              WHERE pa.party_id = ?`,
                [partyId]
              );
              assert(
                addressRows.length === 1 &&
                  addressRows[0].role === 'other' &&
                  addressRows[0].label === 'booking' &&
                  Number(addressRows[0].preferred) === 1 &&
                  addressRows[0].line1 === successStreet &&
                  addressRows[0].postalCode === successPostalCode &&
                  addressRows[0].locality === successLocality &&
                  addressRows[0].region === successRegion &&
                  addressRows[0].countryCode === 'PL',
                'Generated Booking success CRM address projection is incomplete.'
              );
              const sourceRows = await queryDatabase(
                `SELECT source, source_key AS sourceKey, correlation_id AS correlationId
               FROM crm_party_sources
              WHERE party_id = ? AND source = 'booking.public-reservation.v1'`,
                [partyId]
              );
              assert(
                sourceRows.length === 1 &&
                  typeof sourceRows[0].sourceKey === 'string' &&
                  sourceRows[0].sourceKey.length > 0 &&
                  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u.test(
                    sourceRows[0].correlationId ?? ''
                  ),
                'Generated Booking success CRM provenance projection is incomplete.'
              );
              const crmAuditRows = await queryDatabase(
                `SELECT action, entity_type AS entityType, entity_id AS entityId, payload
               FROM audit_events
              WHERE action = 'crm.party.create'
                AND entity_type = 'crm_party'
                AND entity_id = ?`,
                [partyId]
              );
              const crmAuditPayload =
                typeof crmAuditRows[0]?.payload === 'string'
                  ? JSON.parse(crmAuditRows[0].payload)
                  : crmAuditRows[0]?.payload;
              assert(
                crmAuditRows.length === 1 &&
                  crmAuditPayload?.correlationId ===
                    sourceRows[0].correlationId &&
                  crmAuditPayload?.surface === 'system' &&
                  Number(crmAuditPayload?.version) === 1 &&
                  Number(crmAuditPayload?.counts?.names) === 1 &&
                  Number(crmAuditPayload?.counts?.contactPoints) === 2 &&
                  Number(crmAuditPayload?.counts?.addresses) === 1 &&
                  Number(crmAuditPayload?.counts?.provenance) === 1,
                'Generated Booking success CRM source is not linked to one safe system audit event.'
              );

              const proofRows = await queryDatabase(
                `SELECT handoff_proof_id AS handoffProofId,
                    reservation_id AS reservationId,
                    public_protocol_id AS protocolId,
                    correlation_id AS correlationId
               FROM booking_public_reservation_completion_proofs
              WHERE reservation_id = ? AND correlation_id = ?`,
                [reservation.id, successCorrelationId]
              );
              assert(
                proofRows.length === 1 &&
                  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
                    proofRows[0].handoffProofId
                  ) &&
                  proofRows[0].protocolId ===
                    'booking.public-reservation.confirm',
                'Generated Booking success did not create one durable completion proof.'
              );

              const auditRows = await queryDatabase(
                `SELECT outcome, facts
               FROM public_protocol_audit_events
              WHERE protocol_id = 'booking.public-reservation.confirm'
                AND correlation_id = ?
              ORDER BY created_at, id`,
                [successCorrelationId]
              );
              const auditOutcomes = auditRows.map((row) => row.outcome);
              assert(
                auditOutcomes.includes('accepted') &&
                  auditOutcomes.includes('completed'),
                'Generated Booking success omitted protocol acceptance/completion audit events.'
              );
              assert(
                !containsSuccessPrivateValue(JSON.stringify(auditRows)) &&
                  !JSON.stringify(auditRows).includes(
                    bookingPublicFixture.resourceId
                  ),
                'Generated Booking success protocol audit stored submitted PII or a private resource identifier.'
              );
              const quoteRows = await queryDatabase(
                `SELECT COUNT(*) AS count FROM booking_quotes
              WHERE resource_id = ? AND arrival = ? AND departure = ?`,
                [
                  bookingPublicFixture.resourceId,
                  bookingArrival,
                  bookingDeparture
                ]
              );
              const holdRows = await queryDatabase(
                `SELECT COUNT(*) AS count FROM booking_holds
              WHERE resource_id = ? AND arrival = ? AND departure = ?`,
                [
                  bookingPublicFixture.resourceId,
                  bookingArrival,
                  bookingDeparture
                ]
              );
              const quoteCount = Number(quoteRows[0]?.count);
              const holdCount = Number(holdRows[0]?.count);
              assert(
                quoteCount === 1 && holdCount === 1,
                `Generated Booking success created ${quoteCount} quotes and ${holdCount} holds; expected one of each.`
              );
              return Object.freeze({
                reservations: reservationRows.length,
                quotes: quoteCount,
                holds: holdCount,
                intakes: intakeRows.length,
                guests: guestRows.length,
                wishes: wishesRows.length,
                legalSnapshots: legalSnapshotRows.length,
                consentReceipts: receiptRows.length,
                consentSubjects: subjectRows.length,
                crmParties: partyRows.length,
                crmNames: nameRows.length,
                crmContacts: contactRows.length,
                crmAddresses: addressRows.length,
                crmSources: sourceRows.length,
                proofs: proofRows.length
              });
            };
            const beforeSuccessReplay = await readSuccessfulBookingAggregate();
            const replayedSuccess = await confirmBooking(
              successfulBooking,
              confirmationCookieHeader
            );
            const replayedSuccessBody = await replayedSuccess.text();
            assert(
              replayedSuccess.status === 303 &&
                replayedSuccess.headers.get('location') ===
                  '/en/booking?submitted=1',
              `Generated Booking success replay returned ${replayedSuccess.status} ${replayedSuccess.headers.get('location') ?? ''}.`
            );
            assert(
              !containsSuccessPrivateValue(replayedSuccessBody) &&
                !replayedSuccessBody.includes(bookingPublicFixture.resourceId),
              'Generated Booking success replay exposed submitted PII or the private resource identifier.'
            );
            const afterSuccessReplay = await readSuccessfulBookingAggregate();
            assert(
              JSON.stringify(afterSuccessReplay) ===
                JSON.stringify(beforeSuccessReplay),
              'Generated Booking success replay changed the logical Booking/CRM/Consent aggregate.'
            );
          }
        } else {
          assert(
            absentPublicBooking.status === 404,
            `Generated profile unexpectedly mounted a public Booking route (${absentPublicBooking.status}).`
          );
        }
      }
    });
  }

  async function exerciseAuthenticatedCrmPath() {
    const email = `crm-verifier-${randomUUID()}@example.invalid`;
    const password = 'crm-verifier-password-with-32-characters';
    const replacementPassword =
      'crm-verifier-replacement-password-with-32-characters';
    const validEnvironment = {
      DATABASE_URL: database.url,
      ...(includesBooking
        ? {
            BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
            BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
              'booking-internal@example.invalid',
            BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN:
              'booking-verifier.example.invalid',
            BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
            BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
            BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-active',
            BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
              {
                id: 'booking-active',
                key: Buffer.alloc(32, 16).toString('base64url')
              },
              {
                id: 'booking-retiring',
                key: Buffer.alloc(32, 17).toString('base64url')
              }
            ]),
            ...(isCombined
              ? {
                  ALTCHA_MASTER_SECRET: Buffer.alloc(32, 23).toString(
                    'base64url'
                  ),
                  BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
                    en: '/en/contact'
                  }),
                  BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID:
                    'booking-public-csrf-active',
                  BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
                    {
                      id: 'booking-public-csrf-active',
                      key: Buffer.alloc(32, 19).toString('base64url')
                    },
                    {
                      id: 'booking-public-csrf-retiring',
                      key: Buffer.alloc(32, 20).toString('base64url')
                    }
                  ]),
                  BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: Buffer.alloc(
                    32,
                    18
                  ).toString('base64url'),
                  BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '120',
                  BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
                  BOOKING_PUBLIC_RESERVATION_POLICY_VERSION:
                    'booking-public-v1',
                  BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
                    bookingPublicFixture.resourceId,
                  BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID:
                    'booking-public-reservation-v1',
                  BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE:
                    'terms-and-conditions',
                  BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
                  BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
                  BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID:
                    'booking-public-resume-active',
                  BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
                    {
                      id: 'booking-public-resume-active',
                      key: Buffer.alloc(32, 21).toString('base64url')
                    },
                    {
                      id: 'booking-public-resume-retiring',
                      key: Buffer.alloc(32, 22).toString('base64url')
                    }
                  ]),
                  BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE:
                    'privacy-policy',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL:
                    '2026-08-01',
                  BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en'
                }
              : {})
          }
        : {}),
      CRM_DEFAULT_PHONE_COUNTRY: 'PL',
      CRM_LOOKUP_ACTIVE_KEY_ID: 'active',
      CRM_LOOKUP_KEYS_JSON: JSON.stringify([
        { id: 'active', key: Buffer.alloc(32, 7).toString('base64url') }
      ]),
      CRM_RECTIFICATION_HMAC_KEY: Buffer.alloc(32, 9).toString('base64url'),
      ...(includesConsent
        ? {
            CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
            CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-active',
            CONSENT_CSRF_KEYS_JSON: JSON.stringify([
              {
                id: 'consent-csrf-active',
                key: Buffer.alloc(32, 12).toString('base64url')
              },
              {
                id: 'consent-csrf-retiring',
                key: Buffer.alloc(32, 13).toString('base64url')
              }
            ]),
            CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: Buffer.alloc(32, 14).toString(
              'base64url'
            ),
            CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-active',
            CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
              {
                id: 'consent-active',
                key: Buffer.alloc(32, 11).toString('base64url')
              },
              {
                id: 'consent-retiring',
                key: Buffer.alloc(32, 15).toString('base64url')
              }
            ])
          }
        : {}),
      ...(isStripeCheckout
        ? {
            STRIPE_CHECKOUT_MODE: 'test',
            STRIPE_CHECKOUT_RESTRICTED_API_KEY: 'rk_test_verifier',
            STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET: 'whsec_current_verifier',
            STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: 'whsec_previous_verifier',
            STRIPE_CHECKOUT_SUCCESS_URL:
              'https://example.invalid/booking/payment/complete',
            STRIPE_CHECKOUT_CANCEL_URL:
              'https://example.invalid/booking/payment/cancel',
            // Match the seeded deposit's one-hour due-by rule without touching the
            // rounded provider maximum. Adapter tests cover both expiry boundaries.
            STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: '3600',
            STRIPE_CHECKOUT_PRODUCT_LABEL: 'Reservation payment'
          }
        : {}),
      ...calendarEnvironment,
      BOOTSTRAP_ADMIN_EMAIL: email,
      BOOTSTRAP_ADMIN_NAME: 'CRM Verification Admin',
      BOOTSTRAP_ADMIN_PASSWORD: password
    };
    await pnpm(['db:bootstrap-admin'], siteDirectory, {
      env: validEnvironment
    });
    await verifyWorkers(validEnvironment);
    await withServer(validEnvironment, async (origin) => {
      const login = await fetch(`${origin}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin
        },
        body: JSON.stringify({ email, password })
      });
      assert(login.status === 200, `Admin sign-in returned ${login.status}.`);
      const cookies = login.headers.getSetCookie?.() ?? [];
      assert(
        cookies.length > 0,
        'Admin sign-in did not issue a session cookie.'
      );
      const cookieHeader = cookies
        .map((value) => value.split(';', 1)[0])
        .join('; ');
      const gatedCrmPage = await fetch(`${origin}/admin/crm`, {
        redirect: 'manual',
        headers: {
          accept: 'text/html',
          cookie: cookieHeader
        }
      });
      assert(
        gatedCrmPage.status === 303 &&
          gatedCrmPage.headers.get('location') === '/admin/change-password',
        `Temporary-password guard returned ${gatedCrmPage.status} ${gatedCrmPage.headers.get('location') ?? ''}.`
      );
      const passwordChangePage = await fetch(
        `${origin}/admin/change-password`,
        {
          headers: {
            accept: 'text/html',
            cookie: cookieHeader
          }
        }
      );
      assert(
        passwordChangePage.status === 200,
        `Temporary-password page returned ${passwordChangePage.status}.`
      );
      const passwordChangeBody = await passwordChangePage.text();
      for (const name of ['newPassword', 'confirmPassword']) {
        const input = inputElementByName(passwordChangeBody, name);
        assert(
          input !== undefined &&
            /\btype="password"/u.test(input) &&
            /\bautocomplete="new-password"/u.test(input),
          `Temporary-password page omitted its ${name} password control.`
        );
      }
      // Submit where the form says, as a browser does; the engine screen
      // names its action.
      const passwordChangeAction =
        /<form\b[^>]*\baction="([^"]*)"/u.exec(passwordChangeBody)?.[1] ?? '';
      assert(
        passwordChangeAction === '?/change',
        `Temporary-password form posts to "${passwordChangeAction}".`
      );
      const passwordChange = await fetch(
        `${origin}/admin/change-password${passwordChangeAction}`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: {
            accept: 'text/html',
            'content-type': 'application/x-www-form-urlencoded',
            cookie: cookieHeader,
            origin
          },
          body: new URLSearchParams({
            currentPassword: password,
            newPassword: replacementPassword,
            confirmPassword: replacementPassword
          })
        }
      );
      assert(
        passwordChange.status === 303 &&
          passwordChange.headers.get('location') === '/admin',
        `Temporary-password change returned ${passwordChange.status} ${passwordChange.headers.get('location') ?? ''}.`
      );
      const crmPage = await fetch(`${origin}/admin/crm`, {
        headers: {
          accept: 'text/html',
          cookie: cookieHeader
        }
      });
      assert(
        crmPage.status === 200,
        `Authenticated CRM list route returned ${crmPage.status}.`
      );
      const body = await crmPage.text();
      assert(
        /CRM|party|directory/iu.test(body),
        'Authenticated CRM route did not render the private directory surface.'
      );
      if (includesBooking) {
        const reservationPath = `${origin}/admin/booking/reservations`;
        const anonymousReservations = await fetch(reservationPath, {
          redirect: 'manual'
        });
        assert(
          anonymousReservations.status === 303 &&
            anonymousReservations.headers.get('location') === '/admin/login',
          'Anonymous reservation administration did not require login.'
        );
        const reservations = await fetch(reservationPath, {
          headers: { accept: 'text/html', cookie: cookieHeader }
        });
        const reservationBody = await reservations.text();
        assert(
          reservations.status === 200 &&
            reservationBody.includes('Booked stays') &&
            reservationBody.includes('name="reservationId"'),
          'Packed Booking reservation screen did not render its native browsing controls.'
        );
        assert(
          reservations.headers.get('cache-control')?.includes('no-store'),
          'Private reservation screen was cacheable.'
        );
        assert(
          !reservationBody.includes('quoteSnapshotHash') &&
            !reservationBody.includes('intakeSnapshotHash'),
          'Private reservation screen serialized internal evidence hashes.'
        );
      }
      if (includesConsent) {
        const consentPage = await fetch(`${origin}/admin/consent`, {
          headers: {
            accept: 'text/html',
            cookie: cookieHeader
          }
        });
        assert(
          consentPage.status === 200,
          `Authenticated Consent catalogue route returned ${consentPage.status}.`
        );
        const consentBody = await consentPage.text();
        assert(
          consentBody.includes('Consent catalogue') &&
            consentBody.includes('Controller purpose readiness') &&
            consentBody.includes('Controller readiness') &&
            consentBody.includes('necessary-only') &&
            consentBody.includes('Ready'),
          'Authenticated Consent route did not render the private, controller-bounded catalogue surface.'
        );
      }
    });
    // The production server above already proved the built site. The
    // development server is a separate module graph: Vite, not adapter-node,
    // resolves every server import, so a CMS package externalised for SSR only
    // fails here.
    await verifyDevAdmin(validEnvironment);
  }
  return { assertPublicAndPrivateBoundaries, exerciseAuthenticatedCrmPath };
}
