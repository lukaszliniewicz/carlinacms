import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSENT_PREFERENCE_FORM_FIELDS } from '@carlinacms/module-consent/public';
import {
  failGuardPortCreation,
  guardPortOptions,
  limiterChecks,
  rateLimit,
  resetGuardPorts,
  storedClaims
} from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  cookieHeader,
  outcome,
  postRequest,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  CLIENT_ADDRESS,
  ORIGIN,
  resetRecipeRouteState,
  type RecipeRouteState
} from '../support/recipe-routes/state';

vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/composition',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/selected-contributions',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/site-database',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/operations',
  () => import('../support/recipe-routes/site')
);
vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);

// The shipped policy is necessary-only. `holder.enabled` switches the route to
// a test policy with one optional purpose and a presentation that is ready.
const holder = vi.hoisted(() => ({
  enabled: false,
  presentationReady: true,
  policy: {
    policyVersion: 'analytics-v1',
    publicProtocolId: 'consent.preference.replace',
    optionalPurposes: [
      {
        purposeCode: 'analytics',
        expectedPolicyCode: 'analytics-policy',
        legalBasis: 'consent',
        noticeDocumentCode: 'analytics-notice',
        retentionPolicyCode: 'analytics-retention',
        providerGateIds: []
      }
    ]
  },
  presentation: {
    globalPolicyPath: '/privacy',
    noticePathTemplates: {
      'analytics-notice': '/privacy-documents/{documentCode}/{versionLabel}'
    }
  },
  notReadyPresentation: {
    globalPolicyPath: null,
    noticePathTemplates: {}
  }
}));
vi.mock(
  '../../packages/cms-cli/template/recipes/consent/files/src/lib/site/consent-preference-policy',
  async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
      ...actual,
      get consentPreferencePolicy() {
        return holder.enabled ? holder.policy : actual.consentPreferencePolicy;
      },
      get consentPreferencePresentation() {
        if (!holder.enabled) return actual.consentPreferencePresentation;
        return holder.presentationReady
          ? holder.presentation
          : holder.notReadyPresentation;
      }
    };
  }
);

interface PrivacySubmitRoute {
  POST(event: unknown): Promise<Response>;
}

const route = await importProfileModule<PrivacySubmitRoute>(
  'src/routes/[locale]/privacy-settings/submit/+server.ts'
);

const OPERATION_ID = 'consent.preference.replace';
const POLICY = {
  windowSeconds: 60,
  maxRequests: 20,
  idempotencyTtlSeconds: 86400,
  maxRetryAfterSeconds: 60
};
const RAW_SUBJECT_TOKEN = Buffer.alloc(32, 9).toString('base64url');
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  holder.enabled = false;
  holder.presentationReady = true;
});

interface SubmitOptions {
  readonly locale?: string;
  readonly idempotencyKey?: string;
  readonly purpose?: string;
  readonly fields?: readonly (readonly [string, string])[];
  readonly csrfToken?: string | null;
  readonly subject?: string | null;
  readonly csrfCookie?: string | null;
  readonly origin?: string | null;
  readonly secFetchSite?: string | null;
  readonly contentType?: string | null;
  readonly extraBody?: string;
}

