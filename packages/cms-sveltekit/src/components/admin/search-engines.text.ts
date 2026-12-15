import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the Search engines screen: indexing and site-wide defaults. */
export const searchEnginesText = defineInterfaceText({
  en: {
    pageTitle: 'Search engines | {site} editor',
    eyebrow: 'Search and sharing defaults',
    heading: 'Search engines',
    introduction:
      'Set the words used across the whole site here. Each page can still have its own title, description and sharing image in the page editor.',
    indexing: 'Search engine indexing',
    allowIndexing:
      'Allow search engines to include public pages in search results',
    indexingHelp:
      'If you turn this off, search engines are told not to show any page from this site. Pages they already show may stay in search results for a while.',
    languageDefaults: 'Defaults for each language',
    siteName: 'Site name',
    titleTemplate: 'Title template',
    titleTemplateHelp:
      'The title must include {title}. You can also use {site} for the site name.',
    checks: 'Search engine checks',
    saveSettings: 'Save search engine settings',
    status: 'Preferred address and files',
    preferredAddressPattern: 'Preferred address pattern',
    siteMap: 'Site map',
    redirects: 'Redirects',
    open: 'Open',
    manageRedirects: 'Manage redirects'
  },
  pl: {
    pageTitle: 'Wyszukiwarki | Edytor witryny {site}',
    eyebrow: 'Domyślne ustawienia wyszukiwania i udostępniania',
    heading: 'Wyszukiwarki',
    introduction:
      'Ustaw tutaj teksty używane w całej witrynie. Każda strona może mieć własny tytuł, opis i obraz do udostępniania w edytorze strony.',
    indexing: 'Indeksowanie przez wyszukiwarki',
    allowIndexing:
      'Zezwól wyszukiwarkom na uwzględnianie publicznych stron w wynikach wyszukiwania',
    indexingHelp:
      'Wyłączenie tego informuje wyszukiwarki, aby nie pokazywały żadnej strony tej witryny. Strony już pokazywane mogą jeszcze przez jakiś czas pozostawać w wynikach wyszukiwania.',
    languageDefaults: 'Ustawienia domyślne dla każdego języka',
    siteName: 'Nazwa witryny',
    titleTemplate: 'Szablon tytułu',
    titleTemplateHelp:
      'Tytuł musi zawierać {title}. Możesz też użyć {site} jako nazwy witryny.',
    checks: 'Sprawdzenia wyszukiwarek',
    saveSettings: 'Zapisz ustawienia wyszukiwarek',
    status: 'Preferowany adres i pliki',
    preferredAddressPattern: 'Wzorzec preferowanego adresu',
    siteMap: 'Mapa witryny',
    redirects: 'Przekierowania',
    open: 'Otwórz',
    manageRedirects: 'Zarządzaj przekierowaniami'
  },
  de: {
    pageTitle: 'Suchmaschinen | Editor für {site}',
    eyebrow: 'Standardwerte für Suche und Teilen',
    heading: 'Suchmaschinen',
    introduction:
      'Legen Sie hier die Texte fest, die für die gesamte Website verwendet werden. Jede Seite kann in ihrem Editor weiterhin ihren eigenen Titel, ihre eigene Beschreibung und ihr eigenes Bild zum Teilen haben.',
    indexing: 'Indexierung durch Suchmaschinen',
    allowIndexing:
      'Suchmaschinen erlauben, öffentliche Seiten in Suchergebnisse aufzunehmen',
    indexingHelp:
      'Wenn Sie dies deaktivieren, werden Suchmaschinen angewiesen, keine Seite dieser Website zu zeigen. Bereits gezeigte Seiten können noch eine Zeit lang in den Suchergebnissen bleiben.',
    languageDefaults: 'Standardwerte für jede Sprache',
    siteName: 'Name der Website',
    titleTemplate: 'Titelvorlage',
    titleTemplateHelp:
      'Der Titel muss {title} enthalten. Sie können auch {site} für den Namen der Website verwenden.',
    checks: 'Prüfungen der Suchmaschinen',
    saveSettings: 'Suchmaschineneinstellungen speichern',
    status: 'Bevorzugte Adresse und Dateien',
    preferredAddressPattern: 'Muster der bevorzugten Adresse',
    siteMap: 'Übersicht aller Seiten',
    redirects: 'Weiterleitungen',
    open: 'Öffnen',
    manageRedirects: 'Weiterleitungen verwalten'
  }
});
