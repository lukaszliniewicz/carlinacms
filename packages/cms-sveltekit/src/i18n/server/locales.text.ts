import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for website languages, keyed by the code the server
 * sends, qualified with the `locales.` domain.
 */
export const localesServerText = defineInterfaceText({
  en: {
    'locales.database_not_configured': 'The database is not configured.',
    'locales.admin_required':
      'Administrator access is required to manage languages.',
    'locales.not_found': 'This language was not found.',
    'locales.messages_not_found':
      'The interface messages of this language were not found.',
    'locales.create_fields_invalid':
      'Enter a language code, both names, the text direction and a region for link previews such as fr_FR.',
    'locales.update_fields_invalid':
      'Both names and a region for link previews such as fr_FR are required.',
    'locales.configuration_changed':
      'The language settings changed elsewhere. Reload and try again.',
    'locales.changed_elsewhere':
      'This language changed elsewhere. Reload and try again.',
    'locales.code_exists': 'A language with this code already exists.',
    'locales.not_ready':
      'This language is not ready to go live yet. Complete the checklist first.',
    'locales.primary_must_stay_active': 'The primary language must stay live.',
    'locales.primary_admin_required':
      'Administrator access is required to change the primary language.',
    'locales.configuration_not_found': 'The site configuration was not found.',
    'locales.primary_unknown': 'Choose one of the configured languages.',
    'locales.primary_not_active': 'The primary language must be live.',
    'locales.primary_locked':
      'The primary language cannot change once the site has pages.',
    'locales.unknown_message_keys':
      'Some interface messages are not known to this site.',
    'locales.messages_changed_elsewhere':
      'These interface messages changed elsewhere. Reload and try again.',
    'locales.active_messages_incomplete':
      'A live language needs every interface message.',
    'locales.created':
      'Language added as a draft. Complete its checklist before it goes live.',
    'locales.updated': 'Language saved.',
    'locales.activated': 'The language is live.',
    'locales.deactivated': 'The language is a draft again.',
    'locales.messages_saved': 'Interface messages saved.'
  },
  pl: {
    'locales.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'locales.admin_required':
      'Aby zarządzać językami, potrzebny jest dostęp administratora.',
    'locales.not_found': 'Nie znaleziono tego języka.',
    'locales.messages_not_found':
      'Nie znaleziono komunikatów interfejsu tego języka.',
    'locales.create_fields_invalid':
      'Podaj kod języka, obie nazwy, kierunek tekstu i region dla podglądów linków, np. fr_FR.',
    'locales.update_fields_invalid':
      'Wymagane są obie nazwy i region dla podglądów linków, np. fr_FR.',
    'locales.configuration_changed':
      'Ustawienia języków zmieniły się w innym miejscu. Wczytaj stronę ponownie i spróbuj jeszcze raz.',
    'locales.changed_elsewhere':
      'Ten język zmienił się w innym miejscu. Wczytaj stronę ponownie i spróbuj jeszcze raz.',
    'locales.code_exists': 'Język o tym kodzie już istnieje.',
    'locales.not_ready':
      'Ten język nie jest jeszcze gotowy do udostępnienia. Najpierw uzupełnij listę kontrolną.',
    'locales.primary_must_stay_active': 'Język główny musi pozostać dostępny.',
    'locales.primary_admin_required':
      'Aby zmienić język główny, potrzebny jest dostęp administratora.',
    'locales.configuration_not_found': 'Nie znaleziono konfiguracji witryny.',
    'locales.primary_unknown': 'Wybierz jeden ze skonfigurowanych języków.',
    'locales.primary_not_active': 'Język główny musi być dostępny.',
    'locales.primary_locked':
      'Nie można zmienić języka głównego, gdy witryna ma już strony.',
    'locales.unknown_message_keys':
      'Niektóre komunikaty interfejsu są nieznane tej witrynie.',
    'locales.messages_changed_elsewhere':
      'Te komunikaty interfejsu zmieniły się w innym miejscu. Wczytaj stronę ponownie i spróbuj jeszcze raz.',
    'locales.active_messages_incomplete':
      'Udostępniony język potrzebuje wszystkich komunikatów interfejsu.',
    'locales.created':
      'Język dodano jako wersję roboczą. Uzupełnij listę kontrolną, zanim go udostępnisz.',
    'locales.updated': 'Zapisano język.',
    'locales.activated': 'Język jest dostępny.',
    'locales.deactivated': 'Język jest znowu wersją roboczą.',
    'locales.messages_saved': 'Zapisano komunikaty interfejsu.'
  },
  de: {
    'locales.database_not_configured': 'Die Datenbank ist nicht eingerichtet.',
    'locales.admin_required':
      'Zum Verwalten von Sprachen ist Administratorzugriff nötig.',
    'locales.not_found': 'Diese Sprache wurde nicht gefunden.',
    'locales.messages_not_found':
      'Die Oberflächentexte dieser Sprache wurden nicht gefunden.',
    'locales.create_fields_invalid':
      'Geben Sie einen Sprachcode, beide Namen, die Schreibrichtung und eine Region für Linkvorschauen wie fr_FR an.',
    'locales.update_fields_invalid':
      'Beide Namen und eine Region für Linkvorschauen wie fr_FR sind erforderlich.',
    'locales.configuration_changed':
      'Die Spracheinstellungen wurden an anderer Stelle geändert. Laden Sie neu und versuchen Sie es noch einmal.',
    'locales.changed_elsewhere':
      'Diese Sprache wurde an anderer Stelle geändert. Laden Sie neu und versuchen Sie es noch einmal.',
    'locales.code_exists': 'Eine Sprache mit diesem Code gibt es bereits.',
    'locales.not_ready':
      'Diese Sprache kann noch nicht freigeschaltet werden. Erledigen Sie zuerst die Checkliste.',
    'locales.primary_must_stay_active':
      'Die Hauptsprache muss freigeschaltet bleiben.',
    'locales.primary_admin_required':
      'Zum Ändern der Hauptsprache ist Administratorzugriff nötig.',
    'locales.configuration_not_found':
      'Die Website-Konfiguration wurde nicht gefunden.',
    'locales.primary_unknown': 'Wählen Sie eine der eingerichteten Sprachen.',
    'locales.primary_not_active': 'Die Hauptsprache muss freigeschaltet sein.',
    'locales.primary_locked':
      'Die Hauptsprache kann nicht mehr geändert werden, sobald die Website Seiten hat.',
    'locales.unknown_message_keys':
      'Einige Oberflächentexte kennt diese Website nicht.',
    'locales.messages_changed_elsewhere':
      'Diese Oberflächentexte wurden an anderer Stelle geändert. Laden Sie neu und versuchen Sie es noch einmal.',
    'locales.active_messages_incomplete':
      'Eine freigeschaltete Sprache braucht alle Oberflächentexte.',
    'locales.created':
      'Die Sprache wurde als Entwurf hinzugefügt. Erledigen Sie ihre Checkliste, bevor sie freigeschaltet wird.',
    'locales.updated': 'Sprache gespeichert.',
    'locales.activated': 'Die Sprache ist freigeschaltet.',
    'locales.deactivated': 'Die Sprache ist wieder ein Entwurf.',
    'locales.messages_saved': 'Oberflächentexte gespeichert.'
  }
});
