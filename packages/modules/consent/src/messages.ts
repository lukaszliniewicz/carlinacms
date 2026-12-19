/**
 * Stable, neutral interface messages for a site's consent-preference surface.
 *
 * These strings describe controls and status only. An installation supplies
 * its own policy, purpose-specific copy, notices, and legal content.
 */
export const consentLocaleMessageKeys = [
  'consent.preferences.title',
  'consent.preferences.description',
  'consent.preferences.necessary.legend',
  'consent.preferences.necessary.label',
  'consent.preferences.necessary.description',
  'consent.preferences.optional.legend',
  'consent.preferences.purposeNotice',
  'consent.preferences.save',
  'consent.preferences.necessaryOnly',
  'consent.preferences.links',
  'consent.preferences.necessaryOnlyConfigured',
  'consent.preferences.saved',
  'consent.preferences.unavailable',
  'consent.preferences.policyLink'
] as const;

export type ConsentLocaleMessageKey = (typeof consentLocaleMessageKeys)[number];
export type ConsentLocaleMessages = Record<ConsentLocaleMessageKey, string>;

/**
 * Stable roles consumed by the reusable widget and installation-owned
 * settings routes. Keeping this map beside the namespace prevents a route
 * from silently drifting to an unregistered localization key.
 */
export const consentPreferenceMessageKeys = Object.freeze({
  title: 'consent.preferences.title',
  description: 'consent.preferences.description',
  necessaryLegend: 'consent.preferences.necessary.legend',
  necessaryLabel: 'consent.preferences.necessary.label',
  necessaryDescription: 'consent.preferences.necessary.description',
  optionalLegend: 'consent.preferences.optional.legend',
  purposeNotice: 'consent.preferences.purposeNotice',
  saveChoices: 'consent.preferences.save',
  necessaryOnly: 'consent.preferences.necessaryOnly',
  linksLabel: 'consent.preferences.links',
  necessaryOnlyConfigured: 'consent.preferences.necessaryOnlyConfigured',
  saved: 'consent.preferences.saved',
  unavailable: 'consent.preferences.unavailable',
  policyLink: 'consent.preferences.policyLink'
} as const satisfies Readonly<Record<string, ConsentLocaleMessageKey>>);

export const defaultConsentLocaleMessages: Record<
  string,
  ConsentLocaleMessages
> = {
  en: {
    'consent.preferences.title': 'Privacy settings',
    'consent.preferences.description':
      'Choose which optional features may be enabled.',
    'consent.preferences.necessary.legend': 'Necessary storage',
    'consent.preferences.necessary.label': 'Always active',
    'consent.preferences.necessary.description':
      'Required for basic site operation.',
    'consent.preferences.optional.legend': 'Optional features',
    'consent.preferences.purposeNotice': 'Read the purpose notice',
    'consent.preferences.save': 'Save choices',
    'consent.preferences.necessaryOnly': 'Use necessary only',
    'consent.preferences.links': 'Privacy information',
    'consent.preferences.necessaryOnlyConfigured':
      'This site currently uses necessary storage only.',
    'consent.preferences.saved': 'Your privacy choices were saved.',
    'consent.preferences.unavailable':
      'Privacy settings are currently unavailable.',
    'consent.preferences.policyLink': 'Privacy information'
  },
  pl: {
    'consent.preferences.title': 'Ustawienia prywatności',
    'consent.preferences.description':
      'Wybierz, które opcjonalne funkcje mogą być włączone.',
    'consent.preferences.necessary.legend': 'Niezbędne przechowywanie',
    'consent.preferences.necessary.label': 'Zawsze aktywne',
    'consent.preferences.necessary.description':
      'Wymagane do podstawowego działania strony.',
    'consent.preferences.optional.legend': 'Funkcje opcjonalne',
    'consent.preferences.purposeNotice': 'Przeczytaj informację o celu',
    'consent.preferences.save': 'Zapisz wybór',
    'consent.preferences.necessaryOnly': 'Używaj tylko niezbędnych',
    'consent.preferences.links': 'Informacje o prywatności',
    'consent.preferences.necessaryOnlyConfigured':
      'Ta strona korzysta obecnie tylko z niezbędnego przechowywania.',
    'consent.preferences.saved': 'Zapisano wybór dotyczący prywatności.',
    'consent.preferences.unavailable':
      'Ustawienia prywatności są obecnie niedostępne.',
    'consent.preferences.policyLink': 'Informacje o prywatności'
  },
  de: {
    'consent.preferences.title': 'Datenschutzeinstellungen',
    'consent.preferences.description':
      'Wählen Sie aus, welche optionalen Funktionen aktiviert werden dürfen.',
    'consent.preferences.necessary.legend': 'Notwendige Speicherung',
    'consent.preferences.necessary.label': 'Immer aktiv',
    'consent.preferences.necessary.description':
      'Erforderlich für den grundlegenden Betrieb der Website.',
    'consent.preferences.optional.legend': 'Optionale Funktionen',
    'consent.preferences.purposeNotice': 'Zweckhinweis lesen',
    'consent.preferences.save': 'Auswahl speichern',
    'consent.preferences.necessaryOnly': 'Nur notwendige verwenden',
    'consent.preferences.links': 'Datenschutzhinweise',
    'consent.preferences.necessaryOnlyConfigured':
      'Diese Website verwendet derzeit nur notwendige Speicherung.',
    'consent.preferences.saved': 'Ihre Datenschutzauswahl wurde gespeichert.',
    'consent.preferences.unavailable':
      'Datenschutzeinstellungen sind derzeit nicht verfügbar.',
    'consent.preferences.policyLink': 'Datenschutzhinweise'
  }
};

export function fallbackConsentLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): ConsentLocaleMessages {
  const messages =
    defaultConsentLocaleMessages[locale] ??
    defaultConsentLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No built-in Consent interface-message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withConsentLocaleMessages<
  T extends Record<string, string | undefined>
>(
  messages: T,
  locale: string,
  fallbackLocale = 'en',
  fallbackOverrides: Partial<ConsentLocaleMessages> = {}
): T & ConsentLocaleMessages {
  return {
    ...fallbackConsentLocaleMessages(locale, fallbackLocale),
    ...fallbackOverrides,
    ...messages
  };
}
