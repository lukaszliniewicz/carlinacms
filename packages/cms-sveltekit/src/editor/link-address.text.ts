import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Link address rules and the kinds of address a field allows. */
export const linkAddressText = defineInterfaceText({
  en: {
    pageOnThisSite: 'a page on this site',
    webAddress: 'a web address',
    emailAddress: 'an email address',
    phoneNumber: 'a phone number',
    typeAddress: 'Type an address.',
    addressTooLong: 'Use an address of at most {count} characters.',
    invalidAddress:
      'Use a page on this site, or a full web, email or phone address.',
    notAllowed: 'This link can only go to {allowed}.'
  },
  pl: {
    pageOnThisSite: 'strona w tej witrynie',
    webAddress: 'adres internetowy',
    emailAddress: 'adres e-mail',
    phoneNumber: 'numer telefonu',
    typeAddress: 'Wpisz adres.',
    addressTooLong: 'Adres jest za długi. Limit znaków: {count}.',
    invalidAddress:
      'Użyj strony w tej witrynie albo pełnego adresu internetowego, adresu e-mail lub numeru telefonu.',
    notAllowed: 'Dozwolone cele tego linku: {allowed}.'
  },
  de: {
    pageOnThisSite: 'Seite auf dieser Website',
    webAddress: 'Webadresse',
    emailAddress: 'E-Mail-Adresse',
    phoneNumber: 'Telefonnummer',
    typeAddress: 'Geben Sie eine Adresse ein.',
    addressTooLong: 'Verwenden Sie eine Adresse mit höchstens {count} Zeichen.',
    invalidAddress:
      'Verwenden Sie eine Seite auf dieser Website oder eine vollständige Web-, E-Mail- oder Telefonadresse.',
    notAllowed: 'Erlaubte Ziele für diesen Link: {allowed}.'
  }
});
