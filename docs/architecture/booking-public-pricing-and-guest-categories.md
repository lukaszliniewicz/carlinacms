# Booking public pricing and guest categories

Status: accepted incremental architecture, 2026-08-31

This document separates three things that look similar in a form but have
different authority and compatibility requirements:

1. indicative nightly prices in the public availability calendar;
2. installation-owned labels and disclosures for the current Booking v1 guest
   facts; and
3. a future versioned guest-category and age-band pricing domain.

The first two can be adopted by an installation now. The third must not be simulated with
labels over the fixed `adults`/`children` columns.

## Public nightly prices

`booking-public-availability-v1` remains the stable dates-only contract. An
installation may opt into `booking-public-availability-v2`, which adds one
ordered rate for every civil night in the bounded availability horizon. The
projection contains only:

- civil date;
- integer minor-unit amount;
- ISO currency; and
- the explicit `resource-nightly-accommodation` basis.

It contains no pricing-plan, rule, resource, publication, trace, or private
availability identity. The server resolves each night with the same
date-override, seasonal-weekday, seasonal, weekday-base, and fallback
precedence as quote evaluation. The public projector then validates a complete
ordered range and makes a defensive immutable copy.

The calendar amount is guidance for one resource-night of accommodation. It is
not a quote, per-person price, availability promise, minimum-stay decision, or
whole-stay total. Cleaning, occupancy, pet charges, discounts, payment choice,
and other options appear only in the guarded server-created offer. If the
optional rate reader is unavailable, the page keeps the dates-only calendar;
the final offer transaction remains authoritative.

Formatting and explanatory copy are installation-owned because currency minor
units, typography, and the appropriate meaning of "from" depend on the site.
The reusable component displays prices only when the installation supplies a
formatter.

## Current v1 guest presentation

Booking pricing v1 has three canonical quantities: `adults`, `children`, and
`pets`. Pricing currently derives occupancy from `adults + children`. An
implementation may present those facts directly, or deliberately use a
single priced-guest presentation when its policy has only one charged human
category:

- label the visible `adults` quantity as the generic localized “Guests”;
- submit canonical `children = 0` rather than omitting a required field;
- show the exclusion policy next to every editable guest control;
- capture an unpriced infant/child-bed request in special wishes so it reaches
  the host; and
- keep the quote and capacity checks server-side.

This is an installation presentation policy, not a reinterpretation of stored
Booking v1 facts. Its localized label, child-bed capacity, and explanatory
copy belong to the implementation. A generated reusable route must retain the
canonical adults/children presentation until it receives an explicit typed
policy. Sites must not silently exclude children when local occupancy, fire,
registration, tax, insurance, or accommodation rules require them to count.

One installation policy is a single visible `Guests*` counter plus pets. A child who
shares a parent's bed or uses the one available cot is not included in the
priced guest count and must be mentioned in special wishes. The site
repository must record this installation policy before live use.

## Guest-category pricing v2

True age groups require a new Booking contract and schema. The next compatible
implementation phase must provide a versioned guest-category set per resource
with stable category codes and localized central message keys. Each category
defines:

- an inclusive minimum age and optional inclusive maximum age, interpreted on
  arrival day;
- whether it counts toward physical capacity, priced occupancy, local tax, and
  bed inventory;
- minimum/default/maximum quantity and display order;
- whether an exact age is required or a band count is sufficient; and
- a stable pricing class referenced by rules, never a localized label.

Categories must be ordered, non-overlapping, and complete for the configured
workflow. Prefer band counts and avoid dates of birth or individual ages when
the calculation does not need them. If exact ages are necessary, collect the
minimum bounded data, document purpose and retention, and include it in DSAR
and erasure contracts.

Pricing v2 should add category-aware adjustments rather than multiply the
entire accommodation total by an ambiguous “adult price”. Rules need an
explicit basis (`per-night`, `per-stay`, or per-category member), included
quantity, category code, integer minor-unit amount, priority, and civil-date
scope. The evaluator must continue to be deterministic and locale-free.
Cleaning, bed/cot, occupancy, and local-tax semantics remain separate rule
categories even when they consume the same quantities.

The offer command validates the submitted category set against the active
resource policy, derives capacity and pricing facts, and snapshots the exact
category definitions, counts, rules, and evaluation into a new immutable quote
snapshot version. Public clients submit only category codes and counts; they
cannot supply prices, age boundaries, inclusion policy, or totals.

## Required delivery sequence

1. Accept a guest-category capability and browser-safe form contract.
2. Add the next immutable Booking migration, guarded adoption, exact drift
   oracle, and rollback for category sets/counts and category-aware rules.
3. Add deterministic evaluator/property tests for every age boundary,
   overlap, leap-day arrival, empty band, capacity class, and rule precedence.
4. Extend quote, intake, reservation, privacy/export/erasure, communication,
   CRM projection, replay, and payment-schedule snapshots without weakening
   old-version rehydration.
5. Add a typed admin configuration surface and centrally localized labels.
6. Add reusable category counters and an installation adapter for simple
   single-category presentation.
7. Prove MariaDB 11.8 and MySQL 8.4 fresh/adoption/drift/rollback/runtime paths,
   packed starters, no-JavaScript forms, accessibility, and browser UX.

Until that sequence is complete, CarlinaCMS supports v1 canonical counts and
installation-specific simplification only. It does not claim arbitrary
age-band pricing.
