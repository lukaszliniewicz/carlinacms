---
'@carlinacms/sveltekit': minor
'@carlinacms/media': patch
'@carlinacms/module-news': patch
'@carlinacms/cli': minor
---

A site served by one instance can run its queues inside the web process.

A site lists its queues (media derivatives, scheduled page publication,
durable work, and any a module adds, such as News's article worker) in
`src/lib/site/server/workers.ts` with `configureSiteWorkers` from
`@carlinacms/sveltekit/server/site-workers`, and sets `mode: 'inline'` or
`mode: 'separate'`. In inline mode `createSiteHandle` starts every queue in
the web process, restarts one that fails with a growing delay, and on
`sveltekit:shutdown` stops claiming, waits for the jobs in hand (naming any
still running after `shutdownTimeoutMs`, 25 seconds) and then closes the
database pool. While inline workers run, the publication workers leave the
pool open even without `closePool: false`. Worker
scripts that import the site's application never start them.
`CARLINACMS_WORKERS=inline|separate` overrides the declared mode at deploy
time. `carlinacms create --preset card` writes inline mode; every other
creation writes separate mode, so the worker processes run as before. The
generated `docs/workers.md` states the limits: one instance, shutdown and
leases, always-on hosts, derivative memory and CPU, and restarts.

The media worker now hands a job back to the queue when it is stopped
between two derivatives, without counting the attempt, instead of leaving it
leased for 15 minutes. `runNewsPublicationWorker` accepts `closePool: false`.

Existing sites keep separate mode and need no change. To switch a
single-instance site to inline mode, copy `src/lib/site/server/workers.ts`
from the starter (add the News queue if News is selected), import it from
`src/lib/site/application.ts`, set `mode: 'inline'` or
`CARLINACMS_WORKERS=inline`, deploy, and then stop and disable the worker
units. To switch back, set `separate`, start the worker units and deploy.

Migration: None.
