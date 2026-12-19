import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for redirects, keyed by the code the server sends,
 * qualified with the `redirects.` domain.
 */
export const redirectsServerText = defineInterfaceText({
  en: {
    'redirects.database_not_configured': 'The database is not configured.',
    'redirects.admin_required':
      'Administrator access is required to manage redirects.',
    'redirects.invalid_paths':
      'Both addresses must be internal, start with one slash and contain no query or fragment.',
    'redirects.self': 'A redirect cannot point to itself.',
    'redirects.source_exists':
      'This source address already has a redirect: {path}.',
    'redirects.loop': 'This redirect would create a loop.',
    'redirects.source_live_page':
      'A live page answers at {path}, and this redirect would hide it. The same goes for the address written with a trailing slash or with percent-encoded characters, even on a site that redirects those spellings itself. Change the page address in the page editor instead.',
    'redirects.not_found': 'This redirect was not found.',
    'redirects.changed_elsewhere':
      'This redirect changed elsewhere. Read it again before saving.',
    'redirects.saved': 'Redirect saved.',
    'redirects.activated': 'Redirect activated.',
    'redirects.deactivated': 'Redirect deactivated.'
  },
  pl: {
    'redirects.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'redirects.admin_required':
      'Aby zarządzać przekierowaniami, potrzebny jest dostęp administratora.',
    'redirects.invalid_paths':
      'Obie ścieżki muszą być wewnętrznymi adresami zaczynającymi się od jednego ukośnika i nie mogą zawierać zapytania ani fragmentu.',
    'redirects.self': 'Przekierowanie nie może wskazywać na siebie.',
    'redirects.source_exists':
      'Ten adres źródłowy ma już przekierowanie: {path}.',
    'redirects.loop': 'To przekierowanie utworzyłoby pętlę.',
    'redirects.source_live_page':
      'Pod adresem {path} działa opublikowana strona, którą to przekierowanie by zasłoniło. Dotyczy to także adresu zapisanego z ukośnikiem na końcu lub ze znakami zakodowanymi procentowo, nawet gdy serwis sam przekierowuje takie zapisy. Zmień zamiast tego adres strony w edytorze strony.',
    'redirects.not_found': 'Nie znaleziono tego przekierowania.',
    'redirects.changed_elsewhere':
      'To przekierowanie zmieniono w innym miejscu. Wczytaj je ponownie przed zapisaniem.',
    'redirects.saved': 'Zapisano przekierowanie.',
    'redirects.activated': 'Włączono przekierowanie.',
    'redirects.deactivated': 'Wyłączono przekierowanie.'
  },
  de: {
    'redirects.database_not_configured':
      'Die Datenbank ist nicht konfiguriert.',
    'redirects.admin_required':
      'Zum Verwalten von Weiterleitungen ist Administratorzugriff erforderlich.',
    'redirects.invalid_paths':
      'Beide Pfade müssen interne Adressen sein, die mit einem Schrägstrich beginnen und keine Abfrage und kein Fragment enthalten.',
    'redirects.self': 'Eine Weiterleitung kann nicht auf sich selbst zeigen.',
    'redirects.source_exists':
      'Für diese Quelladresse besteht bereits eine Weiterleitung: {path}.',
    'redirects.loop': 'Diese Weiterleitung würde eine Schleife erzeugen.',
    'redirects.source_live_page':
      'Unter {path} ist eine veröffentlichte Seite erreichbar, die diese Weiterleitung verdecken würde. Das gilt auch für die Adresse mit abschließendem Schrägstrich oder mit prozentkodierten Zeichen, selbst wenn die Website solche Schreibweisen selbst umleitet. Ändern Sie stattdessen die Adresse der Seite im Seiteneditor.',
    'redirects.not_found': 'Diese Weiterleitung wurde nicht gefunden.',
    'redirects.changed_elsewhere':
      'Diese Weiterleitung wurde an anderer Stelle geändert. Laden Sie sie vor dem Speichern erneut.',
    'redirects.saved': 'Weiterleitung gespeichert.',
    'redirects.activated': 'Weiterleitung aktiviert.',
    'redirects.deactivated': 'Weiterleitung deaktiviert.'
  }
});
