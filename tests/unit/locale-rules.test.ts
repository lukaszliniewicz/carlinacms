import { describe, expect, it } from 'vitest';
import {
  validateLocaleStatusChange,
  primaryLocaleChangeRefusal,
  validatePrimaryLocaleChange
} from '@carlinacms/sveltekit/i18n/locale-rules';
import {
  defaultLocaleMessages,
  contentRendererLabels,
  mergeMissingLocaleMessages,
  missingLocaleMessageKeys
} from '@carlinacms/sveltekit/i18n/messages';

describe('locale administration rules', () => {
  it('guards the primary language from being disabled', () => {
    expect(
      validateLocaleStatusChange({
        code: 'en',
        primaryLocale: 'en',
        status: 'draft',
        activationReady: true
      })
    ).toMatch(/cannot be disabled/i);
    expect(
      validateLocaleStatusChange({
        code: 'de',
        primaryLocale: 'en',
        status: 'draft',
        activationReady: true
      })
    ).toBeNull();
  });

  it('blocks activation until all readiness requirements pass', () => {
    expect(
      validateLocaleStatusChange({
        code: 'fr',
        primaryLocale: 'en',
        status: 'active',
        activationReady: false
      })
    ).toMatch(/not ready/i);
    expect(
      validateLocaleStatusChange({
        code: 'fr',
        primaryLocale: 'en',
        status: 'active',
        activationReady: true
      })
    ).toBeNull();
  });

  it('locks primary-language changes after localized groups exist', () => {
    expect(
      primaryLocaleChangeRefusal({
        currentPrimaryLocale: 'en',
        nextPrimaryLocale: 'de',
        nextStatus: 'active',
        localizedContentGroupsExist: true
      })
    ).toMatchObject({ code: 'locales.primary_locked' });
    expect(
      primaryLocaleChangeRefusal({
        currentPrimaryLocale: 'en',
        nextPrimaryLocale: 'de',
        nextStatus: 'active',
        localizedContentGroupsExist: false
      })
    ).toBeNull();
    expect(
      primaryLocaleChangeRefusal({
        currentPrimaryLocale: 'en',
        nextPrimaryLocale: 'fr',
        nextStatus: 'draft',
        localizedContentGroupsExist: false
      })
    ).toMatchObject({ code: 'locales.primary_not_active' });
    // The string form stays for existing callers.
    expect(
      validatePrimaryLocaleChange({
        currentPrimaryLocale: 'en',
        nextPrimaryLocale: 'fr',
        nextStatus: 'draft',
        localizedContentGroupsExist: false
      })
    ).toBe('The primary language must be active.');
  });

  it('requires every typed interface-message key', () => {
    expect(missingLocaleMessageKeys(defaultLocaleMessages.en)).toEqual([]);
    expect(missingLocaleMessageKeys({ language: 'Language' })).toContain(
      'pageNotFound'
    );
  });

  it('maps persisted locale messages into reusable renderer controls', () => {
    const labels = contentRendererLabels(defaultLocaleMessages.de);
    expect(labels.lightboxLabels.itemPosition(2, 5)).toBe('2 von 5');
    expect(labels.codeLabels.copy).toBe('Code kopieren');
    expect(labels.diagramLabels.expand).toBe('Diagramm vergrößern');
  });

  it('adds missing defaults without replacing editor-owned messages', () => {
    expect(
      mergeMissingLocaleMessages(
        {
          language: 'Editor translation',
          documentation: '',
          custom: 'Keep me'
        },
        {
          language: 'Language',
          documentation: 'Documentation'
        }
      )
    ).toEqual({
      messages: {
        language: 'Editor translation',
        documentation: 'Documentation',
        custom: 'Keep me'
      },
      addedKeys: ['documentation']
    });
  });
});
