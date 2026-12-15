import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * Words for the contact editor chrome: the edit triggers and settings
 * dialogs that appear only in edit mode, and the settings notice the
 * server identifies by code (`contactEditorNoticeCode` in types).
 */
export const contactEditorText = defineInterfaceText({
  en: {
    messageForm: 'Message form',
    editContactFormText: 'Edit contact form text',
    formEditorEyebrow: 'Separate content block',
    formEditorDescription:
      'Edit the form heading, instructions and field labels independently from the contact highlight.',
    closeFormEditor: 'Close form editor',
    formTextLegend: 'Form text',
    headingLabel: 'Heading',
    instructionsLabel: 'Instructions',
    nameLabel: 'Name label',
    emailLabel: 'Email label',
    messageLabel: 'Message label',
    submitLabel: 'Submit label',
    requiredMarkerLabel: 'Required marker',
    saveFormText: 'Save form text',
    notMounted: 'Contact settings editing is not available on this site.',
    couldNotSaveFormText: 'Could not save form text.',
    directContact: 'Direct contact',
    editDirectContactDetails: 'Edit direct contact details',
    directContactEyebrow: 'Reusable highlight',
    directContactDescription:
      'Edit the address and contact routes shown in the grey highlight.',
    closeDirectContactEditor: 'Close direct contact editor',
    contactDetailsLegend: 'Contact details',
    nameFieldLabel: 'Name',
    streetLabel: 'Street',
    postcodeLabel: 'Postcode',
    cityLabel: 'City',
    displayedPhoneLabel: 'Displayed phone',
    phoneNumberLabel: 'Phone number for links',
    emailFieldLabel: 'Email',
    saveDirectContact: 'Save direct contact',
    couldNotSaveDirectContact: 'Could not save direct contact details.',
    editorNoticeEyebrow: 'Shared contact information',
    editorNoticeHeading: 'The contact card and form text are edited separately',
    editorNoticeDescription:
      'Keep the page body for supporting copy. Address, telephone, email and form labels use Contact settings.',
    editorNoticeLabel: 'Edit contact settings'
  },
  pl: {
    messageForm: 'Formularz wiadomości',
    editContactFormText: 'Edytuj tekst formularza kontaktowego',
    formEditorEyebrow: 'Osobny blok treści',
    formEditorDescription:
      'Edytuj nagłówek formularza, instrukcje i etykiety pól niezależnie od wyróżnienia kontaktowego.',
    closeFormEditor: 'Zamknij edytor formularza',
    formTextLegend: 'Tekst formularza',
    headingLabel: 'Nagłówek',
    instructionsLabel: 'Instrukcje',
    nameLabel: 'Etykieta pola imienia i nazwiska',
    emailLabel: 'Etykieta pola e-mail',
    messageLabel: 'Etykieta pola wiadomości',
    submitLabel: 'Etykieta przycisku wysyłania',
    requiredMarkerLabel: 'Oznaczenie pola obowiązkowego',
    saveFormText: 'Zapisz tekst formularza',
    notMounted: 'Edycja ustawień kontaktu nie jest dostępna na tej witrynie.',
    couldNotSaveFormText: 'Nie można zapisać tekstu formularza.',
    directContact: 'Kontakt bezpośredni',
    editDirectContactDetails: 'Edytuj dane kontaktu bezpośredniego',
    directContactEyebrow: 'Wyróżnienie do wielokrotnego użytku',
    directContactDescription:
      'Edytuj adres i dane kontaktowe pokazane w szarym wyróżnieniu.',
    closeDirectContactEditor: 'Zamknij edytor kontaktu bezpośredniego',
    contactDetailsLegend: 'Dane kontaktowe',
    nameFieldLabel: 'Imię i nazwisko',
    streetLabel: 'Ulica',
    postcodeLabel: 'Kod pocztowy',
    cityLabel: 'Miasto',
    displayedPhoneLabel: 'Widoczny numer telefonu',
    phoneNumberLabel: 'Numer telefonu do linków',
    emailFieldLabel: 'E-mail',
    saveDirectContact: 'Zapisz kontakt bezpośredni',
    couldNotSaveDirectContact:
      'Nie można zapisać danych kontaktu bezpośredniego.',
    editorNoticeEyebrow: 'Wspólne informacje kontaktowe',
    editorNoticeHeading:
      'Karta kontaktu i tekst formularza są edytowane osobno',
    editorNoticeDescription:
      'Tekst uzupełniający pozostaje w treści strony. Adres, telefon, e-mail i etykiety formularza zmienia się w ustawieniach kontaktu.',
    editorNoticeLabel: 'Edytuj ustawienia kontaktu'
  },
  de: {
    messageForm: 'Nachrichtenformular',
    editContactFormText: 'Text des Kontaktformulars bearbeiten',
    formEditorEyebrow: 'Separater Inhaltsblock',
    formEditorDescription:
      'Bearbeiten Sie die Formularüberschrift, die Hinweise und die Feldbezeichnungen unabhängig von der Kontakt-Hervorhebung.',
    closeFormEditor: 'Formular-Editor schließen',
    formTextLegend: 'Formulartext',
    headingLabel: 'Überschrift',
    instructionsLabel: 'Hinweise',
    nameLabel: 'Beschriftung des Namensfelds',
    emailLabel: 'Beschriftung des E-Mail-Felds',
    messageLabel: 'Beschriftung des Nachrichtenfelds',
    submitLabel: 'Beschriftung der Absende-Schaltfläche',
    requiredMarkerLabel: 'Kennzeichnung erforderlicher Felder',
    saveFormText: 'Formulartext speichern',
    notMounted:
      'Die Bearbeitung der Kontakteinstellungen ist auf dieser Website nicht verfügbar.',
    couldNotSaveFormText: 'Der Formulartext konnte nicht gespeichert werden.',
    directContact: 'Direkter Kontakt',
    editDirectContactDetails: 'Direkte Kontaktdaten bearbeiten',
    directContactEyebrow: 'Wiederverwendbare Hervorhebung',
    directContactDescription:
      'Bearbeiten Sie Adresse und Kontaktwege in der grauen Hervorhebung.',
    closeDirectContactEditor: 'Editor für direkten Kontakt schließen',
    contactDetailsLegend: 'Kontaktdaten',
    nameFieldLabel: 'Name',
    streetLabel: 'Straße',
    postcodeLabel: 'Postleitzahl',
    cityLabel: 'Ort',
    displayedPhoneLabel: 'Angezeigte Telefonnummer',
    phoneNumberLabel: 'Telefonnummer für Links',
    emailFieldLabel: 'E-Mail',
    saveDirectContact: 'Direkten Kontakt speichern',
    couldNotSaveDirectContact:
      'Die direkten Kontaktdaten konnten nicht gespeichert werden.',
    editorNoticeEyebrow: 'Gemeinsame Kontaktinformationen',
    editorNoticeHeading:
      'Die Kontaktkarte und der Formulartext werden getrennt bearbeitet',
    editorNoticeDescription:
      'Belassen Sie ergänzende Texte im Seiteninhalt. Adresse, Telefon, E-Mail und Formularbeschriftungen werden in den Kontakteinstellungen bearbeitet.',
    editorNoticeLabel: 'Kontakteinstellungen bearbeiten'
  }
});
