# Contact module

Contact is the reusable route-level form module for the CMS extraction. It
owns localized public contact fields, form copy, validation, spam controls,
mail-request construction, and ContactPage structured-data decoration. A site
selects it explicitly, supplies a mail adapter and fallback content, and mounts
the action and components in visible SvelteKit route code.

## Ownership

The module lives in `packages/modules/contact` and is consumed as
`@carlinacms/module-contact`. It owns:

- the `contact` module and content-type definitions;
- the `contact.presentation` settings namespace and validation limits;
- Contact interface messages and locale-readiness coverage;
- form parsing, honeypot and completion-time checks, rate limiting, and
  protocol-neutral mail requests;
- the public Contact section and form components;
- page structured-data decoration, organization-profile projection, route
  data, and agent guidance.

Core owns only neutral contracts: `MailDeliveryAdapter`, application-runtime
hooks, registered settings and messages, and generic structured-data fields.
The module has no installation seed, identity, recipient, URL, or styling dependency.

## Selecting Contact in an application

Selection has three explicit parts:

1. Add `contactCmsModule` to the application `CmsRegistry`.
2. Add `createContactApplicationRuntime(...)` to the application runtime.
   Supply optional settings/message fallbacks and an editor settings URL.
3. Create a site action with `createContactRouteAction(...)`, configure its
   `MailDeliveryAdapter`, locale/settings/message readers and recipient policy,
   then mount it in the desired SvelteKit route.

The site also chooses where to render `ContactSection`, in its own page-route
component; generic page renderers do not branch on the `contact` page kind.

## Mail delivery

`MailDeliveryAdapter` accepts a recipient, reply-to address, subject and plain
text body. The Contact module constructs that request but does not import
SMTP, environment variables or a provider SDK.

An installation configures the SMTP adapter in its own mail
configuration. `CONTACT_TO` remains a deployment-level
recipient override; otherwise delivery uses the localized public contact
email. A future application may supply a transactional-email adapter without
changing Contact.

### Public-protocol compatibility status

The current Contact action predates the platform public-protocol and durable
work foundation. It retains a process-local limiter and performs mail delivery
in the request path; it does not yet use the canonical guard, atomic public
idempotency, redacted operation audit, or durable outbox. This is documented
compatibility debt, not the reference architecture for a new anonymous form.

Existing installations may retain the action until a separately tested
compatibility migration is scheduled. New public forms must use a registered
public-protocol operation and the server guard. Contact must migrate to that
path, shared abuse storage, and durable mail dispatch before it is advertised
as the standard implementation of the new contract. Form values must never be
copied into generic audit payloads.

## Settings and messages

Contact settings remain physically compatible with the flat
`site_settings.payload` column. `contactSettingsNamespace` establishes their
logical owner while the site settings adapter preserves incremental migration.

Module fallback messages are unbranded. An installation supplies its direct
email wording as a site fallback, so public behaviour remains unchanged without
embedding a site address in the reusable module.

## Omitting Contact

A Contact-free application:

- leaves `contactCmsModule` out of its registry;
- omits the Contact runtime;
- does not mount the Contact action or components;
- does not compose Contact settings or message fallbacks;
- receives no ContactPage decoration, organization projection, or
  locale-readiness requirement.

`tests/fixtures/no-contact/application.ts` is the executable reference. It
composes Core, News and People without Contact. Module behavior and the
Contact-free composition are covered by
`tests/unit/contact-module.test.ts`.

## Boundary rules

- Engine code must not import `@carlinacms/module-contact`.
- Contact must not import `src/lib/site`, installation seed data, or deployment
  configuration.
- Sites own mail providers, recipient policy, route mounting, page composition
  and visual integration.
- Shared organization fields reach SEO through a neutral runtime contribution,
  not through Contact branches in the SEO engine.
- Existing form action names and fields may be preserved by the site wrapper;
  they are deployment compatibility contracts.
