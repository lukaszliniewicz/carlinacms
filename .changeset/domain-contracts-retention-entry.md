---
'@carlinacms/core': minor
'@carlinacms/domain-contracts': minor
'@carlinacms/cli': minor
---

The data-subject retention contract has its own core entry point,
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
