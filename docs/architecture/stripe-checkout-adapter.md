# Hosted Stripe Checkout adapter architecture

Status: implemented test-mode Phase 6 slice, 2026-08-30.
Current adoption and acceptance state is installation-owned; this document defines the reusable adapter contract.

This document defines the first optional Stripe integration for CarlinaCMS. It
is subordinate to the platform dependency, migration, public-protocol,
privacy, and release contracts. It does not authorize live credentials,
production deployment, package publication, or a controller's payment,
cancellation, refund, tax, invoice, or retention policy.

## 1. Decision

The integration is a separate publishable package:

```text
@carlinacms/integration-stripe-checkout
```

It may depend on `@carlinacms/core`, `@carlinacms/sveltekit`,
`@carlinacms/module-payments`, and the exactly pinned Stripe SDK. It must not
depend on Booking, CRM, Consent, an implementation, or generated application
code.

The responsibilities remain deliberately split:

| Owner | Authority |
| --- | --- |
| Booking | quote, guest intake, payment schedule, availability/payment hold, required-to-confirm rule, reservation confirmation, late-settlement reconciliation |
| Payments | obligation, collection attempt, provider-event evidence, settlement, refund, dispute, immutable transition audit |
| Stripe adapter | hosted Checkout creation/recovery, raw-body signature verification, strict Stripe event normalization, provider retrieval |
| Installation | routes, localized presentation, secrets and mode, capability binding, worker composition, operational policy, health and deployment |

Stripe never becomes the reservation, availability, customer, legal, or
payment ledger. A browser return never confirms a reservation or settles an
obligation.

## 2. Version and provider contract

The first implementation pins:

- `stripe@23.4.0` exactly;
- Stripe API version `2026-12-16.endive` explicitly in the SDK and webhook
  endpoint configuration;
- provider key `stripe` as an adapter constant, not caller configuration;
- Node 24.15 LTS or a later runtime supported by both CarlinaCMS and the
  pinned SDK.

These values must be revalidated against Stripe's official release and API
documentation immediately before implementation, publication, and any later
upgrade. An account default is not a version pin.

Test and live mode use separate restricted server keys (`rk_test_…` and
`rk_live_…`), objects, webhook endpoints, and endpoint secrets. The restricted
key grants only the Checkout Session create/read and PaymentIntent read access
needed by this adapter. Configuration rejects a key-prefix/mode mismatch and
rejects reuse of Booking, CRM, Consent, public-protocol, CSRF, or resume-cookie
secret material. A webhook signing secret is a separate `whsec_…` value, never
an API key.

## 3. Why Booking schema v12 is required

The current public offer/review capability deliberately expires in 60–900
seconds and resolves only while its ordinary offer hold remains active.
Payment preparation deliberately releases that offer hold and creates a
separate payment hold of at least 30 minutes. Stripe Checkout permits Session
expiry only from 30 minutes through 24 hours.

Silently lengthening the offer flow would weaken the existing public-booking
contract. Creating the payment schedule and changing browser continuation in
separate transactions would create a crash window: the offer hold could be
released while the only bearer capability still described an offer that no
longer resolves.

Booking v12 therefore extends the existing opaque public resume aggregate. It
does not add a Stripe table.

The resume row gains:

- a closed stage: `offer-review` or `payment-pending`;
- a nullable Booking-owned `payment_hold_id` with an exact foreign-key
  relationship;
- a nullable details-public-protocol correlation, written only after the
  payment-required guest details and legal snapshots have been prepared. It
  is a separate crash/replay fence: preparing personal/legal evidence is not
  the same operation as starting collection;
- a separate nullable payment-public-protocol correlation, written only by the
  guarded payment command. The original public-protocol correlation remains
  immutable offer/bearer provenance; none of the three claims are
  interchangeable;
- stage-dependent integrity checks: an offer row may be awaiting details or
  details-ready but has no payment hold; a payment row requires both details
  and payment correlations plus its payment hold; terminal evidence remains
  consistent;
- a stage deadline in the existing `expires_at`, changed only by the locked
  offer-to-payment transition.

The existing `hold_id` remains immutable offer provenance. It is never
repointed at the payment-hold table.

