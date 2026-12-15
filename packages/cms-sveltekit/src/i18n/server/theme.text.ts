import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for the theme, keyed by the validation issue code the
 * server sends, qualified with the `theme.` domain.
 */
export const themeServerText = defineInterfaceText({
  en: {
    'theme.unsupported_schema':
      'These theme values are not in the expected form.',
    'theme.unknown_token':
      'This theme value is not declared by the site: {label}.',
    'theme.missing_token': 'This theme value is required: {label}.',
    'theme.unsupported_mode':
      'This mode is not supported for this theme value: {label}.',
    'theme.invalid_token_value':
      'This theme value is outside its allowed range: {label}.',
    'theme.insufficient_contrast':
      'The contrast is too low: {label}. Current ratio: {ratio}:1. Recommended ratio: {minimum}:1.',
    'theme.database_not_configured': 'The database is not configured.',
    'theme.admin_required':
      'Administrator access is required to change these settings.',
    'theme.changed_elsewhere':
      'The theme changed elsewhere. Read it again before saving.',
    'theme.read_first': 'Read the current theme again, then save.',
    'theme.invalid': 'These theme values are not valid.',
    'theme.invalid_payload': 'The submitted settings are not in a valid form.',
    'theme.code_owned':
      'This theme value is managed by the site and cannot be changed here: {label}.',
    'theme.saved': 'Theme settings saved.',
    'theme.restored': 'This version is now the current theme.',
    'theme.revision_required': 'Choose a version to restore.',
    'theme.settings_not_found': 'The saved theme settings were not found.',
    'theme.revision_not_found': 'This version was not found.',
    'theme.revision_incompatible':
      'This version does not match the current theme.'
  },
  pl: {
    'theme.unsupported_schema':
      'Te wartości motywu nie mają oczekiwanej formy.',
    'theme.unknown_token':
      'Ta wartość motywu nie jest zadeklarowana przez witrynę: {label}.',
    'theme.missing_token': 'Ta wartość motywu jest wymagana: {label}.',
    'theme.unsupported_mode':
      'Ten tryb nie jest obsługiwany dla tej wartości motywu: {label}.',
    'theme.invalid_token_value':
      'Ta wartość motywu wykracza poza dozwolony zakres: {label}.',
    'theme.insufficient_contrast':
      'Kontrast jest zbyt niski: {label}. Obecny współczynnik: {ratio}:1. Zalecany współczynnik: {minimum}:1.',
    'theme.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'theme.admin_required':
      'Aby zmienić te ustawienia, potrzebny jest dostęp administratora.',
    'theme.changed_elsewhere':
      'Motyw zmieniono w innym miejscu. Wczytaj go ponownie przed zapisaniem.',
    'theme.read_first': 'Wczytaj ponownie bieżący motyw, a następnie zapisz.',
    'theme.invalid': 'Te wartości motywu są nieprawidłowe.',
    'theme.invalid_payload': 'Przesłane ustawienia nie mają prawidłowej formy.',
    'theme.code_owned':
      'Tą wartością motywu zarządza witryna i nie można jej tu zmienić: {label}.',
    'theme.saved': 'Zapisano ustawienia motywu.',
    'theme.restored': 'Ta wersja jest teraz bieżącym motywem.',
    'theme.revision_required': 'Wybierz wersję do przywrócenia.',
    'theme.settings_not_found': 'Nie znaleziono zapisanych ustawień motywu.',
    'theme.revision_not_found': 'Nie znaleziono tej wersji.',
    'theme.revision_incompatible': 'Ta wersja nie pasuje do bieżącego motywu.'
  },
  de: {
    'theme.unsupported_schema':
      'Diese Designwerte haben nicht die erwartete Form.',
    'theme.unknown_token':
      'Dieser Designwert ist von der Website nicht deklariert: {label}.',
    'theme.missing_token': 'Dieser Designwert ist erforderlich: {label}.',
    'theme.unsupported_mode':
      'Dieser Modus wird für diesen Designwert nicht unterstützt: {label}.',
    'theme.invalid_token_value':
      'Dieser Designwert liegt außerhalb des zulässigen Bereichs: {label}.',
    'theme.insufficient_contrast':
      'Der Kontrast ist zu niedrig: {label}. Aktueller Wert: {ratio}:1. Empfohlener Wert: {minimum}:1.',
    'theme.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'theme.admin_required':
      'Zum Ändern dieser Einstellungen ist Administratorzugriff erforderlich.',
    'theme.changed_elsewhere':
      'Das Design wurde an anderer Stelle geändert. Laden Sie es vor dem Speichern erneut.',
    'theme.read_first':
      'Laden Sie das aktuelle Design erneut und speichern Sie dann.',
    'theme.invalid': 'Diese Designwerte sind ungültig.',
    'theme.invalid_payload':
      'Die übermittelten Einstellungen haben keine gültige Form.',
    'theme.code_owned':
      'Dieser Designwert wird von der Website verwaltet und kann hier nicht geändert werden: {label}.',
    'theme.saved': 'Designeinstellungen gespeichert.',
    'theme.restored': 'Diese Version ist jetzt das aktuelle Design.',
    'theme.revision_required': 'Wählen Sie eine Version zum Wiederherstellen.',
    'theme.settings_not_found':
      'Die gespeicherten Designeinstellungen wurden nicht gefunden.',
    'theme.revision_not_found': 'Diese Version wurde nicht gefunden.',
    'theme.revision_incompatible':
      'Diese Version passt nicht zum aktuellen Design.'
  }
});
