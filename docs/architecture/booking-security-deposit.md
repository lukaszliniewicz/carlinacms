# Booking advance and damage security deposit

The reservation policy's existing `deposit` field means a booking advance paid
toward the stay price. The independent `securityDeposit` field means refundable
security for possible damage. A security deposit never increases the quoted
stay price, confirmation-required advance, balance installments, cancellation
refund calculation or invoice revenue.

## Versioned policy and operations

Legacy `booking-reservation-policy-v1` snapshots, canonical bytes and hash domain
remain unchanged. Omitting `securityDeposit` from create/replace retains v1.
It means the earlier machine policy did not specify security terms; it does not
replace previously accepted legal terms with a claim that no security is due.

An explicit security choice with a legacy cancellation mode creates
`booking-reservation-policy-v2`, with its
own hash domain `carlinacms.booking.reservation.policy.snapshot.v2\0`:

```json
{ "mode": "none" }
```

or:

```json
{
  "mode": "fixed-minor",
  "amountMinor": 50000,
  "collection": "manual-on-arrival",
  "returnWithinDays": 7
}
```

The amount is a positive safe integer in the resource/quote currency. The return
window is 1–30 days after departure. Unknown fields, collection modes and policy
versions fail validation. There is no percentage security option or automatic
collection, damage assessment, charge, refund or invoice integration.

The existing reservation-policy create/read/replace/publish operations and MCP
tools carry this field under their existing authorization scopes. Command
fingerprints bind the complete choice. Published policies remain immutable;
new quotes capture the new version and earlier accepted quotes retain theirs.

Quote snapshot v2 keeps its outer shape and accepts policy v1, v2 or v3.
The fixed-retention cancellation mode creates v3 with an explicit security
choice and its own hash domain; migration 0021 permits that later version. Existing quote-v2/policy-v1 hashes remain unchanged. The public review
projects only the accepted security choice, separately from quote totals, and
omits it for legacy snapshots. It exposes no policy identity or private content.

## Installation and recovery

Booking package migration `0020-reservation-policy-security-deposit` expands
only the policy snapshot-version CHECK to accept v1 and v2. No columns, tables,
defaults or historical rows change. Apply it through the guarded package ledger
before persisting v2; never copy this DDL into installation migration history.

Rollback inspects locked policy and quote history and refuses when v2 evidence
exists. It restores the exact v1 CHECK only when safe. A verified installation
writer fence is required throughout migration and rollback; a migration advisory
lock alone does not stop application or worker writes. Retain backups and exact
package artifacts. Once new policy versions have been stored, switching to an
older consumer requires reviewed recovery rather than relabelling the history.

Installations own the security setting, guest wording and legal publication.
Advance amounts and cancellation rules remain independent settings. A damage
security deposit can therefore be off while a booking advance remains required.
