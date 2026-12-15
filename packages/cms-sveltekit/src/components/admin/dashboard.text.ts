import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the admin dashboard: content status and the site foundation. */
export const dashboardText = defineInterfaceText({
  en: {
    pageTitle: 'Dashboard | {site} editor',
    eyebrow: 'Content workspace',
    heading: 'Dashboard',
    introduction:
      'Draft, review and publish pages in every language from one place.',
    viewWebsite: 'View website',
    contentStatus: 'Content status',
    pagesLabel: 'Pages in all languages',
    pagesNeedingReviewLabel: 'Pages needing review',
    activeLanguagesLabel: 'Active languages',
    systemStatusLabel: 'System status',
    systemHealthy: 'Healthy',
    systemDegraded: 'Needs attention',
    systemUnavailable: 'Unavailable',
    foundationHeading: 'Site foundation',
    organizationLabel: 'Organisation',
    publicLogoFromMedia: 'Public logo from the media library',
    staticFallbackLogo: 'Static fallback logo',
    defaultSharedImageSet: 'Default shared image set',
    noDefaultSharedImage: 'No default shared image',
    manageBrand: 'Manage brand',
    themeLabel: 'Theme',
    declaredTokens: {
      one: '{count} adjustable setting',
      other: '{count} adjustable settings'
    },
    themeWarnings: {
      one: '{count} validation or contrast warning',
      other: '{count} validation or contrast warnings'
    },
    manageTheme: 'Manage theme',
    searchEnginesLabel: 'Search engines',
    indexingEnabled: 'Enabled',
    indexingDisabled: 'Disabled',
    manageSearchEngines: 'Manage search engines',
    redirectsLabel: 'Redirects',
    activeRedirects: {
      one: '{count} active',
      other: '{count} active'
    },
    configuredRedirects: {
      one: '{count} configured in total',
      other: '{count} configured in total'
    },
    manageRedirects: 'Manage redirects',
    needsAttention: 'Needs attention',
    pagesHeading: 'Pages',
    viewAllPages: 'View all',
    needsReview: 'Needs review',
    editPage: 'Edit page'
  },
  pl: {
    pageTitle: 'Pulpit | Edytor witryny {site}',
    eyebrow: 'Obszar roboczy treści',
    heading: 'Pulpit',
    introduction:
      'Twórz wersje robocze, sprawdzaj i publikuj strony w każdym języku w jednym miejscu.',
    viewWebsite: 'Zobacz witrynę',
    contentStatus: 'Status treści',
    pagesLabel: 'Strony we wszystkich językach',
    pagesNeedingReviewLabel: 'Strony wymagające sprawdzenia',
    activeLanguagesLabel: 'Aktywne języki',
    systemStatusLabel: 'Status systemu',
    systemHealthy: 'Działający',
    systemDegraded: 'Wymaga uwagi',
    systemUnavailable: 'Niedostępny',
    foundationHeading: 'Podstawa witryny',
    organizationLabel: 'Organizacja',
    publicLogoFromMedia: 'Logo publiczne z biblioteki mediów',
    staticFallbackLogo: 'Statyczne logo zapasowe',
    defaultSharedImageSet: 'Ustawiony domyślny obraz do udostępniania',
    noDefaultSharedImage: 'Brak domyślnego obrazu do udostępniania',
    manageBrand: 'Zarządzaj marką',
    themeLabel: 'Motyw',
    declaredTokens: {
      one: '{count} ustawienie do zmiany',
      few: '{count} ustawienia do zmiany',
      many: '{count} ustawień do zmiany',
      other: '{count} ustawienia do zmiany'
    },
    themeWarnings: {
      one: '{count} ostrzeżenie dotyczące poprawności lub kontrastu',
      few: '{count} ostrzeżenia dotyczące poprawności lub kontrastu',
      many: '{count} ostrzeżeń dotyczących poprawności lub kontrastu',
      other: '{count} ostrzeżenia dotyczącego poprawności lub kontrastu'
    },
    manageTheme: 'Zarządzaj motywem',
    searchEnginesLabel: 'Wyszukiwarki',
    indexingEnabled: 'Włączone',
    indexingDisabled: 'Wyłączone',
    manageSearchEngines: 'Zarządzaj wyszukiwarkami',
    redirectsLabel: 'Przekierowania',
    activeRedirects: {
      one: '{count} aktywne przekierowanie',
      few: '{count} aktywne przekierowania',
      many: '{count} aktywnych przekierowań',
      other: '{count} aktywnego przekierowania'
    },
    configuredRedirects: {
      one: '{count} skonfigurowane łącznie',
      few: '{count} skonfigurowane łącznie',
      many: '{count} skonfigurowanych łącznie',
      other: '{count} skonfigurowanego łącznie'
    },
    manageRedirects: 'Zarządzaj przekierowaniami',
    needsAttention: 'Wymaga uwagi',
    pagesHeading: 'Strony',
    viewAllPages: 'Zobacz wszystkie',
    needsReview: 'Wymaga sprawdzenia',
    editPage: 'Edytuj stronę'
  },
  de: {
    pageTitle: 'Übersicht | Editor für {site}',
    eyebrow: 'Arbeitsbereich für Inhalte',
    heading: 'Übersicht',
    introduction:
      'Erstellen Sie Entwürfe, prüfen Sie Seiten und veröffentlichen Sie sie in jeder Sprache an einem Ort.',
    viewWebsite: 'Website ansehen',
    contentStatus: 'Inhaltsstatus',
    pagesLabel: 'Seiten in allen Sprachen',
    pagesNeedingReviewLabel: 'Zu prüfende Seiten',
    activeLanguagesLabel: 'Aktive Sprachen',
    systemStatusLabel: 'Systemstatus',
    systemHealthy: 'In Ordnung',
    systemDegraded: 'Aufmerksamkeit erforderlich',
    systemUnavailable: 'Nicht verfügbar',
    foundationHeading: 'Grundlagen der Website',
    organizationLabel: 'Organisation',
    publicLogoFromMedia: 'Öffentliches Logo aus der Mediathek',
    staticFallbackLogo: 'Statisches Ersatzlogo',
    defaultSharedImageSet: 'Standardbild zum Teilen festgelegt',
    noDefaultSharedImage: 'Kein Standardbild zum Teilen',
    manageBrand: 'Marke verwalten',
    themeLabel: 'Design',
    declaredTokens: {
      one: '{count} anpassbare Einstellung',
      other: '{count} anpassbare Einstellungen'
    },
    themeWarnings: {
      one: '{count} Warnung zu Gültigkeit oder Kontrast',
      other: '{count} Warnungen zu Gültigkeit oder Kontrast'
    },
    manageTheme: 'Design verwalten',
    searchEnginesLabel: 'Suchmaschinen',
    indexingEnabled: 'Aktiviert',
    indexingDisabled: 'Deaktiviert',
    manageSearchEngines: 'Suchmaschinen verwalten',
    redirectsLabel: 'Weiterleitungen',
    activeRedirects: {
      one: '{count} aktiv',
      other: '{count} aktiv'
    },
    configuredRedirects: {
      one: '{count} insgesamt konfiguriert',
      other: '{count} insgesamt konfiguriert'
    },
    manageRedirects: 'Weiterleitungen verwalten',
    needsAttention: 'Aufmerksamkeit erforderlich',
    pagesHeading: 'Seiten',
    viewAllPages: 'Alle ansehen',
    needsReview: 'Prüfung erforderlich',
    editPage: 'Seite bearbeiten'
  }
});
