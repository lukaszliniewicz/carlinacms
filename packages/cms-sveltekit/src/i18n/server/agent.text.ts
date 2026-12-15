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
      'This authorization was revoked. The app must sign in again.'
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
      'Wycofano tę autoryzację. Aplikacja musi zalogować się ponownie.'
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
      'Diese Autorisierung wurde widerrufen. Die App muss sich erneut anmelden.'
  }
});