Before the offer-to-payment transition, a dedicated guarded
`booking.public-reservation.prepare-payment-details` operation accepts the
same guest and legal fields as no-payment confirmation. Its installation
coordinator performs the idempotent CRM and Consent writes, then asks Booking
to prepare the intake and record the details correlation in one Booking
transaction. It first rechecks that the immutable quote policy actually
requires payment. It never confirms a reservation and never imports Stripe or
Payments. Its durable proof binds the flow, intake, original offer carrier,
exact protocol, and guard-owned details correlation without containing guest
data, legal prose, or a CRM identifier.

This boundary is deliberately distinct from payment start. A successful
details request redirects to a fresh server-rendered payment form with new
CSRF and idempotency transport values. The existing
`booking.public-reservation.payment` operation continues to accept no browser
domain fields: only the server-resolved branded carrier and its own guard-owned
payment correlation may authorize the transition. That transition atomically:

1. locks and verifies the branded server-side resume carrier;
2. verifies the details-ready proof, prepared privacy-active intake, and live
   offer hold;
3. derives the immutable payment schedule from the accepted quote snapshot;
4. generates the exact payment-hold, schedule, and item identities only after
   the schedule cardinality is known, then creates those rows and their
   durable provisioning jobs;
5. releases the offer hold and binds the intake to the payment hold;
6. changes the resume stage to `payment-pending`, records the payment-hold
   identity and the current guard-owned payment correlation, advances its lock
   version, and sets the same database-derived deadline as the payment hold;
7. commits one command receipt and bounded audit evidence.

Every step is in one Booking database transaction. Replay returns the exact
existing aggregate only for the same payment claim; another payment claim
cannot adopt an already-transitioned flow. The payment durable-handoff
verifier proves the separate payment correlation rather than comparing the
new claim with the earlier offer correlation. Browser fields never carry a
resource, quote, hold, intake, schedule, item, obligation, amount, currency,
provider, or provider-attempt identity.

Those generated identities are Booking-owned implementation details. An
installation does not supply them: it cannot safely infer the number of
schedule items from an opaque bearer, and caller-generated random identities
would turn a lost-response retry into a conflict.

## 4. Booking payment continuation state

```text
active / offer-review / awaiting-details
  -> active / offer-review / details-ready
       -> active / payment-pending
            -> completed                 verified settlement confirmed Booking
            -> expired                   payment hold elapsed
            -> revoked                   explicit safe cancellation before collection
            -> reconciliation required  represented by Booking reconciliation evidence,
                                         never by reviving the flow or hold
```

The same raw bearer may continue across the atomic transition, but the server
issues a newly branded carrier with the advanced lock version and refreshes
the HttpOnly cookie only to the payment deadline. GET remains read-only.

Bearer interpretation remains Booking-owned at both stages. The ordinary
token resolver accepts only `offer-review`; a separate read-only payment
resolver accepts the same purpose-separated token material plus locale only
for `payment-pending`, reconstructs the current branded carrier for a live
flow, and returns the closed payment status. Terminal confirmed/expired status
remains readable without issuing an active carrier. Installation routes must
not reconstruct a carrier structurally or retain one in process memory.

Offer resolution continues to require the ordinary hold and offered quote.
Payment resolution instead reads the immutable Booking schedule and payment
hold; it does not reprice or require the now-released offer hold. Its public
projection is deliberately small:

- `awaiting-payment`;
- `processing`;
- `confirmed`;
- `expired`;
- `needs-assistance`.

It contains no internal or provider IDs. A failed provider attempt need not be
exposed in the first slice; the truthful fallback is `awaiting-payment` until
a new server-authorized attempt is allowed or the Booking deadline expires.
At offer-review, the only additional public routing fact is the closed next
action `confirm`, `provide-payment-details`, or `begin-payment`; the details
and claim correlations themselves remain server-only.

Payment-hold expiry never depends on a cleanup worker. Reads and mutations
compare trusted database time to the deadline. Maintenance materializes the
terminal state and releases availability. A late successful webhook records
settlement evidence but cannot confirm or resurrect an expired hold; Booking
creates its existing reconciliation case for installation-owned refund or
manual handling.

## 5. Provider-neutral collection preparation

Booking adds a server-only preparation/authorization seam. Given only a
branded current carrier and server-owned command metadata, it may:

