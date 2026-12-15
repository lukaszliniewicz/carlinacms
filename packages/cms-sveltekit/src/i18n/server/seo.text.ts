import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for the search engine settings, keyed by the validation
 * issue code the server sends, qualified with the `seo.` domain.
 */
export const seoServerText = defineInterfaceText({
  en: {
    'seo.unsupported_schema':
      'These search engine settings are not in the expected form.',
    'seo.invalid_indexing_state':
      'Choose whether search engines may index this site.',
    'seo.missing_localization':
      'Search engine defaults are missing for a language: {language}.',
    'seo.invalid_site_name':
      'The site name must be plain text with at most 120 characters.',
    'seo.invalid_title_template':
      'The title template must be plain text and must include the page title.',
    'seo.invalid_plain_text':
      'This text is too long or contains formatting: {label}. Maximum length: {maximum} characters.',
    'seo.missing_default_description':
      'Pages without their own description will use their introduction in search results.',
    'seo.unknown_locale':
      'Search engine defaults can be set only for the languages of this site.',
    'seo.code_owned':
      'This setting is managed by the site and cannot be changed here.',
    'seo.database_not_configured': 'The database is not configured.',
    'seo.admin_required':
      'Administrator access is required to change these settings.',
    'seo.changed_elsewhere':
      'The search engine settings changed elsewhere. Read them again before saving.',
    'seo.read_first':
      'Read the current search engine settings again, then save.',
    'seo.invalid': 'These search engine settings are not valid.',
    'seo.invalid_payload': 'The submitted settings are not in a valid form.',
    'seo.saved': 'Search engine settings saved.'
  },
  pl: {
    'seo.unsupported_schema':
      'Te ustawienia wyszukiwarek nie mają oczekiwanej formy.',
    'seo.invalid_indexing_state':
      'Wybierz, czy wyszukiwarki mogą indeksować tę witrynę.',
    'seo.missing_localization':
      'Brakuje domyślnych ustawień wyszukiwarek dla języka: {language}.',
    'seo.invalid_site_name':
      'Nazwa witryny musi być zwykłym tekstem o długości co najwyżej 120 znaków.',
    'seo.invalid_title_template':
      'Szablon tytułu musi być zwykłym tekstem i musi zawierać tytuł strony.',
    'seo.invalid_plain_text':
      'Ten tekst jest zbyt długi lub zawiera znaczniki: {label}. Maksymalna liczba znaków: {maximum}.',
    'seo.missing_default_description':
      'Strony bez własnego opisu będą używać swojego wprowadzenia w wynikach wyszukiwania.',
    'seo.unknown_locale':
      'Domyślne ustawienia wyszukiwarek można ustawić tylko dla języków tej witryny.',
    'seo.code_owned':
      'Tym ustawieniem zarządza witryna i nie można go tu zmienić.',
    'seo.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'seo.admin_required':
      'Aby zmienić te ustawienia, potrzebny jest dostęp administratora.',
    'seo.changed_elsewhere':
      'Ustawienia wyszukiwarek zmieniono w innym miejscu. Wczytaj je ponownie przed zapisaniem.',
    'seo.read_first':
      'Wczytaj ponownie bieżące ustawienia wyszukiwarek, a następnie zapisz.',
    'seo.invalid': 'Te ustawienia wyszukiwarek są nieprawidłowe.',
    'seo.invalid_payload': 'Przesłane ustawienia nie mają prawidłowej formy.',
    'seo.saved': 'Zapisano ustawienia wyszukiwarek.'
  },
  de: {
    'seo.unsupported_schema':
      'Diese Suchmaschineneinstellungen haben nicht die erwartete Form.',
    'seo.invalid_indexing_state':
      'Wählen Sie aus, ob Suchmaschinen diese Website indexieren dürfen.',
    'seo.missing_localization':
      'Die Standardeinstellungen für Suchmaschinen fehlen für eine Sprache: {language}.',
    'seo.invalid_site_name':
      'Der Name der Website muss Klartext mit höchstens 120 Zeichen sein.',
    'seo.invalid_title_template':
      'Die Titelvorlage muss Klartext sein und den Seitentitel enthalten.',
    'seo.invalid_plain_text':
      'Dieser Text ist zu lang oder enthält Markierungen: {label}. Maximale Länge: {maximum} Zeichen.',
    'seo.missing_default_description':
      'Seiten ohne eigene Beschreibung verwenden in den Suchergebnissen ihre Einleitung.',
    'seo.unknown_locale':
      'Die Standardeinstellungen für Suchmaschinen können nur für die Sprachen dieser Website festgelegt werden.',
    'seo.code_owned':
      'Diese Einstellung wird von der Website verwaltet und kann hier nicht geändert werden.',
    'seo.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'seo.admin_required':
      'Zum Ändern dieser Einstellungen ist Administratorzugriff erforderlich.',
    'seo.changed_elsewhere':
      'Die Suchmaschineneinstellungen wurden an anderer Stelle geändert. Laden Sie sie vor dem Speichern erneut.',
    'seo.read_first':
      'Laden Sie die aktuellen Suchmaschineneinstellungen erneut und speichern Sie dann.',
    'seo.invalid': 'Diese Suchmaschineneinstellungen sind ungültig.',
    'seo.invalid_payload':
      'Die übermittelten Einstellungen haben keine gültige Form.',
    'seo.saved': 'Suchmaschineneinstellungen gespeichert.'
  }
});
