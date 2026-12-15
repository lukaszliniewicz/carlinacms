export const documentationLocaleMessageKeys = [
  'documentation',
  'documentationIntroduction',
  'documentationSearchLabel',
  'documentationSearchPlaceholder',
  'documentationNoResults',
  'documentationContents',
  'documentationOnThisPage',
  'documentationPrevious',
  'documentationNext',
  'documentationUpdated',
  'documentationMinimumVersion',
  'documentationAudience',
  'documentationAudiences',
  'documentationRelatedTools',
  'documentationOpenNavigation',
  'documentationCloseNavigation'
] as const;

export type DocumentationLocaleMessageKey =
  (typeof documentationLocaleMessageKeys)[number];

export type DocumentationLocaleMessages = Record<
  DocumentationLocaleMessageKey,
  string
>;

export const defaultDocumentationLocaleMessages: Record<
  string,
  DocumentationLocaleMessages
> = {
  en: {
    documentation: 'Documentation',
    documentationIntroduction:
      'Guides and reference material for learning, creating, and operating safely.',
    documentationSearchLabel: 'Search documentation',
    documentationSearchPlaceholder: 'Search guides',
    documentationNoResults: 'No documentation matched your search.',
    documentationContents: 'Documentation contents',
    documentationOnThisPage: 'On this page',
    documentationPrevious: 'Previous',
    documentationNext: 'Next',
    documentationUpdated: 'Updated {date}',
    documentationMinimumVersion: 'Version requirement: {version}',
    documentationAudience: 'For {audience}',
    documentationAudiences: 'Intended audience',
    documentationRelatedTools: 'Related agent tools',
    documentationOpenNavigation: 'Open documentation navigation',
    documentationCloseNavigation: 'Close documentation navigation'
  },
  de: {
    documentation: 'Dokumentation',
    documentationIntroduction:
      'Anleitungen und Referenzen zum Lernen, Erstellen und sicheren Betrieb.',
    documentationSearchLabel: 'Dokumentation durchsuchen',
    documentationSearchPlaceholder: 'Anleitungen durchsuchen',
    documentationNoResults: 'Keine passende Dokumentation gefunden.',
    documentationContents: 'Inhalt der Dokumentation',
    documentationOnThisPage: 'Auf dieser Seite',
    documentationPrevious: 'Zurück',
    documentationNext: 'Weiter',
    documentationUpdated: 'Aktualisiert am {date}',
    documentationMinimumVersion: 'Versionsanforderung: {version}',
    documentationAudience: 'Für {audience}',
    documentationAudiences: 'Zielgruppe',
    documentationRelatedTools: 'Zugehörige Agenten-Werkzeuge',
    documentationOpenNavigation: 'Dokumentationsnavigation öffnen',
    documentationCloseNavigation: 'Dokumentationsnavigation schließen'
  },
  pl: {
    documentation: 'Dokumentacja',
    documentationIntroduction:
      'Przewodniki i materiały pomocnicze do nauki, tworzenia i bezpiecznej obsługi.',
    documentationSearchLabel: 'Przeszukaj dokumentację',
    documentationSearchPlaceholder: 'Szukaj w przewodnikach',
    documentationNoResults: 'Nie znaleziono pasującej dokumentacji.',
    documentationContents: 'Spis dokumentacji',
    documentationOnThisPage: 'Na tej stronie',
    documentationPrevious: 'Poprzednia',
    documentationNext: 'Następna',
    documentationUpdated: 'Zaktualizowano {date}',
    documentationMinimumVersion: 'Wymagana wersja: {version}',
    documentationAudience: 'Dla: {audience}',
    documentationAudiences: 'Docelowi odbiorcy',
    documentationRelatedTools: 'Powiązane narzędzia agenta',
    documentationOpenNavigation: 'Otwórz nawigację dokumentacji',
    documentationCloseNavigation: 'Zamknij nawigację dokumentacji'
  }
};

export function fallbackDocumentationLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): DocumentationLocaleMessages {
  const messages =
    defaultDocumentationLocaleMessages[locale] ??
    defaultDocumentationLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No built-in Documentation message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withDocumentationLocaleMessages<
  T extends Record<string, string | undefined>
>(
  messages: T,
  locale: string,
  fallbackLocale = 'en'
): T & DocumentationLocaleMessages {
  return {
    ...fallbackDocumentationLocaleMessages(locale, fallbackLocale),
    ...messages
  };
}