- perform or exactly replay the offer-to-payment transition;
- resolve the first bound, unsettled, required schedule item; an explicit
  guest payment may occur before its due-by timestamp, while that timestamp
  and the payment-hold expiry remain immutable deadline evidence;
- return an opaque server-only collection instruction containing the bound
  Payments obligation identity, exact amount/currency, deadline, correlation,
  and an internal idempotency identity;
- refuse inactive, expired, privacy-restricted, unbound, optional,
  already-settled, or structurally inconsistent items. Future-due optional
  items remain unavailable; a required item is intentionally payable early.

The instruction is not a browser DTO and is never serialized into page data,
HTML, query parameters, analytics, logs, or public audit facts.

Provisioning remains crash-recoverable durable work. The installation may make
one bounded inline provisioning/recovery pass after the Booking transaction to
avoid an unnecessary waiting page; the queued job remains the recovery path.
If binding is not yet available, the route returns a retryable, idempotent
preparation state rather than inventing an obligation or amount.

## 6. Hosted Checkout initiation

The adapter implements the deadline-aware Core `payments.collection@2`.
Version 1 remains available with its original wire shape for existing
provider-neutral consumers; adding the authority deadline is an explicit
capability negotiation boundary, not a silent DTO change:

1. normalize the closed Core request;
2. call Payments `beginCollection` with provider key `stripe` and the stable
   internal idempotency key;
3. create or recover one Stripe Checkout Session using the same key as the
   Stripe idempotency key;
4. verify `mode=payment`, amount, currency, expiry, livemode, client reference,
   and bounded metadata on Stripe's returned object;
5. attach the Session ID as the Payments provider-attempt reference;
6. return only the Payments attempt identity and a bounded hosted redirect
   action.

If the process fails after Session creation but before the local reference is
attached, the exact Payments replay plus Stripe idempotency returns the same
Session and completes the attach. If the reference is already attached, the
adapter retrieves the Session and returns a current URL only while it remains
open and consistent. Checkout URLs and SDK objects are not persisted.

The Session uses:

- `mode=payment`;
- one exact integer-minor-unit line item for the authorized obligation;
- lower-case Stripe currency derived from the validated upper-case ledger
  currency;
- an opaque `client_reference_id` and non-sensitive bounded metadata;
- the same correlation metadata on `payment_intent_data`, because Session
  metadata is not copied automatically;
- explicit `success_url`, optional `cancel_url`, and `expires_at` selected by
  the installation from allowlisted canonical origins.

Checkout expiry is set to the provider's integer-second ceiling of the exact
Booking deadline when Stripe's allowed range can represent it. A new local
attempt must retain strictly more than Stripe's 30-minute lower bound plus the
adapter's fixed five-second creation-latency margin before Payments is mutated;
the Stripe profile consequently requires a distinct payment hold of at least
1,806 whole seconds. It caps configured whole-second holds at 86,399 seconds:
an exact 86,400-second hold can exceed Stripe's maximum by up to 999ms after
the required integer-second ceiling. These bounds are code-owned rather than
configurable and are not added to Booking authority. An exact existing
unattached attempt may retry
the identical Session POST with the same idempotency key inside that boundary
to recover a response lost between provider creation and local attachment;
Stripe's idempotency result, not a new local mutation, decides that recovery.
An attached attempt is retrieved read-only.

The possible sub-second representation difference is not a policy or network
allowance and never extends Booking authority: Booking reads still enforce the
original database timestamp, and a later provider event follows late-
settlement reconciliation. Open Sessions should be proactively expired after
the Booking deadline when operationally possible.

## 7. Webhook ingress and reconciliation

The integration exports one schema-free CMS module containing only the
`stripe.checkout.webhook.receive` signed-webhook operation definition and its
closed server registration. The Stripe profile selects this module explicitly;
provider-neutral Payments installations do not. This keeps the provider
operation out of generic Payments without turning an installation route into
an unregistered side door.

The installation mounts the operation's route, configuration, database
transaction, proof verifier, and worker. The route:

1. enforces a small configured byte limit;
2. verifies `Stripe-Signature` over the exact unmodified raw bytes before JSON
   parsing, using the current and temporarily retained previous endpoint
   secrets and Stripe's default five-minute tolerance;
3. rejects the wrong mode, endpoint/API contract, unsupported event type, or
   malformed object with the same bounded public error;
