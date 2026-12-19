---
'@carlinacms/sveltekit': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-calendar': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-payments': patch
---

The engine exports shared helpers that modules previously carried as copies:

- `someDatabaseErrorLayer` (`@carlinacms/sveltekit/server/db/errors`) tests
  one predicate along the bounded `.cause` chain Drizzle builds, and
  `isDuplicateKeyError` now uses it;
- `retryTransaction` (`@carlinacms/sveltekit/server/db/transaction-retry`)
  repeats one whole transaction under the caller's transient classifier, an
  optional own-guard condition and attempt count;
- `selectDatabaseUtcNow` and `parseDatabaseUtcTimestamp`
  (`@carlinacms/sveltekit/server/db/database-time`) read
  `SELECT UTC_TIMESTAMP(6)` and parse its DATETIME(6) value as UTC;
- `adminOperationActor`
  (`@carlinacms/sveltekit/server/operations/admin-actor`) resolves the
  administrator facts that module operation adapters audit.

Booking, Payments, CRM, Consent and Calendar call these helpers and keep their
own transient classifiers, duplicate predicates, error strings, attempt
counts, actor records and strict or lenient clock parsing. Persisted data,
statuses, messages and retry behaviour are unchanged, so an installation needs
no source, configuration or schema change.

Migration: None.
