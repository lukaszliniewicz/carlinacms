---
'@carlinacms/agent': minor
'@carlinacms/cli': minor
'@carlinacms/core': minor
'@carlinacms/domain-contracts': minor
'@carlinacms/media': minor
'@carlinacms/sveltekit': minor
'@carlinacms/integration-altcha': minor
'@carlinacms/integration-google-calendar': minor
'@carlinacms/integration-icalendar': minor
'@carlinacms/integration-stripe-checkout': minor
'@carlinacms/integration-turnstile': minor
'@carlinacms/module-booking': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-contact': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-documentation': minor
'@carlinacms/module-news': minor
'@carlinacms/module-payments': minor
'@carlinacms/module-people': minor
---

Raise `engines` to `^24.15.0 || >=26.0.0` in every published package and move
the runtime dependencies to their current minors: MCP SDK 2.6.0, nodemailer
10, devalue 6, jsdom 31, `@lucide/svelte` 1.94, ProseMirror, mysql2, sharp,
sanitize-html, altcha, google-auth-library and libphonenumber-js. nodemailer
10 ships its own types, so `@types/nodemailer` leaves the dependency tree.

The MCP SDK 2.x line is the stable release of the API the packages already
use, with no import changes. A call to an unknown tool now fails with a
JSON-RPC protocol error (Invalid params, -32602) instead of returning a tool
result with `isError`; a client that inspects `isError` for that case handles
the error instead.

Site work: run Node 24.15 or later, or Node 26 or later, and reinstall. Node 22
is no longer supported. Site tests move to Vitest 5 and jsdom 31 as the
test-stack note describes. Svelte stays on 5.60.2 for this release: Svelte
5.62 deprecates `use:` actions, `class:` directives and runes-mode `{@const}`,
which the package sources still use, so its move waits for that migration.

Migration: None.
