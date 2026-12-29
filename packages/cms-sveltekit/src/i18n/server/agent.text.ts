import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for agent access (app passwords and authorizations),
 * keyed by the code the server sends, qualified with the `agent.` domain.
 */
export const agentServerText = defineInterfaceText({
  en: {
    'agent.database_not_configured': 'The database is not configured.',
    'agent.name_and_scope_required':
      'Give the app password a name and at least one permission.',
    'agent.invalid_expiry_or_limit': 'Choose a valid expiry and request limit.',
    'agent.created':
      'App password created. Copy it now; it will not be shown again.',
    'agent.not_found': 'This app password was not found.',
    'agent.revoked': 'App password revoked.',
    'agent.consent_not_found': 'This authorization consent was not found.',
    'agent.consent_revoked':
      'This authorization was revoked. The app must sign in again.',
    'agent.consent_updated':
      'Permissions changed. The app uses them from its next request; some apps show new tools only after a restart.',
    'agent.permission_required':
      'Choose at least one permission, or revoke the app instead.',
    'agent.only_owner_adds_permissions':
      'Only the person who connected this app can add permissions to it.',
    'agent.trusted_app_fixed':
      'This app is trusted to connect without consent, so its permissions cannot be changed here.'
  },
  pl: {
    'agent.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'agent.name_and_scope_required':
      'Nadaj hasłu aplikacji nazwę i wybierz co najmniej jedno uprawnienie.',
    'agent.invalid_expiry_or_limit':
      'Wybierz prawidłowy termin ważności i limit żądań.',
    'agent.created':
      'Utworzono hasło aplikacji. Skopiuj je teraz; nie zostanie ponownie wyświetlone.',
    'agent.not_found': 'Nie znaleziono tego hasła aplikacji.',
    'agent.revoked': 'Wycofano hasło aplikacji.',
    'agent.consent_not_found': 'Nie znaleziono tej zgody na autoryzację.',
    'agent.consent_revoked':
      'Wycofano tę autoryzację. Aplikacja musi zalogować się ponownie.',
    'agent.consent_updated':
      'Zmieniono uprawnienia. Aplikacja użyje ich przy następnym żądaniu; niektóre aplikacje pokazują nowe narzędzia dopiero po ponownym uruchomieniu.',
    'agent.permission_required':
      'Wybierz co najmniej jedno uprawnienie albo wycofaj dostęp aplikacji.',
    'agent.only_owner_adds_permissions':
      'Tylko osoba, która połączyła tę aplikację, może dodać jej uprawnienia.',
    'agent.trusted_app_fixed':
      'Ta aplikacja jest zaufana i łączy się bez zgody, więc jej uprawnień nie można tu zmienić.'
  },
  de: {
    'agent.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'agent.name_and_scope_required':
      'Geben Sie dem App-Passwort einen Namen und mindestens eine Berechtigung.',
    'agent.invalid_expiry_or_limit':
      'Wählen Sie eine gültige Ablaufzeit und ein gültiges Anfragelimit.',
    'agent.created':
      'App-Passwort erstellt. Kopieren Sie es jetzt; es wird nicht erneut angezeigt.',
    'agent.not_found': 'Dieses App-Passwort wurde nicht gefunden.',
    'agent.revoked': 'App-Passwort widerrufen.',
    'agent.consent_not_found':
      'Diese Autorisierungszustimmung wurde nicht gefunden.',
    'agent.consent_revoked':
      'Diese Autorisierung wurde widerrufen. Die App muss sich erneut anmelden.',
    'agent.consent_updated':
      'Berechtigungen geändert. Die App verwendet sie ab der nächsten Anfrage; manche Apps zeigen neue Werkzeuge erst nach einem Neustart.',
    'agent.permission_required':
      'Wählen Sie mindestens eine Berechtigung aus oder widerrufen Sie den Zugang der App.',
    'agent.only_owner_adds_permissions':
      'Nur die Person, die diese App verbunden hat, kann ihr Berechtigungen hinzufügen.',
    'agent.trusted_app_fixed':
      'Diese App ist vertrauenswürdig und verbindet sich ohne Zustimmung, daher lassen sich ihre Berechtigungen hier nicht ändern.'
  }
});
