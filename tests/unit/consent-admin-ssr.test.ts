// @vitest-environment node

import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { page } from '$app/state';
import ConsentAdminScreen from '@carlinacms/module-consent/components/ConsentAdminScreen.svelte';

afterEach(() => {
  delete page.data.interfaceLanguage;
});

describe('Consent administrator SSR', () => {
  it('renders native legal-document forms and keeps purposes read-only', () => {
    const { body } = render(ConsentAdminScreen, {
      props: {
        data: {
          activeLocales: ['en', 'pl'],
          controllerReadiness: {
            ready: false,
            mode: 'optional',
            policyVersion: 'optional-v1',
            optionalPurposeCount: 1,
            diagnostics: [
              {
                reasonCode: 'provider-gate-missing',
                purposeCode: 'analytics',
                gateId: 'analytics-gate'
              }
            ]
          },
          catalogue: {
            documents: [
              {
                id: 'document-1',
                code: 'privacy-notice',
                kind: 'privacy-notice',
                enabled: true,
                lockVersion: 2
              }
            ],
            versions: [
              {
                id: 'version-1',
                documentId: 'document-1',
                versionLabel: '2026.09',
                state: 'draft',
                lockVersion: 3
              }
            ],
            localizations: [
              {
                id: 'localization-en',
                versionId: 'version-1',
                locale: 'en',
                title: 'Privacy notice',
                bodyHtml: '<p>Canonical prose.</p>',
                lockVersion: 1
              }
            ],
            purposes: [
              {
                code: 'analytics',
                categoryCode: 'measurement',
                policyCode: 'analytics-v1',
                active: false,
                sortOrder: 10
              }
            ]
          }
        }
      }
    });
    expect(body).toContain('method="POST"');
    expect(body).toContain('action="?/saveLocalization"');
    expect(body).toContain('name="lockVersion" value="1"');
    expect(body).toContain('name="confirmation" value="publish" required');
    expect(body).toContain('Controller purpose readiness – read only');
    expect(body).toContain('Controller readiness – read only');
    expect(body).toContain('Not ready');
    expect(body).toContain('provider-gate-missing');
    expect(body).toContain('analytics-gate');
    expect(body).toContain('does not approve legal text');
    expect(body).toContain('analytics');
    expect(body).not.toMatch(/action="\?\/[^"]*purpose/iu);
    expect(body).not.toMatch(
      /name="(?:policyCode|activeProviderGate|legalBasis)"/u
    );
    expect(body).not.toMatch(/name="(?:gateId|purposeCode)"/u);
  });

  it('renders a no-JavaScript error summary with bounded recovered values', () => {
    const { body } = render(ConsentAdminScreen, {
      props: {
        data: {
          activeLocales: ['en', 'pl'],
          catalogue: {
            documents: [],
            versions: [],
            localizations: [],
            purposes: []
          }
        },
        form: {
          message: 'Check the document fields and try again.',
          values: {
            action: 'document creation',
            documentCode: 'privacy-notice'
          }
        }
      }
    });
    expect(body).toMatch(/role="alert"[^>]*aria-live="assertive"/u);
    expect(body).toContain('value="privacy-notice"');
  });

  it('renders in Polish when the interface language is Polish', () => {
    page.data.interfaceLanguage = 'pl';
    const { body, head } = render(ConsentAdminScreen, {
      props: {
        data: {
          activeLocales: ['en', 'pl'],
          controllerReadiness: {
            ready: false,
            mode: 'optional',
            policyVersion: 'optional-v1',
            optionalPurposeCount: 1,
            diagnostics: [
              {
                reasonCode: 'provider-gate-missing',
                purposeCode: 'analytics',
                gateId: 'analytics-gate'
              }
            ]
          },
          catalogue: {
            documents: [
              {
                id: 'document-1',
                code: 'privacy-notice',
                kind: 'privacy-notice',
                enabled: true,
                lockVersion: 2
              }
            ],
            versions: [
              {
                id: 'version-1',
                documentId: 'document-1',
                versionLabel: '2026.09',
                state: 'draft',
                lockVersion: 3
              }
            ],
            localizations: [
              {
                id: 'localization-en',
                versionId: 'version-1',
                locale: 'en',
                title: 'Privacy notice',
                bodyHtml: '<p>Canonical prose.</p>',
                lockVersion: 1
              }
            ],
            purposes: [
              {
                code: 'analytics',
                categoryCode: 'measurement',
                policyCode: 'analytics-v1',
                active: false,
                sortOrder: 10
              }
            ]
          }
        }
      }
    });
    expect(body).toContain('Katalog zgód');
    expect(head).toContain('<title>Katalog zgód · CarlinaCMS</title>');
    expect(body).toContain('Gotowość administratora – tylko do odczytu');
    expect(body).toContain('Niegotowe');
    expect(body).toContain('Informacja o prywatności');
    expect(body).toContain('Wersja robocza: angielski');
    expect(body).toContain('Brak: polski');
    expect(body).toContain('Zapisz wersję roboczą: angielski');
    expect(body).toContain('Opublikuj wersję');
    expect(body).toContain('Nieaktywny');
    expect(body).not.toContain('Consent catalogue');
    expect(body).not.toContain('Controller readiness');
  });
});
