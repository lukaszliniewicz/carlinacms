import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for the brand profile, keyed by the validation issue
 * code the server sends, qualified with the `brand.` domain. The English
 * wording is plainer than the server's where the server's was technical.
 */
export const brandServerText = defineInterfaceText({
  en: {
    'brand.unsupported_media_type':
      'This image type is not accepted here: {mimeType}.',
    'brand.media_too_small':
      'The image is too small. Minimum size: {width} × {height} pixels.',
    'brand.unsupported_schema':
      'These brand values are not in the expected form.',
    'brand.invalid_organization_name':
      'The organisation name must be plain text with at most 160 characters.',
    'brand.invalid_country_code': 'The country code must be two letters.',
    'brand.invalid_contact_type':
      'The contact type must be plain text with at most 120 characters.',
    'brand.unknown_media_role':
      'This brand role is not declared by the site: {label}.',
    'brand.invalid_media_id':
      'Choose an image from the media library: {label}.',
    'brand.invalid_decorative_state':
      'State whether this image is decorative: {label}.',
    'brand.decorative_not_allowed':
      'This image needs an image description: {label}.',
    'brand.invalid_alternative_text': 'The image description is not valid.',
    'brand.decorative_alt_not_empty':
      'A decorative image must have an empty image description.',
    'brand.unknown_locale':
      'Image descriptions can be written only in the languages of this site.',
    'brand.using_static_fallback':
      'This role uses the image declared by the site: {label}.',
    'brand.missing_media_asset':
      'The chosen image is not available and the declared image is used instead: {label}.',
    'brand.media_not_found': 'The chosen image was not found: {label}.',
    'brand.database_not_configured': 'The database is not configured.',
    'brand.admin_required':
      'Administrator access is required to change these settings.',
    'brand.changed_elsewhere':
      'The brand profile changed elsewhere. Read it again before saving.',
    'brand.read_first': 'Read the current brand profile again, then save.',
    'brand.invalid': 'These brand values are not valid.',
    'brand.invalid_payload': 'The submitted settings are not in a valid form.',
    'brand.code_owned':
      'This setting is managed by the site and cannot be changed here.',
    'brand.saved': 'Brand profile saved.'
  },
  pl: {
    'brand.unsupported_media_type':
      'Ten typ obrazu nie jest tu akceptowany: {mimeType}.',
    'brand.media_too_small':
      'Obraz jest zbyt mały. Minimalne wymiary w pikselach: {width} × {height}.',
    'brand.unsupported_schema': 'Te wartości marki nie mają oczekiwanej formy.',
    'brand.invalid_organization_name':
      'Nazwa organizacji musi być zwykłym tekstem o długości co najwyżej 160 znaków.',
    'brand.invalid_country_code': 'Kod kraju musi składać się z dwóch liter.',
    'brand.invalid_contact_type':
      'Typ kontaktu musi być zwykłym tekstem o długości co najwyżej 120 znaków.',
    'brand.unknown_media_role':
      'Ta rola marki nie jest zadeklarowana przez witrynę: {label}.',
    'brand.invalid_media_id': 'Wybierz obraz z biblioteki mediów: {label}.',
    'brand.invalid_decorative_state':
      'Określ, czy ten obraz jest dekoracyjny: {label}.',
    'brand.decorative_not_allowed':
      'Ten obraz potrzebuje opisu obrazu: {label}.',
    'brand.invalid_alternative_text': 'Opis obrazu jest nieprawidłowy.',
    'brand.decorative_alt_not_empty':
      'Dekoracyjny obraz musi mieć pusty opis obrazu.',
    'brand.unknown_locale':
      'Opisy obrazów można zapisać tylko w językach tej witryny.',
    'brand.using_static_fallback':
      'Ta rola używa obrazu zadeklarowanego przez witrynę: {label}.',
    'brand.missing_media_asset':
      'Wybrany obraz jest niedostępny i zamiast niego używany jest zadeklarowany obraz: {label}.',
    'brand.media_not_found': 'Nie znaleziono wybranego obrazu: {label}.',
    'brand.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'brand.admin_required':
      'Aby zmienić te ustawienia, potrzebny jest dostęp administratora.',
    'brand.changed_elsewhere':
      'Profil marki zmieniono w innym miejscu. Wczytaj go ponownie przed zapisaniem.',
    'brand.read_first':
      'Wczytaj ponownie bieżący profil marki, a następnie zapisz.',
    'brand.invalid': 'Te wartości marki są nieprawidłowe.',
    'brand.invalid_payload': 'Przesłane ustawienia nie mają prawidłowej formy.',
    'brand.code_owned':
      'Tym ustawieniem zarządza witryna i nie można go tu zmienić.',
    'brand.saved': 'Zapisano profil marki.'
  },
  de: {
    'brand.unsupported_media_type':
      'Dieser Bildtyp wird hier nicht akzeptiert: {mimeType}.',
    'brand.media_too_small':
      'Das Bild ist zu klein. Mindestgröße: {width} × {height} Pixel.',
    'brand.unsupported_schema':
      'Diese Markenwerte haben nicht die erwartete Form.',
    'brand.invalid_organization_name':
      'Der Name der Organisation muss Klartext mit höchstens 160 Zeichen sein.',
    'brand.invalid_country_code':
      'Die Länderkennung muss aus zwei Buchstaben bestehen.',
    'brand.invalid_contact_type':
      'Die Kontaktart muss Klartext mit höchstens 120 Zeichen sein.',
    'brand.unknown_media_role':
      'Diese Markenrolle ist von der Website nicht deklariert: {label}.',
    'brand.invalid_media_id': 'Wählen Sie ein Bild aus der Mediathek: {label}.',
    'brand.invalid_decorative_state':
      'Geben Sie an, ob dieses Bild dekorativ ist: {label}.',
    'brand.decorative_not_allowed':
      'Dieses Bild benötigt eine Bildbeschreibung: {label}.',
    'brand.invalid_alternative_text': 'Die Bildbeschreibung ist ungültig.',
    'brand.decorative_alt_not_empty':
      'Ein dekoratives Bild muss eine leere Bildbeschreibung haben.',
    'brand.unknown_locale':
      'Bildbeschreibungen können nur in den Sprachen dieser Website verfasst werden.',
    'brand.using_static_fallback':
      'Diese Rolle verwendet das von der Website deklarierte Bild: {label}.',
    'brand.missing_media_asset':
      'Das gewählte Bild ist nicht verfügbar und stattdessen wird das deklarierte Bild verwendet: {label}.',
    'brand.media_not_found': 'Das gewählte Bild wurde nicht gefunden: {label}.',
    'brand.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'brand.admin_required':
      'Zum Ändern dieser Einstellungen ist Administratorzugriff erforderlich.',
    'brand.changed_elsewhere':
      'Das Markenprofil wurde an anderer Stelle geändert. Laden Sie es vor dem Speichern erneut.',
    'brand.read_first':
      'Laden Sie das aktuelle Markenprofil erneut und speichern Sie dann.',
    'brand.invalid': 'Diese Markenwerte sind ungültig.',
    'brand.invalid_payload':
      'Die übermittelten Einstellungen haben keine gültige Form.',
    'brand.code_owned':
      'Diese Einstellung wird von der Website verwaltet und kann hier nicht geändert werden.',
    'brand.saved': 'Markenprofil gespeichert.'
  }
});
