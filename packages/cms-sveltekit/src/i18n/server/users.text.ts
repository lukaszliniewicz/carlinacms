import { defineInterfaceText } from '../interface-text';

/**
 * Server messages for user administration and invitations, keyed by the
 * code the server sends, qualified with the `users.` domain.
 */
export const usersServerText = defineInterfaceText({
  en: {
    'users.database_not_configured': 'The database is not configured.',
    'users.admin_required': 'Administrator access is required to manage users.',
    'users.invalid_invitation':
      'Enter a name, a valid email address and an account setup method.',
    'users.email_already_exists':
      'An account with this email address already exists: {email}.',
    'users.sponsor_required':
      'An administrator must prepare an email-link invitation.',
    'users.create_failed':
      'Could not create the account. Try again or contact the administrator.',
    'users.invitation_sent': 'Account created and setup link sent to {email}.',
    'users.account_created':
      'Account created for {email}. Copy the temporary password now; it will not be shown again.',
    'users.name_and_email_required': 'Enter a name and an email address.',
    'users.invalid_setup_method': 'Choose a valid account setup method.',
    'users.access_updated': 'Access updated: {label}.',
    'users.read_first': 'Read the user list again, then save.',
    'users.not_found': 'This user was not found.',
    'users.changed_elsewhere':
      'This user changed elsewhere. Read the user list again.',
    'users.cannot_remove_own_admin':
      'You cannot remove your own administrator access or suspend your own account.',
    'users.last_admin':
      'The last active administrator cannot be demoted or suspended.',
    'users.invalid_ban_expiry': 'The suspension end date is not valid.',
    'users.temporary_password_length':
      'The temporary password must have between {minimum} and {maximum} characters.',
    'users.multiple_credentials':
      'This person has more than one sign-in method. An administrator must repair the sign-in data before the password can be reset.',
    'users.credential_changed':
      'The password changed elsewhere. Run the reset again.'
  },
  pl: {
    'users.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'users.admin_required':
      'Aby zarządzać użytkownikami, potrzebny jest dostęp administratora.',
    'users.invalid_invitation':
      'Podaj nazwę, prawidłowy adres e-mail i metodę zakładania konta.',
    'users.email_already_exists':
      'Konto z tym adresem e-mail już istnieje: {email}.',
    'users.sponsor_required':
      'Zaproszenie z linkiem musi przygotować administrator.',
    'users.create_failed':
      'Nie można utworzyć konta. Spróbuj ponownie lub skontaktuj się z administratorem.',
    'users.invitation_sent':
      'Utworzono konto i wysłano link do jego konfiguracji na adres: {email}.',
    'users.account_created':
      'Utworzono konto dla adresu: {email}. Skopiuj hasło tymczasowe teraz; nie zostanie ponownie wyświetlone.',
    'users.name_and_email_required': 'Podaj nazwę i adres e-mail.',
    'users.invalid_setup_method': 'Wybierz prawidłową metodę zakładania konta.',
    'users.access_updated': 'Zaktualizowano dostęp: {label}.',
    'users.read_first':
      'Wczytaj ponownie listę użytkowników, a następnie zapisz.',
    'users.not_found': 'Nie znaleziono tego użytkownika.',
    'users.changed_elsewhere':
      'Tego użytkownika zmieniono w innym miejscu. Wczytaj ponownie listę użytkowników.',
    'users.cannot_remove_own_admin':
      'Nie można odebrać sobie dostępu administratora ani zablokować własnego konta.',
    'users.last_admin':
      'Ostatni aktywny administrator nie może zostać zdegradowany ani zawieszony.',
    'users.invalid_ban_expiry':
      'Data zakończenia zawieszenia jest nieprawidłowa.',
    'users.temporary_password_length':
      'Hasło tymczasowe musi mieć od {minimum} do {maximum} znaków.',
    'users.multiple_credentials':
      'Ta osoba ma więcej niż jedną metodę logowania. Administrator musi naprawić dane logowania przed zresetowaniem hasła.',
    'users.credential_changed':
      'Hasło zmieniono w innym miejscu. Uruchom resetowanie ponownie.'
  },
  de: {
    'users.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'users.admin_required':
      'Zum Verwalten von Benutzern ist Administratorzugriff erforderlich.',
    'users.invalid_invitation':
      'Geben Sie einen Namen, eine gültige E-Mail-Adresse und eine Methode zur Kontoeinrichtung an.',
    'users.email_already_exists':
      'Ein Konto mit dieser E-Mail-Adresse existiert bereits: {email}.',
    'users.sponsor_required':
      'Ein Administrator muss eine Einladung mit Link vorbereiten.',
    'users.create_failed':
      'Das Konto konnte nicht erstellt werden. Versuchen Sie es erneut oder wenden Sie sich an den Administrator.',
    'users.invitation_sent':
      'Konto erstellt und Einrichtungslink gesendet an: {email}.',
    'users.account_created':
      'Konto erstellt für: {email}. Kopieren Sie das vorübergehende Passwort jetzt; es wird nicht erneut angezeigt.',
    'users.name_and_email_required':
      'Geben Sie einen Namen und eine E-Mail-Adresse an.',
    'users.invalid_setup_method':
      'Wählen Sie eine gültige Methode zur Kontoeinrichtung.',
    'users.access_updated': 'Zugriff aktualisiert: {label}.',
    'users.read_first':
      'Laden Sie die Benutzerliste erneut und speichern Sie dann.',
    'users.not_found': 'Dieser Benutzer wurde nicht gefunden.',
    'users.changed_elsewhere':
      'Dieser Benutzer wurde an anderer Stelle geändert. Laden Sie die Benutzerliste erneut.',
    'users.cannot_remove_own_admin':
      'Sie können sich nicht Ihre eigene Administratorberechtigung entziehen oder Ihr eigenes Konto sperren.',
    'users.last_admin':
      'Der letzte aktive Administrator kann nicht herabgestuft oder gesperrt werden.',
    'users.invalid_ban_expiry': 'Das Enddatum der Sperrung ist ungültig.',
    'users.temporary_password_length':
      'Das vorübergehende Passwort muss zwischen {minimum} und {maximum} Zeichen haben.',
    'users.multiple_credentials':
      'Diese Person hat mehr als eine Anmeldemethode. Ein Administrator muss die Anmeldedaten reparieren, bevor das Passwort zurückgesetzt werden kann.',
    'users.credential_changed':
      'Das Passwort wurde an anderer Stelle geändert. Führen Sie das Zurücksetzen erneut aus.'
  }
});
