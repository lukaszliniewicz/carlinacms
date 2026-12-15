# @carlinacms/cli

Versions before 0.8.2 were released privately.

## 0.8.2

### Patch Changes

- `carlinacms doctor` accepts an existing site that records a legacy
  `carlinacms.features` creation profile. The profile counts as all the
  recipes it stood for, not only its last one, and a schema adoption list may
  be the start of the recipe's list: a site whose journal predates the later
  package migrations applies them through `carlinacms migrate` rather than
  adopting them. A gap, a reordering or an unknown id still fails. Before
  this, doctor failed such a site, and `carlinacms migrate plan`, which needs
  a healthy doctor, refused to run.

  Environment: None.

  Migration: None.

- A new site goes from `create` to a signed-in editor in four commands. The
  starter gains `pnpm run setup` (`scripts/setup.mjs`), which writes `.env`, starts
  the database in the starter's new `compose.yaml`, generates and applies the
  initial migration, creates the site baseline and seed content, and creates the
  first administrator. It refuses a database that is not on this machine and
  can be repeated. `create` prints the same sequence.

  Environment: None for existing sites. A new site needs Docker for the local
  database, or its own local `DATABASE_URL`.

  Migration: None. An existing site may copy `scripts/setup.mjs`,
  `compose.yaml` and the `setup` script entry; nothing requires it.

- The editing interface now has a language of its own, separate from the
  site's content languages: English, Polish or German, chosen per person.
  `createSiteHandle` resolves it from a saved choice, then the browser's
  languages, then English, and sets `locals.interfaceLanguage`; admin pages
  take it as their document language. The admin header offers the choice,
  which `POST /api/interface-language` saves in a cookie. The route is mounted
  with the engine's API routes and needs no sign-in.

  `loadAdminProfileLayout` returns `interfaceLanguage`. A site's public page
  loader passes it to the frontend editor for signed-in people only, and the
  anonymous projector removes it. The starter's
  `src/lib/site/server/load-public-page.ts` gains that line and `app.d.ts`
  types it. A site without the line gets the editor in English.

  The frontend editor, its toolbar, page panels, history, link dialog and the
  admin frame and menu are translated. Labels a site declares for its own
  fields and sections are not; the interface places them after a colon, as in
  "Edit: Call to action". The editor launcher on public pages follows the
  interface language unless the site passes its own `editLabel` or
  `adminLabel`.

  Marking words in rich text as another language opens a dialog instead of a
  browser prompt. It offers common languages by name, accepts any language
  code in its standard form, and edits or removes an existing mark.

  `HistoryDialog` no longer takes a `locale` prop: its dates follow the
  interface language. `MediaChoice` takes its four messages as a `text` prop
  instead of building them from `label`.

  Some English wording changed: "Translation language" for "Target language",
  "Add block" for "Add element", and "still published" for "still live".

  Environment: None.

  Migration: None. Installations built from the starter should add the
  `interfaceLanguage` line to their public page loader to translate the
  frontend editor.

- A third role, publisher, sits between editor and administrator. A publisher
  may do everything an editor may, and publish and unpublish pages and page
  pairs, News articles (including scheduling and archiving) and People. Users,
  design, brand, menus, site settings, deleting drafts, restoring old
  versions, removing People and the Consent and Booking configuration stay
  with administrators, and so do administrator-only fields and SVG uploads.

  The users screen can invite a publisher and change a role to publisher.
  Publishing controls in the page editor, the page list, the frontend
  editing toolbar, News and People appear for publishers; they take a new
  `canPublish` prop or load field, which falls back to `isAdmin`, so
  installations that pass only `isAdmin` behave as before. `AdminShell` takes
  `canPublish` for navigation items with the `publisher` role.

  `requireEditor` admits publishers and returns `canPublish`; the new
  `requirePublisher` refuses everyone else. The operation registry and MCP
  compare roles by rank, and `OperationRole` gains `'publisher'`. API keys and
  OAuth grants of a publisher keep `content:publish` and no other
  administrator scope. The agent credential preset formerly called
  `publisher`, which also granted user management, is now `full-content` and
  is labelled "Full access".

  Environment: None.

  Migration: None. Roles are stored as text.

- Each private-domain module is now one recipe, and `carlinacms add <recipe>`
  applies it to an existing site. A recipe carries the module's dependency,
  registry entry, schema export, migration adoption, environment example and
  routes. `create --with` keeps its profile names and also accepts recipe names,
  `create --preset card|content` is added (both sets are empty for now), and
  `doctor` verifies the recorded recipes. The command writes files only; it never
  installs packages or migrates a database. The overlay chain is removed.

  Environment: None.

  Migration: None. A site records its recipes under `carlinacms.recipes` in
  `package.json`; the earlier `carlinacms.features` record is still read and is
  converted the first time `add` runs on that site. A site created before this
  release has files that differ from the recorded recipes, so `add` on it needs
  `--force` after you have reviewed the diff.

- The full page editor no longer fails with HTTP 500 ("Schema is missing its
  top node type") in a production build whose server bundle held two copies of
  `prosemirror-model`. Vite inlines a dependency the site cannot resolve and
  leaves one it can resolve external, so a site that declares only some
  ProseMirror packages got both, and adapter-node then bundled a second copy.
  `@carlinacms/sveltekit/vite` now exports `carlinaCmsSsrNoExternal`, which
  keeps the whole ProseMirror runtime in Vite's server build. The starter uses
  it. Existing sites should add
  `ssr: { noExternal: [...carlinaCmsSsrNoExternal] }` to `vite.config.ts`,
  beside `carlinaCmsCodeSplitting()`; a site whose full page editor already
  works in production is not broken, but the setting makes its build
  independent of which ProseMirror packages it declares.

  Environment: None.

  Migration: None.