function submission(options: SubmitOptions = {}) {
  const { protocol } = state.consentServices;
  const subject =
    options.subject === undefined ? RAW_SUBJECT_TOKEN : options.subject;
  const csrf =
    options.csrfToken === undefined
      ? protocol.boundCsrfProtector.issue(RAW_SUBJECT_TOKEN)
      : options.csrfToken;
  const body = new URLSearchParams();
  if (csrf !== null) body.append('csrf_token', csrf);
  body.append(
    'idempotency_key',
    options.idempotencyKey ?? '7c9e6679-7425-40de-944b-e07fc1f90ae7'
  );
  body.append(CONSENT_PREFERENCE_FORM_FIELDS.policyVersion, 'analytics-v1');
  body.append(CONSENT_PREFERENCE_FORM_FIELDS.locale, options.locale ?? 'en');
  body.append(CONSENT_PREFERENCE_FORM_FIELDS.submitIntent, 'save');
  body.append('purpose.analytics', options.purpose ?? 'granted');
  body.append('notice.analytics.document_code', 'analytics-notice');
  body.append('notice.analytics.version_label', '2026-08-01');
  body.append('notice.analytics.locale', options.locale ?? 'en');
  for (const [name, value] of options.fields ?? []) body.set(name, value);
  const cookies: [string, string][] = [];
  if (subject !== null) cookies.push([protocol.subjectCookie.name, subject]);
  const csrfCookie =
    options.csrfCookie === undefined ? csrf : options.csrfCookie;
  if (csrfCookie !== null)
    cookies.push([
      protocol.boundCsrfProtector.cookieOptions().name,
      csrfCookie
    ]);
  return routeEvent(
    postRequest(`/${options.locale ?? 'en'}/privacy-settings/submit`, {
      body: body.toString() + (options.extraBody ?? ''),
      cookie: cookieHeader(cookies),
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.secFetchSite === undefined
        ? {}
        : { secFetchSite: options.secFetchSite }),
      ...(options.contentType === undefined
        ? {}
        : { contentType: options.contentType })
    }),
    { locale: options.locale ?? 'en' }
  );
}

async function respond(request: ReturnType<typeof submission>) {
  const result = await outcome(() => route.POST(request.event));
  if (result.kind !== 'response')
    throw new Error(`Expected a response, got ${result.kind}.`);
  return result.response;
}

function registerHandler(
  proof: unknown = {
    kind: 'consent-preference-replacement-v1',
    id: randomUUID()
  }
) {
  const handler = vi.fn(async (_input: unknown, _context: unknown) => ({
    ok: true as const,
    data: { proof }
  }));
  state.operations.set(OPERATION_ID, handler);
  return handler;
}

const claimKey = (key = '7c9e6679-7425-40de-944b-e07fc1f90ae7') =>
  `${OPERATION_ID}|ip:${CLIENT_ADDRESS}|${key}`;

describe('Privacy settings submit route with the shipped necessary-only policy', () => {
  it('answers 404 with an empty body and creates no guard ports', async () => {
    const handler = registerHandler();
    const response = await respond(submission());
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(guardPortOptions).toHaveLength(0);
    expect(limiterChecks).toHaveLength(0);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 404 even when the services would fail', async () => {
    state.servicesFailure = new Error('composition unavailable');
    failGuardPortCreation();
    expect((await respond(submission())).status).toBe(404);
  });
});

