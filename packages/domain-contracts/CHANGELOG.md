# @carlinacms/domain-contracts

## 0.11.0

### Minor Changes

- [#42](https://github.com/lukaszliniewicz/carlinacms/pull/42) [`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The CRM, Booking, Payments and Calendar capability contracts have left
  `@carlinacms/core`. Their source now lives in `@carlinacms/domain-contracts`,
  and core no longer exports them: the `@carlinacms/core/private-domain-capabilities`
  and `@carlinacms/core/calendar-channel-capabilities` entry points are gone, and
  the core root no longer re-exports their names. Core keeps the generic
  capability mechanism (`@carlinacms/core/capabilities`) and the data-subject
  retention contract (`@carlinacms/core/data-subject-retention`). No contract,
  value, identity or wire limit changes, and there is no re-export left in core.
  A boundary test keeps CRM, Booking, Payments and Calendar identifiers out of
  core's source.

  Site work, which `carlinacms upgrade` performs once the CLI of this release is
  installed (once the first `upgrade --to <version> --apply` has installed it, run `upgrade --to <version>` again to preview the rewrites, then again with `--apply`):

  - `@carlinacms/core/private-domain-capabilities`: data-subject retention names
    move to `@carlinacms/core/data-subject-retention`, every other name to
    `@carlinacms/domain-contracts`. A declaration that mixes both is split.
  - `@carlinacms/core/calendar-channel-capabilities` becomes
    `@carlinacms/domain-contracts/calendar-channel-capabilities`.
  - CRM, Booking, Payments and Calendar names imported from `@carlinacms/core`
    move to `@carlinacms/domain-contracts`.
  - `import('…').Name` type queries move by their member.
  - A site that now imports `@carlinacms/domain-contracts` gets it as an exact
    dependency.

  It reports, and leaves to the site, a namespace import whose members moved, a
  bare or destructured `import()` and a `vi.mock()` of a moved specifier, a
  default import and a declaration with comments inside its braces.

  Migration: None.

- [#40](https://github.com/lukaszliniewicz/carlinacms/pull/40) [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a) Thanks [@lukaszliniewicz](https://github.com/lukaszliniewicz)! - The data-subject retention contract has its own core entry point,
  `@carlinacms/core/data-subject-retention`, and is no longer exported from
  `@carlinacms/core/private-domain-capabilities`. The engine's retention
  coordinator, the privacy audit and review-token boundaries and every module
  participant import it from there. Its wire limits are exported as
  `dataSubjectRetentionBounds`; `privateDomainBounds` keeps the same keys and
  values.

  A new package, `@carlinacms/domain-contracts`, joins the release train. It is
  the home of the CRM, Booking, Payments and Calendar capability contracts that
  are leaving `@carlinacms/core`, depends only on core and is installed only with
  the modules and integrations that use it. Engine packages never import it.

  `carlinacms upgrade` now rewrites a site's imports of modules that moved
  between packages, for targets from the release that made each move. It changes
  static `import` and `export` declarations and `import('…').Name` type queries,
  splits a declaration that mixes moved and unmoved names, adds a newly needed
  package at the target version, and reports what it cannot rewrite safely with
  its file and line. Upgrading from an older CLI takes a second `upgrade` run
  once the new train is installed.

  Site work: import the data-subject retention names (the `DataSubject*` and
  `*Retention*` contracts, `dataSubjectRetentionCapability`,
  `dataSubjectIdentityCapability`, `dataSubjectRetentionParticipantCollection`
  and their helpers) from `@carlinacms/core/data-subject-retention`;
  `carlinacms upgrade` rewrites these imports.

  Migration: None.

### Patch Changes

- Updated dependencies [[`d527bd1`](https://github.com/lukaszliniewicz/carlinacms/commit/d527bd13ed00cb64dc9cd7176ea6627d364b692e), [`efcd07e`](https://github.com/lukaszliniewicz/carlinacms/commit/efcd07e6c7feb2766d1ac61c75129fdb5dcdd97a), [`9c95e25`](https://github.com/lukaszliniewicz/carlinacms/commit/9c95e25e0c125ae22a728f6bd232bed782b6e902), [`cb9e6ff`](https://github.com/lukaszliniewicz/carlinacms/commit/cb9e6ff3dbf166317a098652e08dafdf05ce0ba8)]:
  - @carlinacms/core@0.11.0
