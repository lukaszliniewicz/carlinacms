# @carlinacms/agent

## 0.11.0

### Minor Changes

- [#50](https://github.com/lukaszliniewicz/carlinacms/pull/50) [`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The agent transport has left `@carlinacms/sveltekit`. The MCP server, the REST
  handlers and router, OpenAPI generation and the discovery responses now live in
  `@carlinacms/agent`, and the engine keeps no re-export of them. The operation
  registry, its context and policy, the API credentials and scopes, the OAuth
  provider and the shared contracts stay in the engine, since every module
  defines its operations through them. `@carlinacms/agent` stops forwarding
  engine code under its own paths (`/auth`, `/scopes`, `/contracts`,
  `/agent-operations`, `/api-operations`, `/operations/context`,
  `/operations/registry`, `/operations/page-operations`), its `/operations`
  entry point now holds only `authorizeRestOperation`, `operationApiScopes` and
  the OpenAPI functions, and the bare root keeps only the package's own
  transport helpers instead of re-exporting the engine's contracts, operations
  and MCP configuration. The engine and core no longer depend on
  `@modelcontextprotocol/server`, and a dependency rule and a boundary test keep
  protocol modules out of them. `ContributionMcpRegistrar` now takes its server as
  `never` in the engine: a module's registrar declares `McpServer` itself, and
  `SiteComposition.registerMcpOperations` accepts any server.

  Other moves in the same change: `idempotentJson` moved from
  `@carlinacms/sveltekit/server/api/auth` to `@carlinacms/agent/rest-handler`
  (its engine half, `runIdempotentOperation`, stays); `API_SCOPES` and `ApiScope`
  are no longer re-exported from `server/api/auth` (use `server/api/scopes`);
  `toolEnvelopeSchema`, `toolErrorSchema` and `ToolEnvelope` are no longer
  re-exported from `server/api/contracts` (use `@carlinacms/agent/mcp/tool-result`);
  `createCollectionApiRoutes` and `registerCollectionMcpOperations` are no longer
  exported from `server/collections` (use `@carlinacms/agent/collections/rest`
  and `/collections/mcp`); `protectedResourceDiscoveryResponse` and
  `openCodeDiscoveryResponse` moved from `server/discovery` to
  `@carlinacms/agent/discovery`; the engine's address and audience helpers moved to
  `server/oauth-resource-config` (`mcpValidAudiences` is now
  `agentResourceAudiences`, and `verifyMcpAccessToken` is now
  `verifyAgentAccessToken`). The Booking, Calendar, Consent, CRM, Payments and
  Media packages now depend on `@carlinacms/agent`.

  Site work, which `carlinacms upgrade` performs once the CLI of this release is
  installed (once the first `upgrade --to <version> --apply` has installed it, run `upgrade --to <version>` again to preview the rewrites, then again with `--apply`): every
  moved or dropped import is rewritten by name where its declaration can carry
  the change, including imports under a site's `src/routes/.well-known` and the
  engine names the bare `@carlinacms/agent` root used to forward; a declaration
  that mixes destinations is split, and a site that now imports
  `@carlinacms/agent` gets it as an exact dependency. A renamed helper keeps the
  site's local name, importing the new export under it when the two differ
  (`import { agentResourceAudiences as mcpValidAudiences }`). It reports, and
  leaves to the site, a `vi.mock()` or other quoted reference to a moved
  specifier (a test that replaced `idempotentJson` mocks
  `@carlinacms/agent/rest-handler` now, or `runIdempotentOperation` in the engine's
  auth module), a namespace import whose members moved or were renamed, an
  `export *` that cannot keep a renamed name under its old name, a bare
  `import()`, and a renamed helper used in a form that cannot carry an alias.

  Migration: None.

### Patch Changes

- [#54](https://github.com/lukaszliniewicz/carlinacms/pull/54) [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Module plumbing has moved into shared engine helpers, with no behaviour change for an installation:

  - `@carlinacms/sveltekit/server/lease-heartbeat` exports `withLeaseHeartbeat`, which keeps a claimed durable-work job fenced while a slow effect runs; a caller with a trusted clock passes it as `now`.
  - `@carlinacms/sveltekit/server/configuration` exports `createConfigurationReader`, which gives a module its own error prefix plus the shared `required`, `decodeKey` and `isPlainObject` readers.
  - `@carlinacms/sveltekit/server/admin/module-runtime` exports `adminNavigationRuntime`, which builds a module runtime that contributes private administration navigation.
  - `@carlinacms/agent/mcp/module-registration` exports `createModuleMcpRegistrar` and `ModuleMcpOptions`, which register a module's MCP tools from its fixed registration and the installation's optional guard.
  - `@carlinacms/agent/mcp/schemas` exports the shared zod primitives `opaqueString`, `containsControlCharacters`, `uuidV4`, `uuidV4CaseInsensitive`, `tokenPattern` and `utcTimestampPattern`.

  The Booking, Payments, CRM, Consent, Calendar and Stripe Checkout packages now call these helpers. Each module keeps its own labels, messages, regex flags, key bounds, parse strictness and MCP options, so the tools and configuration errors an installation sees are unchanged. Booking's internal `server/repository-internals/durable-effect-heartbeat` entry (`withBookingDurableEffectHeartbeat`) is removed; code that imported it calls `withLeaseHeartbeat` instead. No migration.

- Updated dependencies [[`5b666b3`](https://github.com/lukaszliniewicz/carlinacms/commit/5b666b31e81a3c452af835291a48559fa2c9978d), [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`0d05c5d`](https://github.com/lukaszliniewicz/carlinacms/commit/0d05c5db2af8fc6a93c65a66d2b2a60fef9919f9), [`bebf601`](https://github.com/lukaszliniewicz/carlinacms/commit/bebf6014cb3ecc19191b7ebc0e1091ecafba7822)]:
  - @carlinacms/sveltekit@0.11.0
  - @carlinacms/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`2749a58`](https://github.com/lukaszliniewicz/carlinacms/commit/2749a58f84093a63008be803635633703ddee3f5), [`abfc56e`](https://github.com/lukaszliniewicz/carlinacms/commit/abfc56e459d3cec02d94ffe9c03f5cf195feab30), [`f951eae`](https://github.com/lukaszliniewicz/carlinacms/commit/f951eaecbf4644851dd64f651f66f24556dcd203)]:
  - @carlinacms/sveltekit@0.10.0
  - @carlinacms/core@0.10.0

## 0.9.0

### Minor Changes

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Agent credentials are now registry operations with MCP tools. Listing app
  passwords and OAuth grants, creating an app password, revoking an app password
  and revoking an OAuth grant with its tokens are the `credential.list`,
  `credential.create`, `credential.revoke` and `credential.oauth-grant.revoke`
  operations, behind the administrator-only `credentials:manage` scope and
  registered with the other core operation tools as `list_agent_credentials`,
  `create_app_password`, `revoke_app_password` and `revoke_oauth_grant`. They
  declare no REST adapter; the administration screen and MCP are the surfaces.
  Creating a credential is human-confirmed with an operator attestation, its
  token is returned once and never stored or logged (a replayed request says the
  token cannot be shown again, since not even the idempotency record keeps it),
  a credential created
  through MCP can never hold `credentials:manage`, and its scopes must be a
  subset of the calling credential's scopes and pass the role filter for the
  user it belongs to. Revoking the calling credential works and the result says
  so. Through MCP, a credential and its audit event commit in the same
  transaction as the idempotency record, so an interrupted call cannot leave a
  credential minted without a record that stops a retry minting another, and a
  revocation records the credential that made it. The agent-access
  administration screen now invokes these operations
  through the registry it is handed instead of writing the database itself.

  Site work: pass the operation registry as the second argument when mounting
  the screen, as the generated starter and reference site now do:
  `createAgentAccessAdminScreens(siteDefinition, getOperationRegistry())`.

  The `list_media` tool and REST media list now accept the media picker's
  filters: `query` searches original filenames and `mimeTypes` restricts the
  list to those MIME types (repeated `mime` or `mimeTypes` parameters and `q`
  on the REST list).

  Migration: None.

- [#23](https://github.com/lukaszliniewicz/carlinacms/pull/23) [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - Revoking an OAuth grant now ends its access at once. Access tokens are
  self-contained JWTs that the server never stored, so deleting their rows
  did not stop them; until they expired (up to an hour) they kept working.
  Authentication now also requires the person's consent to the client to stand,
  or the client to be enabled and trusted to skip consent. A disabled client's
  tokens stop working too. A token issued before the consent it relies on is
  refused, so authorising the client again after a revocation does not revive
  the revoked grant's tokens, and a token carries only the scopes the consent
  still grants.

  An app password created by another credential cannot hold a scope the
  platform keeps short-lived, nor expire later or allow more requests a minute
  than the app password that creates it, and its audit event names the creating
  credential and whether the operator attestation was given.

  Site work: none, unless an installation registers OAuth clients that skip
  consent outside the platform's consent screen; those keep working while they
  are enabled.

  Migration: None.

### Patch Changes

- Updated dependencies [[`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`fecd03d`](https://github.com/lukaszliniewicz/carlinacms/commit/fecd03d4c3914ae98ecc3f0ef4d17c079431a6dd), [`d474a36`](https://github.com/lukaszliniewicz/carlinacms/commit/d474a36f3861df6a60ff4a54f6fd4b051d555265), [`7c4b670`](https://github.com/lukaszliniewicz/carlinacms/commit/7c4b6705203756f5bd62fae904c430ac06e74552), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94), [`535adcf`](https://github.com/lukaszliniewicz/carlinacms/commit/535adcfae206d2db48126f816b41aa72928d322e), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`30e3547`](https://github.com/lukaszliniewicz/carlinacms/commit/30e3547cf94678b1282308dea0a2e6961cc76f6a), [`deeaf21`](https://github.com/lukaszliniewicz/carlinacms/commit/deeaf211018d859803a399ff8936174a69926574), [`e80c573`](https://github.com/lukaszliniewicz/carlinacms/commit/e80c5730aa49281505a7dbab642adb3aa9b8718a), [`78f7e9b`](https://github.com/lukaszliniewicz/carlinacms/commit/78f7e9b98b4dcd262c5655d39afae204355cfca3), [`f122e31`](https://github.com/lukaszliniewicz/carlinacms/commit/f122e318fa47e88e04579823e3e6d5e0e83aade6), [`587efa5`](https://github.com/lukaszliniewicz/carlinacms/commit/587efa51d1aff62040e74c1a0881d8399352afc8)]:
  - @carlinacms/core@0.9.0
  - @carlinacms/sveltekit@0.9.0

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- Messages from the server now reach editors in their interface language.
  Responses that editors see carry a stable `code` and, where the wording needs
  values, `params`, beside the English `message`: page saves, publication
  checks and field errors, unpublishing and restoring versions, brand, design,
  search engines, users and invitations, menus, redirects, the media library,
  agent access and the password change. The interface translates by code and
  shows the server's English whenever a code is unknown or a value is missing.
  Sign-in, password reset, two-factor and agent consent errors from Better Auth
  are translated by the library's own codes.

  Default labels that come from the engine are translated by id: design
  tokens and their descriptions, the five brand roles, the primary and footer
  menus, and the changes listed in page history. A label the site has changed
  is shown as the site wrote it.

  Some of those English defaults change wording: "Organisation logo", "Default
  sharing image", "Sharing" in page history, "Decorative hero image", the main
  menu's description, and design token descriptions such as "The base type
  size, within the allowed range." A site test that pins the old English needs
  the new words.

  REST and MCP keep every existing code and English message. New codes are
  additive: in REST bodies, in form results, and in `details` where MCP allows
  it. The issue types of editable content, brand, theme and site SEO gain an
  optional `params`. Publication validation keeps its string lists and adds
  coded ones (`codedErrors`, `codedWarnings`, `codedFieldErrors`). The
  brand, design and search-engine loaders keep `error` as the English string
  and add `errorCode` and `errorParams`.

  Environment: None.

  Migration: None.

- Updated dependencies:
  - @carlinacms/core@0.8.2
  - @carlinacms/sveltekit@0.8.2
