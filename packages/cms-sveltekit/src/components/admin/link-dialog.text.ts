import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** The link dialog: link text, destination choices and page loading. */
export const linkDialogText = defineInterfaceText({
  en: {
    pagesLoadSignIn: 'Pages could not be loaded. Sign in again to choose one.',
    pagesLoadFailed: 'Could not load pages.',
    currentLink: 'Current link: {href}',
    choosePageMessage: 'Choose a page.',
    linkTextRequired: 'Add the link text.',
    linkText: 'Link text',
    optional: 'optional',
    goesTo: 'Goes to',
    pageOnSite: 'Page on this site',
    choosePage: 'Choose a page',
    pageLabel: 'Page',
    noPagesPublished: 'No page in this language is published yet.',
    loadingPages: 'Loading pages…',
    addressChoice: 'Web, email or phone address',
    addressLabel: 'Address',
    addressExample: 'https://example.org or name@example.org',
    linkDestination: 'Link destination: {href}',
    removeLink: 'Remove link',
    useLink: 'Use this link'
  },
  pl: {
    pagesLoadSignIn:
      'Nie udało się wczytać stron. Zaloguj się ponownie, aby wybrać stronę.',
    pagesLoadFailed: 'Nie udało się wczytać stron.',
    currentLink: 'Obecny link: {href}',
    choosePageMessage: 'Wybierz stronę.',
    linkTextRequired: 'Dodaj tekst linku.',
    linkText: 'Tekst linku',
    optional: 'opcjonalnie',
    goesTo: 'Cel linku',
    pageOnSite: 'Strona w tej witrynie',
    choosePage: 'Wybierz stronę',
    pageLabel: 'Strona',
    noPagesPublished: 'W tym języku nie opublikowano jeszcze żadnej strony.',
    loadingPages: 'Wczytywanie stron…',
    addressChoice: 'Adres internetowy, e-mail lub numer telefonu',
    addressLabel: 'Adres',
    addressExample: 'https://example.org lub name@example.org',
    linkDestination: 'Cel linku: {href}',
    removeLink: 'Usuń link',
    useLink: 'Użyj tego linku'
  },
  de: {
    pagesLoadSignIn:
      'Seiten konnten nicht geladen werden. Melden Sie sich erneut an, um eine Seite auszuwählen.',
    pagesLoadFailed: 'Seiten konnten nicht geladen werden.',
    currentLink: 'Aktueller Link: {href}',
    choosePageMessage: 'Wählen Sie eine Seite aus.',
    linkTextRequired: 'Fügen Sie den Linktext hinzu.',
    linkText: 'Linktext',
    optional: 'optional',
    goesTo: 'Linkziel',
    pageOnSite: 'Seite auf dieser Website',
    choosePage: 'Seite auswählen',
    pageLabel: 'Seite',
    noPagesPublished: 'In dieser Sprache ist noch keine Seite veröffentlicht.',
    loadingPages: 'Seiten werden geladen …',
    addressChoice: 'Web-, E-Mail- oder Telefonadresse',
    addressLabel: 'Adresse',
    addressExample: 'https://example.org oder name@example.org',
    linkDestination: 'Linkziel: {href}',
    removeLink: 'Link entfernen',
    useLink: 'Diesen Link verwenden'
  }
});
