import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  cookieHeader,
  getRequest,
  outcome,
  routeEvent
} from '../support/recipe-routes/requests';
import {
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

// The shipped policy is necessary-only. `holder.enabled` switches the pages to
// a policy with one optional purpose and a presentation that is ready.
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

interface PageRoute {
  load(event: unknown): Promise<unknown>;
}

const settings = await importProfileModule<PageRoute>(
  'src/routes/[locale]/privacy-settings/+page.server.ts'
);
const documents = await importProfileModule<PageRoute>(
  'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts'
);

const RAW_SUBJECT = Buffer.alloc(32, 9).toString('base64url');
let state: RecipeRouteState;
const preferenceService = {
  readPublicCatalogue: vi.fn()
};

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  holder.enabled = false;
  holder.presentationReady = true;
  preferenceService.readPublicCatalogue.mockReset();
  (
    state.consentServices as unknown as Record<string, unknown>
  ).preferenceService = preferenceService;
});

function catalogue(locale = 'en', noticeCode = 'analytics-notice') {
  return {
    ok: true,
    data: {
      policyVersion: 'analytics-v1',
      locale,
      purposes: [
        {
          purposeCode: 'analytics',
          categoryCode: 'analytics',
          labelMessageKey: 'label.key',
          descriptionMessageKey: 'description.key',
          selected: true,
          notice: {
            documentCode: noticeCode,
            versionLabel: '2026-08-01',
            locale
          }
        }
      ]
    }
  };
}

function settingsEvent(
  options: {
    locale?: string;
    cookies?: Record<string, string>;
    query?: string;
  } = {}
) {
  const locale = options.locale ?? 'en';
  return routeEvent(
    getRequest(`/${locale}/privacy-settings${options.query ?? ''}`, {
      cookie: cookieHeader(options.cookies ?? {})
    }),
    { locale }
  );
}

const subjectCookieName = () =>
  state.consentServices.protocol.subjectCookie.name;
const csrfCookieName = () =>
  state.consentServices.protocol.boundCsrfProtector.cookieOptions().name;

describe('Privacy settings page', () => {
  it('shows the necessary-only view without reading a cookie or the catalogue', async () => {
    const prepared = settingsEvent();
    const result = await outcome(() => settings.load(prepared.event));
    expect(result).toMatchObject({
      kind: 'data',
      data: { necessaryOnly: true, saved: false }
    });
    expect(prepared.written).toEqual([]);
    expect(preferenceService.readPublicCatalogue).not.toHaveBeenCalled();
  });

  it('answers 503 for optional purposes whose presentation is not ready', async () => {
    holder.enabled = true;
    holder.presentationReady = false;
    const result = await outcome(() => settings.load(settingsEvent().event));
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Consent preferences are unavailable.'
    });
  });

  it('answers 503 when the Consent configuration fails', async () => {
    holder.enabled = true;
    state.servicesFailure = new Error('configuration exploded');
    const result = await outcome(() => settings.load(settingsEvent().event));
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Consent is temporarily unavailable.'
    });
    expect(preferenceService.readPublicCatalogue).not.toHaveBeenCalled();
  });

  it('issues the subject and CSRF cookies and the form for a first visit', async () => {
    holder.enabled = true;
    preferenceService.readPublicCatalogue.mockResolvedValue(catalogue());
    const prepared = settingsEvent({ query: '?saved=1' });
    const result = await outcome(() => settings.load(prepared.event));
    expect(result.kind).toBe('data');
    const data = (result as { data: Record<string, any> }).data;
    expect(data.necessaryOnly).toBe(false);
    expect(data.saved).toBe(true);
    expect(data.form.action).toBe('/en/privacy-settings/submit');
    expect(data.links.policy.href).toBe('/en/privacy');
    expect(data.catalogue.purposes[0]).toMatchObject({
      purposeCode: 'analytics',
      selected: true,
      notice: {
        href: '/en/privacy-documents/analytics-notice/2026-08-01',
        documentCode: 'analytics-notice',
        versionLabel: '2026-08-01',
        locale: 'en'
      }
    });
    expect(prepared.written.map((cookie) => cookie.name)).toEqual([
      subjectCookieName(),
      csrfCookieName()
    ]);
    const subject = prepared.written[0]!.value;
    expect(
      state.consentServices.protocol.boundCsrfProtector.validate(
        subject,
        prepared.written[1]!.value,
        data.form.csrfToken
      )
    ).toBe(true);
    expect(preferenceService.readPublicCatalogue).toHaveBeenCalledWith(
      expect.objectContaining({ locale: 'en' })
    );
  });

  it('keeps an existing subject cookie and sets only the CSRF cookie', async () => {
    holder.enabled = true;
    preferenceService.readPublicCatalogue.mockResolvedValue(catalogue());
    const prepared = settingsEvent({
      cookies: { [subjectCookieName()]: RAW_SUBJECT }
    });
    const result = await outcome(() => settings.load(prepared.event));
    expect(result.kind).toBe('data');
    expect(prepared.written.map((cookie) => cookie.name)).toEqual([
      csrfCookieName()
    ]);
  });

  it('answers 400 for a malformed or non-canonical subject cookie', async () => {
    holder.enabled = true;
    for (const value of [
      randomBytes(8).toString('base64url'),
      `${RAW_SUBJECT}=`
    ]) {
      const result = await outcome(() =>
        settings.load(
          settingsEvent({ cookies: { [subjectCookieName()]: value } }).event
        )
      );
      expect(result, value).toEqual({
        kind: 'error',
        status: 400,
        message: 'Invalid consent request.'
      });
    }
    const duplicated = routeEvent(
      getRequest('/en/privacy-settings', {
        cookie: `${subjectCookieName()}=${RAW_SUBJECT}; ${subjectCookieName()}=${RAW_SUBJECT}`
      }),
      { locale: 'en' }
    );
    expect(await outcome(() => settings.load(duplicated.event))).toEqual({
      kind: 'error',
      status: 400,
      message: 'Invalid consent request.'
    });
  });

  it('answers 503 when the catalogue is unavailable, in another locale, or names another notice', async () => {
    holder.enabled = true;
    const cookies = { [subjectCookieName()]: RAW_SUBJECT };
    for (const answer of [
      { ok: false },
      catalogue('de'),
      catalogue('en', 'other-notice')
    ]) {
      preferenceService.readPublicCatalogue.mockResolvedValue(answer);
      const result = await outcome(() =>
        settings.load(settingsEvent({ cookies }).event)
      );
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Consent preferences are unavailable.'
      });
    }
  });
});

