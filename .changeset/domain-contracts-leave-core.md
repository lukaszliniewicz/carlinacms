---
'@carlinacms/core': minor
'@carlinacms/domain-contracts': minor
---

The CRM, Booking, Payments and Calendar capability contracts have left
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
installed (run `upgrade --to <version>` again after the first `--apply`):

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
