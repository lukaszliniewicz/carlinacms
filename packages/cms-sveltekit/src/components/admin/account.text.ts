import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for signing in, password reset and change, two-factor setup, account security and agent consent. */
export const accountText = defineInterfaceText({
  en: {
    editorName: '{site} editor',
    loginTitle: 'Editor sign in | {site}',
    signIn: 'Sign in',
    loginDescription:
      'Public registration is disabled. Administrators create editor accounts.',
    email: 'Email',
    password: 'Password',
    signingIn: 'Signing in…',
    forgotPassword: 'Forgot password?',
    signInFailed: 'Sign-in failed.',
    sessionNotStarted:
      'Your password was accepted, but the editor session could not be started. Please try again shortly.',
    signInUnreachable:
      'The editor could not complete sign-in. Please check your connection and try again.',
    resetPasswordTitle: 'Reset password | {site}',
    resetPassword: 'Reset password',
    resetPasswordDescription: 'Enter your editor email address.',
    sending: 'Sending…',
    sendResetLink: 'Send reset link',
    resetLinkSent:
      'If an account exists for that address, a reset link has been sent.',
    resetRequestFailed:
      'The request could not be sent. Please check your connection and try again.',
    returnToSignIn: 'Return to sign in',
    choosePasswordTitle: 'Choose a password | {site}',
    choosePassword: 'Choose a password',
    passwordGuidance: 'Use at least 12 characters and a password manager.',
    newPassword: 'New password',
    setPassword: 'Set password',
    passwordCouldNotBeSet: 'The password could not be set.',
    passwordSet: 'Password set. You can now sign in.',
    resetPasswordUnreachable:
      'The password could not be set. Please check your connection and try again.',
    resetLinkIncomplete: 'This reset link is incomplete.',
    setYourPasswordTitle: 'Set your password | {editorName}',
    setYourPassword: 'Set your password',
    temporaryPasswordAccepted:
      'Your temporary password was accepted. Choose the password you’ll use from now on.',
    confirmNewPassword: 'Confirm new password',
    savePasswordAndContinue: 'Save password and continue',
    twoFactorTitle: 'Two-factor verification | {site}',
    verifySignIn: 'Verify sign-in',
    twoFactorDescription: 'Enter the six-digit code from your authenticator.',
    authenticationCode: 'Authentication code',
    verifying: 'Verifying…',
    verify: 'Verify',
    codeNotAccepted: 'The code was not accepted.',
    codeNotAcceptedShort: 'Code not accepted.',
    codeCheckFailed:
      'The code could not be checked. Please check your connection and try again.',
    securityTitle: 'Account security | {site} editor',
    security: 'Security',
    securityIntroduction:
      'Two-factor authentication is optional and recommended for additional account security.',
    authenticatorSetup: 'Authenticator setup',
    twoFactorEnabled: 'Two-factor authentication is enabled for this account.',
    confirmYourPassword: 'Confirm your password',
    startSetup: 'Start setup',
    couldNotStartSetup: 'Could not start setup.',
    addAccountToAuthenticator:
      'Add the account to your authenticator, then verify a code.',
    authenticatorUri: 'Setup address',
    backupCodesInstruction: 'Keep the backup codes in a safe place:',
    sixDigitCode: 'Six-digit code',
    verifyAndEnable: 'Verify and enable',
    twoFactorNowEnabled: 'Two-factor authentication is enabled.',
    authorizeClient: 'Authorize: {client}',
    authorizeClientTitle: 'Authorize: {client} | {site}',
    consentIntroduction:
      'Choose exactly what this client may do on your behalf. Permissions beyond everyday content work start unticked; tick one only if this client needs it.',
    requestedPermissions: 'Permissions',
    scopeAskedFor: 'Asked for by this app',
    privilegedWithheld:
      'Permissions that need an administrator account are not listed, because this account cannot grant them.',
    consentNote:
      'Access is limited to the selected permissions. Administrators can change or revoke them under Agent access.',
    deny: 'Deny',
    authorizing: 'Authorizing…',
    authorizeSelectedPermissions: 'Authorize selected permissions',
    authorizationCouldNotBeCompleted: 'Authorization could not be completed.',
    scopeSchemaRead: 'Read the content model, languages, and agent guidance.',
    scopeContentRead: 'Read pages, drafts, history, and translation status.',
    scopeContentWrite: 'Create and update page drafts.',
    scopeTranslationsWrite: 'Create and update linked translation drafts.',
    scopeContentPublish: 'Publish validated drafts to the public website.',
    scopeContentDelete:
      'Permanently delete page drafts and team records. Administrator only.',
    scopeMediaRead: 'Read media metadata and available variants.',
    scopeMediaWrite: 'Upload media and update metadata.',
    scopeSiteRead:
      'Read site configuration, presentation, menus, and redirects.',
    scopeSiteWrite:
      'Update site configuration, presentation, menus, and redirects.',
    scopeUsersRead: 'Read managed users and account state. Administrator only.',
    scopeUsersWrite:
      'Create users and change roles or suspension state. Administrator only.',
    scopeCrmRead:
      'Read private CRM contacts and relationship summaries. Administrator only.',
    scopeCrmWrite: 'Create and update private CRM records. Administrator only.',
    scopeCrmPrivacy:
      'Merge CRM records, and export, restrict, rectify, or anonymize private CRM data. Administrator only.',
    scopeBookingRead:
      'Read private booking resources, policies and reservations. Administrator only.',
    scopeBookingWrite:
      'Manage booking inventory, policies, reservations and reviewed financial workflows. Administrator only.',
    scopeBookingAttest:
      'Request booking cancellations, publish reservation policies, and record arrivals and departures, each with an operator attestation. Administrator only.',
    scopePaymentsRead:
      'Read payment obligations, collection attempts, refunds and disputes. Administrator only.',
    scopePaymentsWrite:
      'Create and cancel payment obligations and record disputes. Administrator only.',
    scopePaymentsRefund:
      'Request refunds of settled payments. Administrator only.',
    scopeConsentRead:
      'Read consent documents, drafts included. Administrator only.',
    scopeConsentWrite:
      'Create and edit consent documents and their translations. Administrator only.',
    scopeConsentPublish:
      'Publish or retire consent documents on the live website. Administrator only.',
    scopeCalendarRead:
      'Read calendar connections, events and availability. Administrator only.',
    scopeCalendarWrite:
      'Connect, update, refresh and revoke calendars. Administrator only.',
    scopeCredentialsManage:
      'List, create and revoke agent credentials. Administrator only.',
    scopeOfflineAccess: 'Refresh short-lived access without another sign-in.'
  },
  pl: {
    editorName: 'Edytor witryny {site}',
    loginTitle: 'Logowanie do edytora | {site}',
    signIn: 'Zaloguj się',
    loginDescription:
      'Rejestracja publiczna jest wyłączona. Administratorzy tworzą konta edytorów.',
    email: 'Adres e-mail',
    password: 'Hasło',
    signingIn: 'Logowanie…',
    forgotPassword: 'Nie pamiętasz hasła?',
    signInFailed: 'Logowanie nie powiodło się.',
    sessionNotStarted:
      'Hasło zostało zaakceptowane, ale nie można uruchomić sesji edytora. Spróbuj ponownie za chwilę.',
    signInUnreachable:
      'Nie można ukończyć logowania w edytorze. Sprawdź połączenie i spróbuj ponownie.',
    resetPasswordTitle: 'Resetowanie hasła | {site}',
    resetPassword: 'Resetowanie hasła',
    resetPasswordDescription: 'Podaj adres e-mail używany w edytorze.',
    sending: 'Wysyłanie…',
    sendResetLink: 'Wyślij link do resetowania hasła',
    resetLinkSent:
      'Jeśli dla tego adresu istnieje konto, wysłano link do resetowania hasła.',
    resetRequestFailed:
      'Nie można wysłać żądania. Sprawdź połączenie i spróbuj ponownie.',
    returnToSignIn: 'Wróć do logowania',
    choosePasswordTitle: 'Wybierz hasło | {site}',
    choosePassword: 'Wybierz hasło',
    passwordGuidance: 'Użyj co najmniej 12 znaków i menedżera haseł.',
    newPassword: 'Nowe hasło',
    setPassword: 'Ustaw hasło',
    passwordCouldNotBeSet: 'Nie można ustawić hasła.',
    passwordSet: 'Hasło zostało ustawione. Możesz się teraz zalogować.',
    resetPasswordUnreachable:
      'Nie można ustawić hasła. Sprawdź połączenie i spróbuj ponownie.',
    resetLinkIncomplete: 'Ten link do resetowania hasła jest niekompletny.',
    setYourPasswordTitle: 'Ustaw swoje hasło | {editorName}',
    setYourPassword: 'Ustaw swoje hasło',
    temporaryPasswordAccepted:
      'Hasło tymczasowe zostało zaakceptowane. Wybierz hasło, którego będziesz używać od teraz.',
    confirmNewPassword: 'Potwierdź nowe hasło',
    savePasswordAndContinue: 'Zapisz hasło i kontynuuj',
    twoFactorTitle: 'Weryfikacja dwuskładnikowa | {site}',
    verifySignIn: 'Potwierdź logowanie',
    twoFactorDescription:
      'Wpisz sześciocyfrowy kod z aplikacji uwierzytelniającej.',
    authenticationCode: 'Kod uwierzytelniania',
    verifying: 'Weryfikowanie…',
    verify: 'Zweryfikuj',
    codeNotAccepted: 'Kod nie został zaakceptowany.',
    codeNotAcceptedShort: 'Kod nie został zaakceptowany.',
    codeCheckFailed:
      'Nie można sprawdzić kodu. Sprawdź połączenie i spróbuj ponownie.',
    securityTitle: 'Bezpieczeństwo konta | Edytor witryny {site}',
    security: 'Bezpieczeństwo',
    securityIntroduction:
      'Uwierzytelnianie dwuskładnikowe jest opcjonalne i zalecane dla dodatkowego bezpieczeństwa konta.',
    authenticatorSetup: 'Konfiguracja aplikacji uwierzytelniającej',
    twoFactorEnabled:
      'Uwierzytelnianie dwuskładnikowe jest włączone dla tego konta.',
    confirmYourPassword: 'Potwierdź swoje hasło',
    startSetup: 'Rozpocznij konfigurację',
    couldNotStartSetup: 'Nie można rozpocząć konfiguracji.',
    addAccountToAuthenticator:
      'Dodaj konto do aplikacji uwierzytelniającej, a następnie zweryfikuj kod.',
    authenticatorUri: 'Adres konfiguracji',
    backupCodesInstruction: 'Przechowuj kody zapasowe w bezpiecznym miejscu:',
    sixDigitCode: 'Kod sześciocyfrowy',
    verifyAndEnable: 'Zweryfikuj i włącz',
    twoFactorNowEnabled: 'Uwierzytelnianie dwuskładnikowe zostało włączone.',
    authorizeClient: 'Autoryzuj: {client}',
    authorizeClientTitle: 'Autoryzuj: {client} | {site}',
    consentIntroduction:
      'Wybierz dokładnie, co ten klient może robić w Twoim imieniu. Uprawnienia wykraczające poza zwykłą pracę z treścią są początkowo niezaznaczone; zaznacz je tylko wtedy, gdy ten klient ich potrzebuje.',
    requestedPermissions: 'Uprawnienia',
    scopeAskedFor: 'Prosi o to ta aplikacja',
    privilegedWithheld:
      'Uprawnienia wymagające konta administratora nie są wymienione, ponieważ to konto nie może ich przyznać.',
    consentNote:
      'Dostęp jest ograniczony do wybranych uprawnień. Administratorzy mogą je zmienić lub wycofać w sekcji Dostęp dla agentów.',
    deny: 'Odmów',
    authorizing: 'Autoryzowanie…',
    authorizeSelectedPermissions: 'Autoryzuj wybrane uprawnienia',
    authorizationCouldNotBeCompleted: 'Nie można ukończyć autoryzacji.',
    scopeSchemaRead: 'Odczyt modelu treści, języków i wskazówek dla agentów.',
    scopeContentRead:
      'Odczyt stron, wersji roboczych, historii i stanu tłumaczeń.',
    scopeContentWrite: 'Tworzenie i aktualizowanie wersji roboczych stron.',
    scopeTranslationsWrite:
      'Tworzenie i aktualizowanie powiązanych wersji roboczych tłumaczeń.',
    scopeContentPublish:
      'Publikowanie sprawdzonych wersji roboczych w publicznej witrynie.',
    scopeContentDelete:
      'Trwałe usuwanie wersji roboczych stron i rekordów zespołu. Tylko dla administratorów.',
    scopeMediaRead: 'Odczyt metadanych mediów i dostępnych wariantów.',
    scopeMediaWrite: 'Przesyłanie mediów i aktualizowanie metadanych.',
    scopeSiteRead:
      'Odczyt konfiguracji witryny, prezentacji, menu i przekierowań.',
    scopeSiteWrite:
      'Aktualizowanie konfiguracji witryny, prezentacji, menu i przekierowań.',
    scopeUsersRead:
      'Odczyt zarządzanych użytkowników i stanu kont. Tylko dla administratorów.',
    scopeUsersWrite:
      'Tworzenie użytkowników i zmienianie ich ról lub stanu zawieszenia. Tylko dla administratorów.',
    scopeCrmRead:
      'Odczyt prywatnych podmiotów CRM i podsumowań relacji. Tylko dla administratorów.',
    scopeCrmWrite:
      'Tworzenie i aktualizowanie prywatnych rekordów CRM. Tylko dla administratorów.',
    scopeCrmPrivacy:
      'Scalanie rekordów CRM oraz eksportowanie, ograniczanie, prostowanie lub anonimizowanie prywatnych danych CRM. Tylko dla administratorów.',
    scopeBookingRead:
      'Odczyt prywatnych zasobów, zasad i rezerwacji. Tylko dla administratorów.',
    scopeBookingWrite:
      'Zarządzanie zasobami, zasadami, rezerwacjami i sprawdzonymi operacjami finansowymi rezerwacji. Tylko dla administratorów.',
    scopeBookingAttest:
      'Zgłaszanie anulowania rezerwacji, publikowanie zasad rezerwacji oraz odnotowywanie przyjazdów i wyjazdów, każdorazowo z potwierdzeniem operatora. Tylko dla administratorów.',
    scopePaymentsRead:
      'Odczyt zobowiązań płatniczych, prób pobrania, zwrotów i sporów. Tylko dla administratorów.',
    scopePaymentsWrite:
      'Tworzenie i anulowanie zobowiązań płatniczych oraz rejestrowanie sporów. Tylko dla administratorów.',
    scopePaymentsRefund:
      'Zlecanie zwrotów rozliczonych płatności. Tylko dla administratorów.',
    scopeConsentRead:
      'Odczyt dokumentów zgód, także wersji roboczych. Tylko dla administratorów.',
    scopeConsentWrite:
      'Tworzenie i edytowanie dokumentów zgód oraz ich tłumaczeń. Tylko dla administratorów.',
    scopeConsentPublish:
      'Publikowanie i wycofywanie dokumentów zgód na stronie. Tylko dla administratorów.',
    scopeCalendarRead:
      'Odczyt połączeń kalendarzy, wydarzeń i dostępności. Tylko dla administratorów.',
    scopeCalendarWrite:
      'Łączenie, aktualizowanie, odświeżanie i odwoływanie kalendarzy. Tylko dla administratorów.',
    scopeCredentialsManage:
      'Wyświetlanie, tworzenie i unieważnianie poświadczeń agentów. Tylko dla administratorów.',
    scopeOfflineAccess:
      'Odświeżanie krótkotrwałego dostępu bez ponownego logowania.'
  },
  de: {
    editorName: 'Editor für {site}',
    loginTitle: 'Anmeldung im Editor | {site}',
    signIn: 'Anmelden',
    loginDescription:
      'Die öffentliche Registrierung ist deaktiviert. Administratoren richten Editor-Konten ein.',
    email: 'E-Mail-Adresse',
    password: 'Passwort',
    signingIn: 'Anmeldung läuft …',
    forgotPassword: 'Passwort vergessen?',
    signInFailed: 'Die Anmeldung ist fehlgeschlagen.',
    sessionNotStarted:
      'Ihr Passwort wurde akzeptiert, aber die Editor-Sitzung konnte nicht gestartet werden. Versuchen Sie es gleich noch einmal.',
    signInUnreachable:
      'Der Editor konnte die Anmeldung nicht abschließen. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    resetPasswordTitle: 'Passwort zurücksetzen | {site}',
    resetPassword: 'Passwort zurücksetzen',
    resetPasswordDescription:
      'Geben Sie Ihre E-Mail-Adresse für den Editor ein.',
    sending: 'Wird gesendet …',
    sendResetLink: 'Link zum Zurücksetzen des Passworts senden',
    resetLinkSent:
      'Falls ein Konto für diese Adresse existiert, wurde ein Link zum Zurücksetzen des Passworts gesendet.',
    resetRequestFailed:
      'Die Anfrage konnte nicht gesendet werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    returnToSignIn: 'Zurück zur Anmeldung',
    choosePasswordTitle: 'Passwort auswählen | {site}',
    choosePassword: 'Passwort auswählen',
    passwordGuidance:
      'Verwenden Sie mindestens 12 Zeichen und einen Passwort-Manager.',
    newPassword: 'Neues Passwort',
    setPassword: 'Passwort festlegen',
    passwordCouldNotBeSet: 'Das Passwort konnte nicht festgelegt werden.',
    passwordSet:
      'Das Passwort wurde festgelegt. Sie können sich jetzt anmelden.',
    resetPasswordUnreachable:
      'Das Passwort konnte nicht festgelegt werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    resetLinkIncomplete:
      'Dieser Link zum Zurücksetzen des Passworts ist unvollständig.',
    setYourPasswordTitle: 'Ihr Passwort festlegen | {editorName}',
    setYourPassword: 'Ihr Passwort festlegen',
    temporaryPasswordAccepted:
      'Ihr temporäres Passwort wurde akzeptiert. Wählen Sie das Passwort, das Sie ab jetzt verwenden.',
    confirmNewPassword: 'Neues Passwort bestätigen',
    savePasswordAndContinue: 'Passwort speichern und fortfahren',
    twoFactorTitle: 'Zwei-Faktor-Verifizierung | {site}',
    verifySignIn: 'Anmeldung bestätigen',
    twoFactorDescription:
      'Geben Sie den sechsstelligen Code aus Ihrer Authentifizierungs-App ein.',
    authenticationCode: 'Authentifizierungscode',
    verifying: 'Wird überprüft …',
    verify: 'Überprüfen',
    codeNotAccepted: 'Der Code wurde nicht akzeptiert.',
    codeNotAcceptedShort: 'Der Code wurde nicht akzeptiert.',
    codeCheckFailed:
      'Der Code konnte nicht überprüft werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    securityTitle: 'Kontosicherheit | Editor für {site}',
    security: 'Sicherheit',
    securityIntroduction:
      'Die Zwei-Faktor-Authentifizierung ist optional und wird für zusätzliche Kontosicherheit empfohlen.',
    authenticatorSetup: 'Authentifizierungs-App einrichten',
    twoFactorEnabled:
      'Die Zwei-Faktor-Authentifizierung ist für dieses Konto aktiviert.',
    confirmYourPassword: 'Ihr Passwort bestätigen',
    startSetup: 'Einrichtung starten',
    couldNotStartSetup: 'Die Einrichtung konnte nicht gestartet werden.',
    addAccountToAuthenticator:
      'Fügen Sie das Konto zu Ihrer Authentifizierungs-App hinzu und überprüfen Sie dann einen Code.',
    authenticatorUri: 'Einrichtungsadresse',
    backupCodesInstruction:
      'Bewahren Sie die Ersatzcodes an einem sicheren Ort auf:',
    sixDigitCode: 'Sechsstelliger Code',
    verifyAndEnable: 'Überprüfen und aktivieren',
    twoFactorNowEnabled: 'Die Zwei-Faktor-Authentifizierung wurde aktiviert.',
    authorizeClient: 'Autorisieren: {client}',
    authorizeClientTitle: 'Autorisieren: {client} | {site}',
    consentIntroduction:
      'Wählen Sie genau aus, was dieser Client in Ihrem Namen tun darf. Berechtigungen, die über die alltägliche Arbeit mit Inhalten hinausgehen, sind zunächst nicht ausgewählt; wählen Sie sie nur aus, wenn dieser Client sie braucht.',
    requestedPermissions: 'Berechtigungen',
    scopeAskedFor: 'Von dieser App angefragt',
    privilegedWithheld:
      'Berechtigungen, die ein Administratorkonto erfordern, sind nicht aufgeführt, weil dieses Konto sie nicht erteilen kann.',
    consentNote:
      'Der Zugriff ist auf die ausgewählten Berechtigungen beschränkt. Administratoren können sie unter Zugang für Agenten ändern oder widerrufen.',
    deny: 'Ablehnen',
    authorizing: 'Wird autorisiert …',
    authorizeSelectedPermissions: 'Ausgewählte Berechtigungen autorisieren',
    authorizationCouldNotBeCompleted:
      'Die Autorisierung konnte nicht abgeschlossen werden.',
    scopeSchemaRead:
      'Das Inhaltsmodell, die Sprachen und die Agenten-Anleitung lesen.',
    scopeContentRead:
      'Seiten, Entwürfe, Verlauf und den Übersetzungsstatus lesen.',
    scopeContentWrite: 'Seitenentwürfe erstellen und aktualisieren.',
    scopeTranslationsWrite:
      'Verknüpfte Übersetzungsentwürfe erstellen und aktualisieren.',
    scopeContentPublish:
      'Geprüfte Entwürfe auf der öffentlichen Website veröffentlichen.',
    scopeContentDelete:
      'Seitenentwürfe und Teameinträge endgültig löschen. Nur für Administratoren.',
    scopeMediaRead: 'Metadaten der Medien und verfügbare Varianten lesen.',
    scopeMediaWrite: 'Medien hochladen und Metadaten aktualisieren.',
    scopeSiteRead:
      'Website-Konfiguration, Darstellung, Menüs und Weiterleitungen lesen.',
    scopeSiteWrite:
      'Website-Konfiguration, Darstellung, Menüs und Weiterleitungen aktualisieren.',
    scopeUsersRead:
      'Verwaltete Benutzer und den Kontostatus lesen. Nur für Administratoren.',
    scopeUsersWrite:
      'Benutzer erstellen und Rollen oder Sperrstatus ändern. Nur für Administratoren.',
    scopeCrmRead:
      'Private CRM-Kontakte und Beziehungsübersichten lesen. Nur für Administratoren.',
    scopeCrmWrite:
      'Private CRM-Datensätze erstellen und aktualisieren. Nur für Administratoren.',
    scopeCrmPrivacy:
      'CRM-Datensätze zusammenführen sowie private CRM-Daten exportieren, einschränken, berichtigen oder anonymisieren. Nur für Administratoren.',
    scopeBookingRead:
      'Private Buchungsressourcen, Richtlinien und Reservierungen lesen. Nur für Administratoren.',
    scopeBookingWrite:
      'Buchungsressourcen, Richtlinien, Reservierungen und geprüfte Finanzabläufe verwalten. Nur für Administratoren.',
    scopeBookingAttest:
      'Buchungsstornierungen beantragen, Reservierungsrichtlinien veröffentlichen sowie An- und Abreisen erfassen, jeweils mit ausdrücklicher Bestätigung der handelnden Person. Nur für Administratoren.',
    scopePaymentsRead:
      'Zahlungsverpflichtungen, Einzugsversuche, Erstattungen und Streitfälle lesen. Nur für Administratoren.',
    scopePaymentsWrite:
      'Zahlungsverpflichtungen anlegen und stornieren und Streitfälle erfassen. Nur für Administratoren.',
    scopePaymentsRefund:
      'Erstattungen abgerechneter Zahlungen anfordern. Nur für Administratoren.',
    scopeConsentRead:
      'Einwilligungsdokumente lesen, Entwürfe eingeschlossen. Nur für Administratoren.',
    scopeConsentWrite:
      'Einwilligungsdokumente und ihre Übersetzungen anlegen und bearbeiten. Nur für Administratoren.',
    scopeConsentPublish:
      'Einwilligungsdokumente auf der Website veröffentlichen oder zurückziehen. Nur für Administratoren.',
    scopeCalendarRead:
      'Kalenderverbindungen, Termine und Verfügbarkeit lesen. Nur für Administratoren.',
    scopeCalendarWrite:
      'Kalender verbinden, aktualisieren, synchronisieren und widerrufen. Nur für Administratoren.',
    scopeCredentialsManage:
      'Zugangsdaten für Agenten anzeigen, anlegen und widerrufen. Nur für Administratoren.',
    scopeOfflineAccess:
      'Kurzlebigen Zugriff ohne erneute Anmeldung aktualisieren.'
  }
});