describe('Privacy document page', () => {
  const ROUTE = {
    locale: 'en',
    documentCode: 'analytics-notice',
    versionLabel: '2026-08-01'
  };

  async function read(params: Record<string, string> = ROUTE) {
    return outcome(() =>
      documents.load(
        routeEvent(
          getRequest(
            `/${params.locale}/privacy-documents/${params.documentCode}/${params.versionLabel}`
          ),
          params
        ).event
      )
    );
  }

  it('returns the published localization the route names', async () => {
    state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
      ok: true,
      data: {
        ...ROUTE,
        title: 'Analytics notice',
        bodyHtml: '<p>Body</p>',
        internal: 'not exposed'
      }
    });
    expect(await read()).toEqual({
      kind: 'data',
      data: {
        document: {
          ...ROUTE,
          title: 'Analytics notice',
          bodyHtml: '<p>Body</p>'
        }
      }
    });
    expect(
      state.consentEvidence.readPublishedDocumentVersion
    ).toHaveBeenCalledWith(ROUTE);
  });

  it.each([
    ['a locale with a capital', { ...ROUTE, locale: 'EN' }],
    ['a locale with a space', { ...ROUTE, locale: 'e n' }],
    ['a locale of 36 characters', { ...ROUTE, locale: `a${'b'.repeat(35)}` }],
    ['a document code with a slash', { ...ROUTE, documentCode: 'a/b' }],
    ['an empty version label', { ...ROUTE, versionLabel: '' }]
  ])('answers 404 for %s without reading the store', async (_name, params) => {
    expect(await read(params)).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
    expect(
      state.consentEvidence.readPublishedDocumentVersion
    ).not.toHaveBeenCalled();
  });

  it('answers the same 404 for every missing localization', async () => {
    for (const answer of [
      { ok: false, status: 404, code: 'not_found' },
      { ok: false, status: 503, code: 'other' },
      { ok: false, status: 409, code: 'unavailable' }
    ]) {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue(
        answer
      );
      expect(await read()).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
    }
  });

  it('answers 503 only for a storage failure', async () => {
    state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
      ok: false,
      status: 503,
      code: 'unavailable'
    });
    expect(await read()).toEqual({
      kind: 'error',
      status: 503,
      message: 'Legal document storage is unavailable.'
    });
  });

  it('answers 503 when the Consent configuration fails', async () => {
    state.servicesFailure = new Error('configuration exploded');
    expect(await read()).toEqual({
      kind: 'error',
      status: 503,
      message: 'Consent is temporarily unavailable.'
    });
    expect(
      state.consentEvidence.readPublishedDocumentVersion
    ).not.toHaveBeenCalled();
  });

  it('answers 404 when the store returns another document, version or locale', async () => {
    for (const other of [
      { documentCode: 'other-notice' },
      { versionLabel: '2026-09-01' },
      { locale: 'de' }
    ]) {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
        ok: true,
        data: { ...ROUTE, title: 't', bodyHtml: 'b', ...other }
      });
      expect(await read()).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
    }
  });
});
