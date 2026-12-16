---
'@carlinacms/sveltekit': minor
'@carlinacms/agent': minor
---

Revoking an OAuth grant now ends its access at once. Access tokens are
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
