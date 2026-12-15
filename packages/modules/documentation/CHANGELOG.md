# @carlinacms/module-documentation

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- The modules' editor screens and frontend editing controls follow the
  interface language (English, Polish or German): reservations, calendar
  channels, consent documents, contact settings, the CRM, news, documentation
  and people. Their navigation entries are translated too. Public pages and the
  messages visitors see are unchanged and keep the site's content languages.

  Internal values are no longer shown to editors: lock and version counters in
  consent and the CRM, raw configuration words in CRM recovery messages, and
  "normalized" calendar events.

  Removed public API, with no known consumer outside the modules themselves:

  - Booking: the page that `./server/admin-reservations` loads,
    `BookingAdminReservationPage`, no longer has `locale` and `messages`.
  - Calendar: the `calendar.ui` message namespace and its exports
    (`calendarLocaleMessageKeys`, `CalendarLocaleMessageKey`,
    `CalendarLocaleMessages`, `defaultCalendarLocaleMessages`);
    `loadAdminCalendar` no longer takes `locale` or `messages`.
  - Payments: `paymentsMessages`.

  Contact's `editorNotice` gains `code: 'contact.settingsNotice'`
  (`contactEditorNoticeCode`), which the editor translates. The English fields
  stay for existing readers.

  The News and Documentation loaders accept `interfaceLanguage`. Pass
  `locals.interfaceLanguage` for a signed-in editor so that the editing links on
  public pages match the editor's language. Without it they stay English.

  Environment: None.

  Migration: None.

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
  - @carlinacms/agent@0.8.2
