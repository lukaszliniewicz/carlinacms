---
'@carlinacms/sveltekit': minor
'@carlinacms/module-news': minor
'@carlinacms/cli': patch
---

A page schedule now carries a version, so two publishers cannot undo each
other's schedule. Scheduling, rescheduling, cancelling, publishing by hand and
a completed scheduled publication each raise it. `page.schedule`
(`schedule_page_publication`, `PUT /api/v1/pages/{id}/publication-schedule`)
and `page.cancel-schedule` (`cancel_page_publication_schedule`, `DELETE` on the
same path) require the `scheduleVersion` the caller read from the page read
tool or the page editor, and
refuse a stale one with 409 `page.schedule_changed_elsewhere`, whose details
carry `currentScheduleVersion`. A page that was never scheduled has version 0.
Scheduling stays publisher work.

The publication worker checks translation review again when a translation's
schedule falls due, under the site's policy at that moment and the
acknowledgement the publisher gave when scheduling. Units reviewed when the
page was scheduled count as outdated if their source has changed since. A
translation the policy now blocks is not published: the schedule records the
reason and the worker retries it after its lease, so a publisher can resolve
the review or cancel. A published translation records the source revision it
was checked against. Schedules made before this release read as acknowledged,
since they passed review when they were scheduled.

Publication workers record a heartbeat in `worker_heartbeats` on every poll,
naming their queue, worker and whether they run inline or as a process. The
maintenance status (`get_maintenance_status`, the admin dashboard) reports
`workers.publication.running` and every queue's last heartbeat, and raises an
issue when schedules are pending and no publication worker has polled for two
minutes. Inline sites can pass `runtime: 'inline'` in
`src/lib/site/server/workers.ts`, as newly generated sites do.

The News worker is now the core publication worker scoped to articles, with
News audit naming and lifecycle hooks. It shares the core claim, so a
rescheduled article is never published at its old time, and it refreshes
media usages when it publishes. Archiving an article locks its pages before
its schedules, as the worker does, and cancels only pending schedules. `runNewsPublicationWorker` and
`runNewsPublicationCycle` keep their names; the options are the core
worker's without its scope.

Migration: apply `@carlinacms/sveltekit:0009` to move the SvelteKit schema
from version 9 to 10; it adds `version` and `review_acknowledged` to
`page_publication_schedules` and creates `worker_heartbeats`. A site-history
installation generates the same columns and table from its Drizzle schema
(`drizzle-kit generate`), applies its own migration, and adds
`@carlinacms/sveltekit:0009` to `adoptedMigrations` in
`carlinacms.schema.json` with schema version 10 there and in `package.json`.
Rollback drops the counters and heartbeats, which earlier packages do not
read. Deploy the web process and every worker from the same release: a process
from an earlier release that is still running changes schedules without
raising their version, so the check cannot see its changes. API and MCP clients that schedule or cancel pages must send
`scheduleVersion`. Scheduling transactions run at `READ COMMITTED`, so a database
server with binary logging must not force `binlog_format=STATEMENT`.
