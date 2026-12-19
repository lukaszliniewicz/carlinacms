---
'@carlinacms/agent': patch
'@carlinacms/sveltekit': patch
'@carlinacms/module-booking': patch
'@carlinacms/module-payments': patch
'@carlinacms/module-crm': patch
'@carlinacms/module-consent': patch
'@carlinacms/module-calendar': patch
'@carlinacms/integration-stripe-checkout': patch
---

Module plumbing has moved into shared engine helpers, with no behaviour change for an installation:

- `@carlinacms/sveltekit/server/lease-heartbeat` exports `withLeaseHeartbeat`, which keeps a claimed durable-work job fenced while a slow effect runs; a caller with a trusted clock passes it as `now`.
- `@carlinacms/sveltekit/server/configuration` exports `createConfigurationReader`, which gives a module its own error prefix plus the shared `required`, `decodeKey` and `isPlainObject` readers.
- `@carlinacms/sveltekit/server/admin/module-runtime` exports `adminNavigationRuntime`, which builds a module runtime that contributes private administration navigation.
- `@carlinacms/agent/mcp/module-registration` exports `createModuleMcpRegistrar` and `ModuleMcpOptions`, which register a module's MCP tools from its fixed registration and the installation's optional guard.
- `@carlinacms/agent/mcp/schemas` exports the shared zod primitives `opaqueString`, `containsControlCharacters`, `uuidV4`, `uuidV4CaseInsensitive`, `tokenPattern` and `utcTimestampPattern`.

The Booking, Payments, CRM, Consent, Calendar and Stripe Checkout packages now call these helpers. Each module keeps its own labels, messages, regex flags, key bounds, parse strictness and MCP options, so the tools and configuration errors an installation sees are unchanged. Booking's internal `server/repository-internals/durable-effect-heartbeat` entry (`withBookingDurableEffectHeartbeat`) is removed; code that imported it calls `withLeaseHeartbeat` instead. No migration.
