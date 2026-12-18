# @carlinacms/module-payments

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Minor Changes

- [#25](https://github.com/lukaszliniewicz/carlinacms/pull/25) [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Booking's four operator-attested commands (requesting a cancellation,
  publishing a reservation policy, check-in and completion) now need a scope of
  their own, `booking:attest`, instead of `booking:write`. It is
  administrator-only, in no preset, labelled on the OAuth consent screen, and
  its access tokens last 15 minutes. A credential holding `booking:write` keeps
  every other Booking command but no longer sees those four tools.

  Module tools now reach a generated site. A contribution can declare its MCP
  tools through a new `mcpOperations` hook, and `SiteComposition` gains
  `registerMcpOperations`, which registers every contribution's tools. CRM,
  Consent, Booking, Payments and Calendar declare theirs, and the starter's MCP
  application calls it in the `domain` phase, so every action on those modules'
  admin screens is available to an administrator credential holding the
  module's scopes. Each of those contributions takes an `mcp` option, its
  module's MCP options, so an installation's `beforeInvoke` constraint applies
  to the tools the composition registers. No credential gains a scope, but an
  existing administrator credential that already holds module scopes reaches
  the module's tools once its site mounts them, so review those credentials
  first.

  `boundedArray(element, max, { min })` from
  `@carlinacms/sveltekit/server/api/bounded-array` refuses an over-long array
  with one issue before it parses any element, where zod's own `max` reports one
  issue per invalid element first. Its JSON Schema is the plain array's,
  `maxItems` and a required key included. Every limited array in the MCP input
  schemas now uses it.

  The CRM admin screen passes its `limit` and `interactionLimit` page sizes as
  numbers, so choosing 50 per page no longer fails with "Choose a supported page
  size".

  Site work: a credential that runs the four attested Booking commands needs
  `booking:attest` added. A site created from an earlier starter mounts module
  tools by adding a `registerModuleOperations` hook to
  `src/lib/site/server/mcp.ts` that calls
  `siteComposition.registerMcpOperations(server, credential, definition, registry)`
  when `phase === 'domain'`; a site that already calls a module's
  `register…McpOperations` by hand removes that call when it adds the hook, since
  the two would register each tool twice, and moves any `beforeInvoke` it passed
  there to the contribution's `mcp` option.

  Migration: None.

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Audit records written by CRM, Payments, Consent and Calendar now carry the
  provenance of the call that caused them. An MCP administrator call records
  the `mcp` surface, the API credential id that acted and, when the call passed
  the operator attestation check, that attestation, so an audit reader can
  tell an agent action from a human administrator action. CRM and Consent
  record this in the core audit event payload, which already named the
  surface. Payments and Calendar transition audits have no payload column and
  their actor kind column only allows `admin` or `system`, so their transition
  audit rows are unchanged and an MCP call additionally writes a core audit
  event in the same transaction, carrying the same provenance in its payload
  together with the transition audit row id. Admin and system calls write no
  extra audit row.

  Administrator audit records are unchanged: they record the admin surface
  and carry no credential id or attestation.

  Migration: None.

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Every Payments operation is now reachable through MCP, following the operator
  attestation rule for high-impact commands. The six operations gained staff and
  API audiences, administrator scopes (`payments:read` for the obligation read,
  `payments:write` for creating and cancelling obligations, beginning collection
  attempts and recording disputes, and `payments:refund` for refund requests),
  MCP adapters, and a statement that the module contributes no REST routes.
  `payments.refund.request` is human-confirmed with an operator attestation: its
  tool requires `operatorAttested: true` and the `payments:refund` scope. It
  records a refund request only and does not move money; the installation refund
  dispatcher executes it with the provider afterwards. Beginning a collection
  attempt likewise calls no provider.

  The new `@carlinacms/module-payments/server/mcp` entry point exports
  `registerPaymentsMcpOperations(server, credential, siteDefinition, registry, options?)`,
  built on `registerModuleMcpOperations` with strict input schemas derived from
  the service contracts. Handlers now also accept an administrator API principal
  on the MCP surface and record that surface on the service actor. Site work: an
  installation that wants the tools calls the registration function from its MCP
  application's `registerModuleOperations` hook and grants agent credentials the
  payments scopes deliberately; the scopes are administrator-only and in no
  preset. The obligation read now returns the same result envelope as the other
  Payments commands. Timestamps must name a date that exists: 31 February is
  refused rather than rolled over to 3 March.

  From this release a site mounts every composed module's tools with
  `siteComposition.registerMcpOperations` in the `domain` phase instead (see
  "Module tools now reach a generated site"); a direct call also belongs in
  the `domain` phase only, since registering a tool in a second phase fails.

  Migration: None.

### Patch Changes

- [#24](https://github.com/lukaszliniewicz/carlinacms/pull/24) [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The packages now depend on drizzle-orm 0.45.4 (from 0.45.2), and
  `@carlinacms/sveltekit` on better-auth and `@better-auth/oauth-provider`
  1.6.35 (from 1.6.25). `@carlinacms/module-crm` moves libphonenumber-js to
  1.13.18 (from 1.13.7). The better-auth update keeps the 1.6 database schema;
  the OAuth provider tables that 1.7 adds are not part of this release.

  Site work: these are exact dependencies, so a site that pins its own
  drizzle-orm, better-auth or `@better-auth/oauth-provider` should move those
  pins to the same versions. Otherwise the site resolves two copies of each,
  and Drizzle table and column types from the packages no longer match the
  site's own. The packages were tested with svelte 5.60.2, but their svelte
  peer range (`^5.56.5`) is unchanged.

  Migration: None.

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0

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
