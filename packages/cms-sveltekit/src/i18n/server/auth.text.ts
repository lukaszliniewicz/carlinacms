import { defineInterfaceText } from '../interface-text';

/**
 * Better Auth error messages for the sign-in, password and two-factor
 * screens, keyed by the library error code lower-cased and qualified
 * with the `auth.` domain (the library sends UPPER_SNAKE codes such as
 * `INVALID_EMAIL_OR_PASSWORD`).
 */
export const authServerText = defineInterfaceText({
  en: {
    'auth.invalid_email_or_password':
      'The email address or password is not correct.',
    'auth.invalid_email': 'The email address is not valid.',
    'auth.email_not_verified': 'Verify your email address before signing in.',
    'auth.failed_to_create_session':
      'The sign-in could not be completed. Try again in a moment.',
    'auth.email_password_disabled':
      'Email sign-in is not available on this site.',
    'auth.reset_password_disabled':
      'Password reset is not available on this site.',
    'auth.invalid_token':
      'This reset link is not valid or is no longer usable.',
    'auth.password_too_short': 'The password is too short.',
    'auth.password_too_long': 'The password is too long.',
    'auth.invalid_password': 'The password is not correct.',
    'auth.invalid_code': 'The code is not correct.',
    'auth.invalid_two_factor_cookie':
      'The verification could not be continued. Sign in again.',
    'auth.totp_not_enabled':
      'Two-factor authentication is not enabled for this account.',
    'auth.totp_not_configured':
      'Two-factor authentication is not available on this site.',
    'auth.account_temporarily_locked':
      'Too many incorrect attempts. Try again later.',
    'auth.password_length':
      'Use a password with at least {minimum} and at most {maximum} characters.',
    'auth.passwords_do_not_match': 'The new passwords do not match.',
    'auth.password_change_failed':
      'The password could not be changed. Try again.',
    'auth.database_not_configured': 'The database is not configured.',
    'auth.account_no_longer_exists': 'The signed-in account no longer exists.',
    'auth.credential_needs_repair':
      'This account must be repaired by an administrator before its password can be changed.',
    'auth.setup_already_completed':
      'This password setup has already been completed.',
    'auth.session_expired':
      'Your sign-in session has expired. Sign in again with the temporary password.',
    'auth.password_same_as_temporary':
      'Choose a password different from the temporary password.',
    'auth.credential_changed':
      'The password changed elsewhere. Sign in again and retry.',
    'auth.setup_changed':
      'This password setup changed elsewhere. Sign in again and retry.'
  },
  pl: {
    'auth.invalid_email_or_password':
      'Adres e-mail lub hasło są nieprawidłowe.',
    'auth.invalid_email': 'Adres e-mail jest nieprawidłowy.',
    'auth.email_not_verified':
      'Zweryfikuj adres e-mail przed zalogowaniem się.',
    'auth.failed_to_create_session':
      'Nie można ukończyć logowania. Spróbuj ponownie za chwilę.',
    'auth.email_password_disabled':
      'Logowanie e-mailem jest niedostępne w tej witrynie.',
    'auth.reset_password_disabled':
      'Resetowanie hasła jest niedostępne w tej witrynie.',
    'auth.invalid_token':
      'Ten link do resetowania hasła jest nieprawidłowy lub nie można go już użyć.',
    'auth.password_too_short': 'Hasło jest zbyt krótkie.',
    'auth.password_too_long': 'Hasło jest zbyt długie.',
    'auth.invalid_password': 'Hasło jest nieprawidłowe.',
    'auth.invalid_code': 'Kod jest nieprawidłowy.',
    'auth.invalid_two_factor_cookie':
      'Nie można kontynuować weryfikacji. Zaloguj się ponownie.',
    'auth.totp_not_enabled':
      'Uwierzytelnianie dwuskładnikowe nie jest włączone dla tego konta.',
    'auth.totp_not_configured':
      'Uwierzytelnianie dwuskładnikowe jest niedostępne w tej witrynie.',
    'auth.account_temporarily_locked':
      'Zbyt wiele nieprawidłowych prób. Spróbuj ponownie później.',
    'auth.password_length':
      'Użyj hasła o długości od {minimum} do {maximum} znaków.',
    'auth.passwords_do_not_match': 'Nowe hasła nie są zgodne.',
    'auth.password_change_failed': 'Nie można zmienić hasła. Spróbuj ponownie.',
    'auth.database_not_configured': 'Baza danych nie jest skonfigurowana.',
    'auth.account_no_longer_exists': 'Zalogowane konto już nie istnieje.',
    'auth.credential_needs_repair':
      'To konto musi naprawić administrator, zanim będzie można zmienić jego hasło.',
    'auth.setup_already_completed':
      'Ta konfiguracja hasła została już ukończona.',
    'auth.session_expired':
      'Sesja logowania wygasła. Zaloguj się ponownie hasłem tymczasowym.',
    'auth.password_same_as_temporary':
      'Wybierz hasło inne niż hasło tymczasowe.',
    'auth.credential_changed':
      'Hasło zmieniono w innym miejscu. Zaloguj się ponownie i spróbuj jeszcze raz.',
    'auth.setup_changed':
      'Tę konfigurację hasła zmieniono w innym miejscu. Zaloguj się ponownie i spróbuj jeszcze raz.'
  },
  de: {
    'auth.invalid_email_or_password':
      'Die E-Mail-Adresse oder das Passwort ist falsch.',
    'auth.invalid_email': 'Die E-Mail-Adresse ist ungültig.',
    'auth.email_not_verified':
      'Bestätigen Sie Ihre E-Mail-Adresse, bevor Sie sich anmelden.',
    'auth.failed_to_create_session':
      'Die Anmeldung konnte nicht abgeschlossen werden. Versuchen Sie es gleich noch einmal.',
    'auth.email_password_disabled':
      'Die Anmeldung mit E-Mail ist auf dieser Website nicht verfügbar.',
    'auth.reset_password_disabled':
      'Das Zurücksetzen des Passworts ist auf dieser Website nicht verfügbar.',
    'auth.invalid_token':
      'Dieser Link zum Zurücksetzen des Passworts ist ungültig oder nicht mehr verwendbar.',
    'auth.password_too_short': 'Das Passwort ist zu kurz.',
    'auth.password_too_long': 'Das Passwort ist zu lang.',
    'auth.invalid_password': 'Das Passwort ist falsch.',
    'auth.invalid_code': 'Der Code ist falsch.',
    'auth.invalid_two_factor_cookie':
      'Die Überprüfung kann nicht fortgesetzt werden. Melden Sie sich erneut an.',
    'auth.totp_not_enabled':
      'Die Zwei-Faktor-Authentifizierung ist für dieses Konto nicht aktiviert.',
    'auth.totp_not_configured':
      'Die Zwei-Faktor-Authentifizierung ist auf dieser Website nicht verfügbar.',
    'auth.account_temporarily_locked':
      'Zu viele falsche Versuche. Versuchen Sie es später erneut.',
    'auth.password_length':
      'Verwenden Sie ein Passwort mit mindestens {minimum} und höchstens {maximum} Zeichen.',
    'auth.passwords_do_not_match':
      'Die neuen Passwörter stimmen nicht überein.',
    'auth.password_change_failed':
      'Das Passwort konnte nicht geändert werden. Versuchen Sie es erneut.',
    'auth.database_not_configured': 'Die Datenbank ist nicht konfiguriert.',
    'auth.account_no_longer_exists':
      'Das angemeldete Konto existiert nicht mehr.',
    'auth.credential_needs_repair':
      'Dieses Konto muss von einem Administrator repariert werden, bevor sein Passwort geändert werden kann.',
    'auth.setup_already_completed':
      'Diese Passworteinrichtung wurde bereits abgeschlossen.',
    'auth.session_expired':
      'Ihre Anmeldesitzung ist abgelaufen. Melden Sie sich erneut mit dem vorübergehenden Passwort an.',
    'auth.password_same_as_temporary':
      'Wählen Sie ein Passwort, das sich vom vorübergehenden Passwort unterscheidet.',
    'auth.credential_changed':
      'Das Passwort wurde an anderer Stelle geändert. Melden Sie sich erneut an und versuchen Sie es noch einmal.',
    'auth.setup_changed':
      'Diese Passworteinrichtung wurde an anderer Stelle geändert. Melden Sie sich erneut an und versuchen Sie es noch einmal.'
  }
});
