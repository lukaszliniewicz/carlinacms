import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the hero, search and sharing panels and the media choice. */
export const pagePanelsText = defineInterfaceText({
  en: {
    heroImage: 'Hero image',
    sharedImage: 'Shared image',
    heroLayout: 'Layout',
    heroLayoutSplit: 'Beside the text',
    heroLayoutSplitDescription: 'The image sits next to the heading',
    heroLayoutOverlay: 'Behind the text',
    heroLayoutOverlayDescription: 'The heading sits over a full-width image',
    imageDescription: 'Image description',
    imageDescriptionHelp: 'For people who cannot see the image.',
    sharedImageDescription: 'Shared image description',
    titleInSearchResults: 'Title in search results',
    descriptionInSearchResults: 'Description in search results',
    titleWhenShared: 'Title when shared',
    descriptionWhenShared: 'Description when shared',
    excludeFromSearch: 'Keep this page out of search engines',
    searchResultPreview: 'How a search result may look',
    sharesHeroImage:
      'Without an image of its own, the page shares its hero image.',
    sharesDefaultImage:
      "Without an image of its own, the page shares the site's default image.",
    fallbackHeading: 'Empty, so the page heading is used.',
    fallbackIntroduction: 'Empty, so the introduction is used.',
    fallbackHeroAlt: 'Empty, so the hero image description is used.',
    fallbackSeoTitle: 'Empty, so the title in search results is used.',
    fallbackMetaDescription:
      'Empty, so the description in search results is used.',
    charactersLeft: {
      one: '{count} character left.',
      other: '{count} characters left.'
    },
    decorativeOnly: 'Decorative only, nothing to describe',
    decorativeAltHelp: 'Not read out while the image is decorative.',
    heroImageEmpty: 'No hero image yet',
    chooseHeroImage: 'Choose hero image',
    replaceHeroImage: 'Replace hero image',
    removeHeroImage: 'Remove hero image',
    sharedImageEmpty: 'No shared image yet',
    chooseSharedImage: 'Choose shared image',
    replaceSharedImage: 'Replace shared image',
    removeSharedImage: 'Remove shared image',
    keepInViewAcross: 'Keep in view, across',
    keepInViewDown: 'Keep in view, down'
  },
  pl: {
    heroImage: 'Obraz główny',
    sharedImage: 'Obraz do udostępniania',
    heroLayout: 'Układ',
    heroLayoutSplit: 'Obok tekstu',
    heroLayoutSplitDescription: 'Obraz znajduje się obok nagłówka',
    heroLayoutOverlay: 'Za tekstem',
    heroLayoutOverlayDescription:
      'Nagłówek jest nałożony na obraz rozciągnięty na całą szerokość',
    imageDescription: 'Opis obrazu',
    imageDescriptionHelp: 'Dla osób, które nie widzą obrazu.',
    sharedImageDescription: 'Opis obrazu do udostępniania',
    titleInSearchResults: 'Tytuł w wynikach wyszukiwania',
    descriptionInSearchResults: 'Opis w wynikach wyszukiwania',
    titleWhenShared: 'Tytuł po udostępnieniu',
    descriptionWhenShared: 'Opis po udostępnieniu',
    excludeFromSearch: 'Wyklucz tę stronę z wyszukiwarek',
    searchResultPreview: 'Jak może wyglądać wynik wyszukiwania',
    sharesHeroImage: 'Bez własnego obrazu strona udostępnia obraz główny.',
    sharesDefaultImage:
      'Bez własnego obrazu strona udostępnia domyślny obraz witryny.',
    fallbackHeading: 'Pole jest puste, więc użyto nagłówka strony.',
    fallbackIntroduction: 'Pole jest puste, więc użyto wstępu.',
    fallbackHeroAlt: 'Pole jest puste, więc użyto opisu obrazu głównego.',
    fallbackSeoTitle:
      'Pole jest puste, więc użyto tytułu w wynikach wyszukiwania.',
    fallbackMetaDescription:
      'Pole jest puste, więc użyto opisu w wynikach wyszukiwania.',
    charactersLeft: {
      one: '{count} znak pozostał.',
      few: '{count} znaki pozostały.',
      many: '{count} znaków pozostało.',
      other: '{count} znaku pozostało.'
    },
    decorativeOnly: 'Tylko dekoracyjny, bez opisu',
    decorativeAltHelp: 'Nie jest odczytywany, gdy obraz jest dekoracyjny.',
    heroImageEmpty: 'Nie wybrano jeszcze obrazu głównego',
    chooseHeroImage: 'Wybierz obraz główny',
    replaceHeroImage: 'Zastąp obraz główny',
    removeHeroImage: 'Usuń obraz główny',
    sharedImageEmpty: 'Nie wybrano jeszcze obrazu do udostępniania',
    chooseSharedImage: 'Wybierz obraz do udostępniania',
    replaceSharedImage: 'Zastąp obraz do udostępniania',
    removeSharedImage: 'Usuń obraz do udostępniania',
    keepInViewAcross: 'Pozostaw w polu widzenia, w poziomie',
    keepInViewDown: 'Pozostaw w polu widzenia, w pionie'
  },
  de: {
    heroImage: 'Titelbild',
    sharedImage: 'Bild zum Teilen',
    heroLayout: 'Layout',
    heroLayoutSplit: 'Neben dem Text',
    heroLayoutSplitDescription: 'Das Bild sitzt neben der Überschrift',
    heroLayoutOverlay: 'Hinter dem Text',
    heroLayoutOverlayDescription:
      'Die Überschrift liegt über einem Bild in voller Breite',
    imageDescription: 'Bildbeschreibung',
    imageDescriptionHelp: 'Für Menschen, die das Bild nicht sehen können.',
    sharedImageDescription: 'Beschreibung des Bildes zum Teilen',
    titleInSearchResults: 'Titel in den Suchergebnissen',
    descriptionInSearchResults: 'Beschreibung in den Suchergebnissen',
    titleWhenShared: 'Titel beim Teilen',
    descriptionWhenShared: 'Beschreibung beim Teilen',
    excludeFromSearch: 'Diese Seite von Suchmaschinen ausschließen',
    searchResultPreview: 'So könnte ein Suchergebnis aussehen',
    sharesHeroImage: 'Ohne eigenes Bild teilt die Seite ihr Titelbild.',
    sharesDefaultImage:
      'Ohne eigenes Bild teilt die Seite das Standardbild der Website.',
    fallbackHeading: 'Leer, daher wird die Seitenüberschrift verwendet.',
    fallbackIntroduction: 'Leer, daher wird die Einleitung verwendet.',
    fallbackHeroAlt: 'Leer, daher wird die Titelbildbeschreibung verwendet.',
    fallbackSeoTitle:
      'Leer, daher wird der Titel in den Suchergebnissen verwendet.',
    fallbackMetaDescription:
      'Leer, daher wird die Beschreibung in den Suchergebnissen verwendet.',
    charactersLeft: {
      one: '{count} Zeichen übrig.',
      other: '{count} Zeichen übrig.'
    },
    decorativeOnly: 'Nur dekorativ, keine Beschreibung nötig',
    decorativeAltHelp: 'Wird nicht vorgelesen, während das Bild dekorativ ist.',
    heroImageEmpty: 'Noch kein Titelbild',
    chooseHeroImage: 'Titelbild auswählen',
    replaceHeroImage: 'Titelbild ersetzen',
    removeHeroImage: 'Titelbild entfernen',
    sharedImageEmpty: 'Noch kein Bild zum Teilen',
    chooseSharedImage: 'Bild zum Teilen auswählen',
    replaceSharedImage: 'Bild zum Teilen ersetzen',
    removeSharedImage: 'Bild zum Teilen entfernen',
    keepInViewAcross: 'Im Bild behalten, horizontal',
    keepInViewDown: 'Im Bild behalten, vertikal'
  }
});