describe('Privacy settings submit route with an optional purpose', () => {
  beforeEach(() => {
    holder.enabled = true;
  });

  it('answers 503 when the presentation is not ready', async () => {
    holder.presentationReady = false;
    const handler = registerHandler();
    const response = await respond(submission());
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
    expect(guardPortOptions).toHaveLength(0);
    expect(handler).not.toHaveBeenCalled();
  });

  it('replaces the preferences and redirects 303 to the saved page', async () => {
    const proofId = randomUUID();
    const handler = registerHandler({
      kind: 'consent-preference-replacement-v1',
      id: proofId
    });
    const response = await respond(submission());
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${ORIGIN}/en/privacy-settings?saved=1`
    );

    const expectedCandidates =
      await state.consentServices.protocol.subjectTokenProtector.protectForLookup(
        RAW_SUBJECT_TOKEN
      );
    expect(handler).toHaveBeenCalledOnce();
    const input = handler.mock.calls[0]![0] as {
      protectedToken: unknown;
      protectedTokenCandidates: unknown;
      entries: { name: string; value: string }[];
    };
    expect(input.protectedToken).toEqual(expectedCandidates[0]);
    expect(input.protectedTokenCandidates).toEqual(expectedCandidates);
    expect(input.entries).toEqual(
      expect.arrayContaining([
        { name: 'purpose.analytics', value: 'granted' },
        { name: 'notice.analytics.document_code', value: 'analytics-notice' },
        { name: 'notice.analytics.version_label', value: '2026-08-01' },
        { name: 'notice.analytics.locale', value: 'en' },
        { name: 'policy_version', value: 'analytics-v1' },
        { name: 'locale', value: 'en' },
        { name: 'consent_action', value: 'save' }
      ])
    );
    expect(input.entries.map((entry) => entry.name)).not.toContain(
      'csrf_token'
    );
    expect(input.entries.map((entry) => entry.name)).not.toContain(
      'idempotency_key'
    );

    expect(storedClaims().get(claimKey())!.response).toEqual({
      status: 200,
      body: { result: { code: 'preferences_saved', reference: proofId } }
    });
    expect(
      state.consentServices.preferenceRepository.verifyPreferenceHandoff
    ).toHaveBeenCalledWith({
      proofId,
      protocolId: OPERATION_ID,
      correlationId: expect.any(String)
    });
  });

  it('guards with the 20 per minute policy on the client address partition', async () => {
    registerHandler();
    await respond(submission());
    expect(guardPortOptions).toHaveLength(1);
    expect(guardPortOptions[0]!.policies).toEqual({ [OPERATION_ID]: POLICY });
    expect(guardPortOptions[0]!.canonicalOrigin).toBe(
      state.consentServices.protocol.canonicalOrigin
    );
    expect(limiterChecks).toEqual([
      { protocolId: OPERATION_ID, partition: `ip:${CLIENT_ADDRESS}` }
    ]);
    expect([...storedClaims().keys()]).toEqual([claimKey()]);
  });

  it('redirects again for a replay and does not invoke the handler a second time', async () => {
    const handler = registerHandler();
    const first = await respond(submission());
    const second = await respond(submission());
    expect(first.status).toBe(303);
    expect(second.status).toBe(303);
    expect(second.headers.get('location')).toBe(
      `${ORIGIN}/en/privacy-settings?saved=1`
    );
    expect(handler).toHaveBeenCalledOnce();
    expect(
      state.consentServices.preferenceRepository.verifyPreferenceHandoff
    ).toHaveBeenCalledOnce();
  });

  it('redirects to the locale path of an installed locale', async () => {
    registerHandler();
    const response = await respond(
      submission({ locale: 'pl', idempotencyKey: randomUUID() })
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      `${ORIGIN}/pl/privacy-settings?saved=1`
    );
  });

  it.each([
    ['a locale the site does not install', 'de'],
    ['a malformed locale', 'x y']
  ])('answers 404 for %s before the guard runs', async (_label, locale) => {
    const handler = registerHandler();
    const response = await respond(
      submission({ locale, idempotencyKey: randomUUID() })
    );
    expect(response.status).toBe(404);
    expect(response.headers.get('location')).toBeNull();
    expect(handler).not.toHaveBeenCalled();
    expect(storedClaims().size).toBe(0);
  });

  it('answers 409 for a different submission under the same idempotency key', async () => {
    const handler = registerHandler();
    await respond(submission());
    const response = await respond(submission({ purpose: 'denied' }));
    expect(response.status).toBe(409);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('answers 403 when the subject cookie is missing', async () => {
    const handler = registerHandler();
    const response = await respond(submission({ subject: null }));
    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 403 when the CSRF cookie is missing or the token is not bound to the subject', async () => {
    const handler = registerHandler();
    expect((await respond(submission({ csrfCookie: null }))).status).toBe(403);
    const other = state.consentServices.protocol.boundCsrfProtector.issue(
      Buffer.alloc(32, 3).toString('base64url')
    );
    expect((await respond(submission({ csrfToken: other }))).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 403 for a cross-origin request', async () => {
    const handler = registerHandler();
    const response = await respond(
      submission({ origin: 'https://evil.example', secFetchSite: 'cross-site' })
    );
    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 429 with the limiter retry-after', async () => {
    const handler = registerHandler();
    rateLimit(OPERATION_ID, 31);
    const response = await respond(submission());
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('31');
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 413 for a body over 16 KiB', async () => {
    const handler = registerHandler();
    const response = await respond(
      submission({ extraBody: `&padding=${'a'.repeat(16 * 1024)}` })
    );
    expect(response.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 415 for a body that is not urlencoded', async () => {
    const handler = registerHandler();
    const response = await respond(
      submission({ contentType: 'application/json' })
    );
    expect(response.status).toBe(415);
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a document code that is not a canonical segment',
      'notice.analytics.document_code',
      'Analytics/Notice'
    ],
    [
      'a version label that is not a canonical segment',
      'notice.analytics.version_label',
      '../2026'
    ]
  ])('answers 422 validation_failed for %s', async (_label, name, value) => {
    const handler = registerHandler();
    const response = await respond(submission({ fields: [[name, value]] }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: 'Some fields need attention.',
        fields: {}
      }
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    ['no proof', { ok: true, data: {} }],
    [
      'a proof of another kind',
      { ok: true, data: { proof: { kind: 'other-v1', id: randomUUID() } } }
    ],
    [
      'a proof whose id is not a version 4 uuid',
      {
        ok: true,
        data: {
          proof: {
            kind: 'consent-preference-replacement-v1',
            id: '10000000-0000-1000-8000-000000000001'
          }
        }
      }
    ],
    ['a failed result', { ok: false, status: 422, code: 'invalid' }]
  ])('answers 422 when the handler returns %s', async (_label, result) => {
    state.operations.set(
      OPERATION_ID,
      vi.fn(async () => result)
    );
    const response = await respond(submission());
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe('validation_failed');
    expect(
      state.consentServices.preferenceRepository.verifyPreferenceHandoff
    ).not.toHaveBeenCalled();
  });

  it('answers 422 when the subject token protector yields no candidates', async () => {
    const handler = registerHandler();
    state.consentServices.protocol = {
      ...state.consentServices.protocol,
      subjectTokenProtector: {
        protect: state.consentServices.protocol.subjectTokenProtector.protect,
        protectForLookup: async () => []
      }
    };
    const response = await respond(submission());
    expect(response.status).toBe(422);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 503 when the durable handoff cannot be proven', async () => {
    registerHandler();
    state.consentServices.preferenceRepository.verifyPreferenceHandoff.mockResolvedValueOnce(
      false
    );
    const response = await respond(submission());
    expect(response.status).toBe(503);
  });

  it('answers 503 when the guard ports cannot be created', async () => {
    registerHandler();
    failGuardPortCreation();
    expect((await respond(submission())).status).toBe(503);
  });

  it('answers 503 when the composition services fail', async () => {
    registerHandler();
    state.servicesFailure = new Error('composition unavailable');
    expect((await respond(submission())).status).toBe(503);
  });

  it('answers 503 when the site database read fails', async () => {
    registerHandler();
    state.databaseFailure = new Error('database unavailable');
    expect((await respond(submission())).status).toBe(503);
  });

  it('answers 503 when the locale lookup fails', async () => {
    const handler = registerHandler();
    state.localeFailure = new Error('settings unavailable');
    expect((await respond(submission())).status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 503 when the operation throws past the guard', async () => {
    state.operations.set(
      OPERATION_ID,
      vi.fn(async () => {
        throw new Error('unexpected');
      })
    );
    expect((await respond(submission())).status).toBe(503);
  });

  it('uses a version 4 uuid as the stored reference', async () => {
    registerHandler();
    await respond(submission());
    const body = storedClaims().get(claimKey())!.response!.body as {
      result: { reference: string };
    };
    expect(body.result.reference).toMatch(UUID_V4);
  });
});