4. supplies verified signature evidence to the public-protocol guard under a
   Stripe-specific abuse/idempotency partition;
5. records the normalized event and a restricted durable reconciliation job
   atomically;
6. completes the public protocol only after its durable handoff proof verifies.

Before normalization is accepted, ingress resolves the local collection
attempt by the namespaced Session reference. Payments returns the attempt plus
the original correlation from its immutable
`payments.collection-attempt.begin` audit; no provider-specific column is
added. The adapter verifies that correlation, attempt and obligation metadata,
opaque client reference, amount, currency, mode, API version, and livemode
against the retrieved Stripe objects. A missing local reference may be the
provider-create/local-attach crash window and is therefore retryable; present
but changed evidence fails closed.

The first accepted event set is deliberately narrow:

- `checkout.session.completed`;
- `checkout.session.async_payment_succeeded`;
- `checkout.session.async_payment_failed`;
- `checkout.session.expired`.

`checkout.session.completed` is not settlement evidence by itself. The worker
retrieves the current Session and, when present, PaymentIntent before deciding.
Settlement requires paid/succeeded provider state plus exact mode, livemode,
attempt reference, amount, and currency. Event order is not trusted.

When `checkout.session.completed` observes current provider state still
`processing`, ingress atomically records only the normalized, PII-free
deferred observation in the shared durable inbox and enqueues its narrow
receipt-finalization work. That work applies no Payments or Booking mutation.
The route acknowledges this expected event and waits for Stripe's later
`checkout.session.async_payment_succeeded` or
`checkout.session.async_payment_failed` delivery; it does not convert
processing into failure, settlement, or a synthetic retry. If the terminal
`async_payment_succeeded` event itself still retrieves `processing`, ingress
does not acknowledge it: the uncertainty is retryable because no later event
is guaranteed. A repeated event ID must match the same normalized evidence,
while a later asynchronous event has its own provider event ID and passes
through ordinary reconciliation.

The Stripe event ID is the durable inbox external identity. The Payments
provider-event identity is the second idempotency fence. Duplicate delivery,
changed payload under one event ID, out-of-order events, and a provider event
that arrives before the attempt reference is attached are handled
deterministically. Retriable uncertainty stays durable; exhausted unknown
attempts are rejected for reconciliation rather than guessed.

Raw webhook bodies, signatures, headers, SDK objects, Checkout URLs, customer
objects, card/payment-method details, billing addresses, receipt emails, and
provider exception text are never persisted or logged by CarlinaCMS. Payments
stores only its existing normalized, hash-committed evidence. The Session ID is
the namespaced attempt reference; the PaymentIntent or other settlement object
ID becomes the namespaced settlement reference only when accepted.

## 8. Browser return and cancellation

The return page is a read-only projection authorized by the opaque Booking
resume cookie, not by `{CHECKOUT_SESSION_ID}`. It may retrieve provider state
server-side as a hint but cannot apply a ledger transition.

Every return/cancel response uses:

- `Cache-Control: no-store`;
- `X-Robots-Tag: noindex, nofollow` and matching page metadata;
- no Session, PaymentIntent, attempt, obligation, hold, intake, reservation, or
  party identity in HTML, client data, analytics, or the visible URL;
- wording that distinguishes payment processing from reservation
  confirmation.

The page may say that payment is processing or that the reservation is not yet
confirmed. It may not claim success from a query parameter, Session completion,
or browser arrival.

## 9. Package persistence and privacy

The first Stripe package owns no database table and no migration. Existing
Payments provider references plus the shared durable inbox/outbox are
sufficient. A future Stripe-specific table requires a concrete replay,
retention, or legal-evidence need and its own immutable package migration; it
must not be introduced merely to mirror Stripe.

The payment-required Booking flow participates in the existing Booking and
Payments privacy fences. Restriction/anonymization cannot overtake an
authorized provider call or processing durable job. Legal settlement/refund
evidence may be retained only under the controller's configured legal basis;
raw provider data is not retained as a shortcut.

Payments' registered privacy participant currently fails closed while its
installation-owned identity bridge and retention policy remain incomplete.
The fences above are required invariants, not proof of complete composed
export, restriction, anonymization or legal-hold support.

## 10. Installation profile and configuration

