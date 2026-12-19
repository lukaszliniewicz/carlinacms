---
'@carlinacms/sveltekit': patch
---

A repeat of an idempotent request can no longer perform the operation a second
time by taking the request's lock in the moment between the first request
releasing it and committing. The named lock is held on the connection that
runs the transaction until that transaction has committed or rolled back, so a
repeat that gets the lock reads the stored answer and replays it.

Named locks no longer nest. A guarded service called inside another one (the
idempotency envelope, most of the time) takes its own connection and its own
transaction, so it reads what is committed and its writes commit on their own.
Taking a lock the same call chain already holds is a programming error and is
refused at once instead of waiting on itself.

Concurrent envelopes are admitted against a process-wide limit of half the
pool, never more than one connection fewer than the pool has, so the guarded
work inside an envelope always finds a connection to take. A request that
waits fifteen seconds for a slot answers 503 `busy` with nothing saved. A lock
the operation takes inside it that stays busy answers `busy` too, and a
deadlock, lock-wait timeout or changed-record error raised inside the envelope
answers `busy` once its transaction has rolled back. A request whose own key
lock times out keeps answering `idempotency_busy`. All of them are retried
with the same idempotency key. The transaction keeps the default isolation
level, so a service that joins it is not moved to read committed.

Migration: None.
