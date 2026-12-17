---
'@carlinacms/sveltekit': minor
'@carlinacms/module-news': minor
'@carlinacms/module-crm': patch
'@carlinacms/module-documentation': patch
'@carlinacms/module-people': patch
---

Mark only conflicts that can clear as retryable, and close page address and
scheduling gaps left by the page model work.

MCP errors now say `retryable: true` for a conflict (409) only when the target
changed after it was read, that is when the code ends in `changed` or
`changed_elsewhere`; reading again and resending can then succeed. Refusals
such as `redirects.source_live_page`, `redirects.source_exists`,
`page.slug_taken`, `idempotency_conflict` or a module's bare `conflict` are
no longer marked retryable, so an agent that follows the hint stops instead
of repeating the call. Booking, Calendar, Consent and Payments still answer a
stale version and a refused state alike with a bare `conflict`, and CRM's
directory with `crm.record_conflict`; neither is retryable now, and the agent instructions say to read the target again and resend
only if its version moved. Rate limits and server failures stay retryable,
and `idempotency_busy` is resent with the same idempotency key, so it returns
the first call's answer instead of running the operation twice; a
disabled workflow and a coded `…database_not_configured` answer do not. Every MCP tool now passes
the service's code on, whether the result carries it at the top or in its
details, and services that answered a stale write without a code now give
one (`page.changed_elsewhere`, `media.changed_elsewhere`,
`site.configuration_changed_elsewhere`, the `record.*` codes of the
collection store, `documentation.*`, `crm.*` and News codes). The agent
instructions and `docs/agent-access.md` describe the hint.

Publishing or scheduling a page whose address an active redirect leaves from
is refused with `page.slug_redirected` among the publication issues, and a
schedule that comes due after such a redirect was added waits with the
reason instead of publishing a page nobody could reach. Publication, by hand
or on schedule, locks the redirect table as the redirect writers do, after
its page rows, so a redirect added at the same moment is either found or
waits for the publication and is then refused. Redirect sources are
read as routing reads them: a trailing slash or a percent-encoded spelling of
a live page's address is refused as a redirect source, and finds the redirect
when a page is created, translated, moved or published. A page address equal
to a collection's route segment is refused on creation, translation and
address change with `page.slug_collection_route`, translated in every
interface language.

A single-page save of a translation now recomputes its `outdated` status from
its units, as a paired save does, so it clears once the outdated units are
brought up to date instead of waiting for a change to structured content.
A source change that touches no translatable unit (only shared values) no
longer holds a translation outdated once it is saved again.

News article scheduling and cancellation take the expected `scheduleVersion`,
as pages do, and refuse a stale one with `page.schedule_changed_elsewhere`;
cancelling when nothing is pending is refused with `page.not_scheduled`, as
for pages. `news.article.list` and the News screen report the version. Sites and agents that
schedule articles through REST or MCP must send it.

Durable work handlers receive the worker's abort signal, so a long handler can
stop when the process shuts down. A job abandoned because of it returns to the
queue without counting the attempt, even if its lease ran out meanwhile; a
handler's permanent failure still stands. The context's `signal` is optional in
the type, so code that calls a handler directly need not pass one.

Migration: None.