The provider-neutral `crm-consent-booking-payments` profile remains
provider-neutral, with public Booking routes but no provider ingress or public
payment routes. Like every generated installation that uses
the current Booking package, it adopts Booking v15 so its declared migration
ledger matches the package schema; that does not register a collection
provider or expose a payment route. Stripe is selected only through a separate
whole-installation overlay, for example:

```text
crm-consent-booking-payments-stripe-checkout
```

That overlay owns:

- the package dependency and exact version-2 collection-capability
  registration;
- the generated schema composition, including the same provider-neutral
  Booking v15 adoption as other Booking profiles;
- test/live mode, restricted secret key, endpoint secret ring, API version,
  canonical return origins, payment-hold duration, body limit, and worker
  configuration;
- guarded payment-start, signed webhook, and provisional return routes;
- merged Booking communication/provisioning and Payments reconciliation
  workers;
- redacted readiness/health output.

The paid overlay must not inherit or expose the legacy no-payment
`?/submit` action. Its booking page may mount only the offer, policy-selected
confirmation, payment-details preparation, and payment-start operations. A
crafted request to a wrong or obsolete action must fail before CRM, Consent,
Booking, Payments, durable-work, or provider state changes. The ordinary
confirmation coordinator independently re-resolves the immutable Booking
policy and accepts only `nextAction = confirm`; route choice alone is never
authorization.

Health may expose fixed mode, configuration validity, worker availability, and
bounded queue state. It must not expose keys, account IDs, provider object IDs,
URLs, payloads, customer data, or exception details.

The first generated profile is test-mode capable. Live-mode activation remains
an explicit installation/deployment decision after controller, counsel, tax,
refund, privacy, and operational runbook approval.

## 11. Acceptance gates

The package, generated profile, and database-runtime slice is implemented.
Its release evidence is:

```text
pnpm starter:verify:crm-consent-booking-payments-stripe-checkout
MIGRATION_TEST_DATABASE_URL=<url> pnpm stripe-checkout:verify:runtime
```

The packed gate exercises the generated application over HTTP, but it is not
a browser visual test. The following remain the complete acceptance set:

- Current Booking chain through v14: exact fresh, upgrade, adoption, drift, guarded rollback, and
  post-rollback verification on MariaDB 11.8 and MySQL 8.4;
- state-machine unit/property tests for atomic transition, exact replay,
  expiry, revocation, privacy, lock order, and late settlement;
- adapter tests for exact configuration, Session request/response validation,
  idempotent crash-window recovery, and no forbidden persistence;
- raw-body signature, size, timestamp, secret rotation, mode, malformed event,
  unknown event, collision, duplicate, and out-of-order tests;
- real dual-engine ingress -> durable inbox/outbox -> Payments -> Booking
  settlement and late-reconciliation verification;
- packed generated-profile install, generation-twice/no-drift, exact migration
  adoption, tests, build, health, private-boundary, and absence of provider
  ingress/payment routes in every provider-neutral profile;
- negative HTTP proof that the paid profile has no legacy no-payment submit
  action and that a crafted request changes no CRM, Consent, Booking, or
  reservation state;
- browser checks for 303 redirect, provisional return/cancel wording,
  `no-store`, `noindex`, narrow/mobile layout, keyboard use, focus, and an
  inability to confirm from a return URL;
- warning-free repository checks, complete focused and full tests, changesets,
  release-train verification, and ledger update.

The first six non-browser lanes above pass in test mode on the current source,
including MariaDB 11.8 and MySQL 8.4 execution. Browser visual/mobile evidence,
live Stripe credentials and deployment, publication, and controller-approved
payment/legal policy remain explicit later gates.

## 12. Official provider references

- [Stripe API versioning](https://docs.stripe.com/api/versioning?lang=node)
- [stripe-node releases](https://github.com/stripe/stripe-node/releases)
- [Create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create)
- [Checkout Session object](https://docs.stripe.com/api/checkout/sessions/object)
- [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment?payment-ui=stripe-hosted)
- [Stripe webhooks](https://docs.stripe.com/webhooks?lang=node)
- [Webhook signature verification](https://docs.stripe.com/webhooks/signature?lang=node)
- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Stripe metadata](https://docs.stripe.com/metadata)
- [Currencies and minor units](https://docs.stripe.com/currencies)
- [API keys and modes](https://docs.stripe.com/keys)
