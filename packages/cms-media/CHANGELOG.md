# @carlinacms/media

## 0.9.0

### Patch Changes

- [#30](https://github.com/lukaszliniewicz/carlinacms/pull/30) [`0719ea4`](https://github.com/lukaszliniewicz/carlinacms/commit/0719ea4709a8cba0d1c1db601d63cf78f3da1e94) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - A site served by one instance can run its queues inside the web process.

  A site lists its queues (media derivatives, scheduled page publication,
  durable work, and any a module adds, such as News's article worker) in
  `src/lib/site/server/workers.ts` with `configureSiteWorkers` from
  `@carlinacms/sveltekit/server/site-workers`, and sets `mode: 'inline'` or
  `mode: 'separate'`. In inline mode `createSiteHandle` starts every queue in
  the web process, restarts one that fails with a growing delay, and on
  `sveltekit:shutdown` stops claiming, waits for the jobs in hand (naming any
  still running after `shutdownTimeoutMs`, 25 seconds) and then closes the
  database pool. While inline workers run, the publication workers leave the
  pool open even without `closePool: false`. Worker
  scripts that import the site's application never start them.
  `CARLINACMS_WORKERS=inline|separate` overrides the declared mode at deploy
  time. `carlinacms create --preset card` writes inline mode; every other
  creation writes separate mode, so the worker processes run as before. The
  generated `docs/workers.md` states the limits: one instance, shutdown and
  leases, always-on hosts, derivative memory and CPU, and restarts.

  The media worker now hands a job back to the queue when it is stopped
  between two derivatives, without counting the attempt, instead of leaving it
  leased for 15 minutes. `runNewsPublicationWorker` accepts `closePool: false`.

  Existing sites keep separate mode and need no change. To switch a
  single-instance site to inline mode, copy `src/lib/site/server/workers.ts`
  from the starter (add the News queue if News is selected), import it from
  `src/lib/site/application.ts`, set `mode: 'inline'` or
  `CARLINACMS_WORKERS=inline` (clear any `CARLINACMS_WORKERS=separate`, which
  overrides the file), deploy, check the log for `Inline workers running in
  this process`, and only then stop and disable the worker units. To switch
  back, set `separate`, start the worker units and deploy.

  Migration: None.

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
