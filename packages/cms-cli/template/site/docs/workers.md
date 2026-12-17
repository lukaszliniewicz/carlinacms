# Workers

The site has three queues, all kept in the database:

| Queue          | What it does                                                                                                   | Script                     |
| -------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `media`        | Makes the responsive derivatives of uploaded images                                                            | `pnpm media:worker`        |
| `publication`  | Publishes pages a publisher scheduled, when they fall due                                                      | `pnpm publication:worker`  |
| `durable-work` | Runs the durable work the selected modules add, such as booking mail; with no such module it has nothing to do | `pnpm durable-work:worker` |

A module with queues of its own adds them to `src/lib/site/server/workers.ts`
too. News, for example, publishes scheduled articles with its own worker:

```ts
async news(signal) {
  const { runNewsPublicationWorker } = await import(
    '@carlinacms/module-news/server/publication-worker'
  );
  await runNewsPublicationWorker({
    signal,
    closePool: false,
    once: false,
    runtime: 'inline'
  });
}
```

The Calendar recipe's `pnpm calendar:scheduler` is not a queue of this kind
and always runs as its own process.

## Two modes

`src/lib/site/server/workers.ts` sets the mode.

- **`separate`** runs each queue as its own supervised process beside the web
  process: a systemd unit, a container or a process manager entry per script.
  Several copies of a worker may run, on several hosts.
- **`inline`** runs every queue inside the web process, so the site is one
  process and a database. `carlinacms create --preset card` chooses it.

`CARLINACMS_WORKERS=inline` or `CARLINACMS_WORKERS=separate` in the
environment overrides the file, so an operator can switch at deploy time.
Inline workers start with the web server (under `pnpm dev`, with the first
request) and need `DATABASE_URL`; without a database they do not start. The log names the queues that run inline. The
worker scripts work in both modes.

## Limits of inline mode

**One instance, always on.** Inline mode suits a site that one web process
serves, and a process that keeps running: on a host that stops an idle
process (scale to zero, or the Node adapter's `IDLE_TIMEOUT`), the queues
stop with it, and a scheduled page waits for the next visitor to wake the
site. Two processes in inline mode, or an inline site whose old worker
processes still run, do not corrupt anything: every queue claims a job under
a lease before it works on it, so a page is published once and a derivative
is made once. Durable work is retried after a lost lease, so its handlers must
tolerate running twice, as they must with separate workers (a job lost on its
last permitted attempt is dead-lettered instead, as below). Several processes
do repeat the polling and spread derivative work across each other. Before
running a second instance, switch to `separate` and run the worker scripts
once.

**Shutdown and jobs in hand.** On `SIGTERM` or `SIGINT` the Node adapter first
waits for open requests, up to `SHUTDOWN_TIMEOUT` (30 seconds by default).
Then the workers stop claiming and finish the job in hand: a scheduled
publication is one short transaction; a media job is handed back to the queue
between two derivatives, without counting the attempt, and starts again on
the next start; durable work finishes its current handler. The database pool
closes once they have finished. A job still running after 25 seconds
(`shutdownTimeoutMs` in `workers.ts`) is named in the log, and the pool waits
for it, so the process manager's stop timeout is the limit: give it room for
both waits, for example `TimeoutStopSec=90` in systemd or
`stop_grace_period: 90s` in Compose. A process killed before then loses
no queued work either: its job stays claimed until the lease expires and is
then retried, except a durable or media job that was on its last permitted
attempt, which is dead-lettered or marked failed instead and needs an
operator to requeue it. The publication and media leases are 15 minutes and the durable
work lease is one minute, so a crash can delay a scheduled publication by up
to 15 minutes.

**Restarts.** Queues live in the database, so a restart or deploy loses no
queued job. A queue that fails, for example while the database is unreachable,
restarts after a delay that doubles from one second to one minute; the web
process keeps serving. A failed job follows its queue's own retry rules, as
it would in a separate worker.

**Memory and CPU.** Derivatives are the expensive part. The media queue works
on one image at a time and on one derivative at a time, but decoding an image
holds it in memory uncompressed (a 24-megapixel photo takes about 100 MB) and
AVIF and WebP encoding keep CPU cores busy for seconds per derivative. The
work runs off Node's event loop, so pages still render, but more slowly on a
small host while an upload is processed. On a host with one or two cores, set
`VIPS_CONCURRENCY=1` to keep the image library to one thread, and allow for
the image peak in the memory limit. The other queues poll the database
(`publication` every 15 seconds, `durable-work` every second) and use
connections from the same pool as requests, so keep `DB_POOL_SIZE` at its
default of 10 or more.

## Switching

To inline mode: set `mode: 'inline'` in `workers.ts` (or
`CARLINACMS_WORKERS=inline`), and clear any `CARLINACMS_WORKERS=separate`
left in the environment, which would keep the queues out of the web process.
Deploy, check that the web process logs `Inline workers running in this
process`, and only then
stop and disable the worker units, so no queue is left without a worker.

To separate mode: set `mode: 'separate'` (or `CARLINACMS_WORKERS=separate`),
start the worker units, then deploy the web process.

Neither direction needs a migration: the queues and their tables are the
same.

Under `pnpm dev` the workers keep running across reloads of the server
hooks, so an edit to `workers.ts`, or a changed `.env`, takes effect after
the dev server restarts.
