import { databaseConfigured } from '@carlinacms/sveltekit/server/db';

/**
 * Where a site's queues run. `separate`: each queue is its own supervised
 * process (`pnpm media:worker`, `pnpm publication:worker` and so on).
 * `inline`: the web process runs them all, which suits a site served by one
 * instance. A generated site's `docs/workers.md` lists the limits.
 */
export type SiteWorkerMode = 'inline' | 'separate';

/**
 * Runs one queue until `signal` aborts, then resolves once the job in hand
 * has settled. It must not close the database pool: in inline mode the web
 * process still needs it. Resolving before the signal aborts means the queue
 * has nothing to do in this site; it is not restarted.
 */
export type SiteWorkerQueue = (signal: AbortSignal) => Promise<unknown>;

export interface SiteWorkersDeclaration {
  /** The mode this site runs in unless `CARLINACMS_WORKERS` says otherwise. */
  readonly mode: SiteWorkerMode;
  /** Every queue the site runs, by a short name used in log lines. */
  readonly queues: Readonly<Record<string, SiteWorkerQueue>>;
  /**
   * After this long a stop logs the queues still finishing their jobs. The
   * database pool stays open until they finish; the process manager's stop
   * timeout is the backstop. Default 25 seconds.
   */
  readonly shutdownTimeoutMs?: number;
}

export interface InlineWorkerLog {
  info(message: string): void;
  error(message: string): void;
}

export interface InlineWorkerSupervisorOptions {
  readonly log?: InlineWorkerLog;
  /** First restart delay after a queue fails. Doubles up to `maximumRestartDelayMs`. */
  readonly restartDelayMs?: number;
  readonly maximumRestartDelayMs?: number;
}

export interface InlineWorkerStopResult {
  /** Queues still busy when the timeout passed. */
  readonly unfinished: readonly string[];
}

export interface InlineWorkerSupervisor {
  readonly queues: readonly string[];
  /** Resolves once every queue has stopped. */
  readonly settled: Promise<void>;
  /**
   * Stops claiming work and waits for the jobs in hand, up to `timeoutMs`;
   * the result names the queues still busy then, which keep running.
   */
  stop(timeoutMs?: number): Promise<InlineWorkerStopResult>;
}

const defaultShutdownTimeoutMs = 25_000;
const queueNamePattern = /^[a-z][a-z0-9-]{0,39}$/u;
const modes: readonly SiteWorkerMode[] = ['inline', 'separate'];

const consoleLog: InlineWorkerLog = {
  info: (message) => console.log(message),
  error: (message) => console.error(message)
};

function errorMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

function wait(milliseconds: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function positiveMilliseconds(value: number | undefined, fallback: number) {
  const resolved = value ?? fallback;
  if (
    !Number.isSafeInteger(resolved) ||
    resolved <= 0 ||
    resolved > 2 ** 31 - 1
  )
    throw new Error('Worker timings must be positive whole milliseconds.');
  return resolved;
}

/** Checks a declaration once, so a mistake fails when the site loads. */
export function defineSiteWorkers(
  declaration: SiteWorkersDeclaration
): SiteWorkersDeclaration {
  if (!modes.includes(declaration.mode))
    throw new Error(
      `Site workers mode must be "inline" or "separate", not "${String(declaration.mode)}".`
    );
  for (const [name, queue] of Object.entries(declaration.queues)) {
    if (!queueNamePattern.test(name))
      throw new Error(
        `Site worker queue "${name}" needs a short lower-case name, such as "media".`
      );
    if (typeof queue !== 'function')
      throw new Error(`Site worker queue "${name}" must be a function.`);
  }
  positiveMilliseconds(declaration.shutdownTimeoutMs, defaultShutdownTimeoutMs);
  return Object.freeze({
    ...declaration,
    queues: Object.freeze({ ...declaration.queues })
  });
}

/**
 * The mode in force: `CARLINACMS_WORKERS` (`inline` or `separate`) overrides
 * the declared one, so an operator can switch without a code change, for
 * example before running a second instance.
 */
export function resolveSiteWorkerMode(
  declared: SiteWorkerMode,
  override = process.env.CARLINACMS_WORKERS
): SiteWorkerMode {
  const value = override?.trim();
  if (!value) return declared;
  if (!modes.includes(value as SiteWorkerMode))
    throw new Error(
      `CARLINACMS_WORKERS must be "inline" or "separate", not "${value}".`
    );
  return value as SiteWorkerMode;
}

/**
 * Runs every queue in this process. A queue that throws, for example while
 * the database is unreachable, is restarted after a delay that doubles up to
 * a minute; one that resolves by itself is left stopped. Nothing it does
 * rejects into the web process.
 */
export function superviseInlineWorkers(
  queues: Readonly<Record<string, SiteWorkerQueue>>,
  options: InlineWorkerSupervisorOptions = {}
): InlineWorkerSupervisor {
  const log = options.log ?? consoleLog;
  const firstDelay = positiveMilliseconds(options.restartDelayMs, 1_000);
  const maximumDelay = positiveMilliseconds(
    options.maximumRestartDelayMs,
    60_000
  );
  const controller = new AbortController();
  const { signal } = controller;
  const busy = new Set<string>();

  async function supervise(name: string, queue: SiteWorkerQueue) {
    let delay = firstDelay;
    busy.add(name);
    try {
      while (!signal.aborted) {
        const startedAt = Date.now();
        try {
          await queue(signal);
          if (!signal.aborted)
            log.info(`Inline worker "${name}" has nothing to run and stopped.`);
          return;
        } catch (cause) {
          if (signal.aborted) return;
          // A queue that ran for a while before failing starts again quickly.
          if (Date.now() - startedAt > maximumDelay) delay = firstDelay;
          log.error(
            `Inline worker "${name}" stopped: ${errorMessage(cause)} It restarts in ${Math.round(delay / 1000)} s.`
          );
          await wait(delay, signal);
          delay = Math.min(delay * 2, maximumDelay);
        }
      }
    } finally {
      busy.delete(name);
    }
  }

  const running = Object.entries(queues).map(([name, queue]) =>
    supervise(name, queue)
  );
  const settled = Promise.all(running).then(() => undefined);

  return Object.freeze({
    queues: Object.freeze(Object.keys(queues)),
    settled,
    async stop(timeoutMs = defaultShutdownTimeoutMs) {
      controller.abort();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
        // A stop must never be what keeps a stopping process alive.
        timer.unref?.();
      });
      const outcome = await Promise.race([settled, timedOut]);
      clearTimeout(timer);
      return Object.freeze({
        unfinished: outcome === 'timeout' ? Object.freeze([...busy]) : []
      });
    }
  });
}

// One registration and one running set per process, kept on globalThis so a
// second copy of this module (Vite reloading hooks in development) finds the
// workers the first copy started instead of starting them again.
const stateKey = Symbol.for('carlinacms.site-workers');

interface SiteWorkersState {
  declaration?: SiteWorkersDeclaration;
  supervisor?: InlineWorkerSupervisor;
  stopping?: Promise<InlineWorkerStopResult>;
}

function state(): SiteWorkersState {
  const holder = globalThis as typeof globalThis & {
    [stateKey]?: SiteWorkersState;
  };
  holder[stateKey] ??= {};
  return holder[stateKey];
}

/**
 * Registers the site's queues. The site's application module calls this, so
 * worker scripts and tests that import it register too, but only
 * `createSiteHandle`, which runs in the web process, starts inline workers.
 */
export function configureSiteWorkers(
  declaration: SiteWorkersDeclaration
): SiteWorkersDeclaration {
  const defined = defineSiteWorkers(declaration);
  state().declaration = defined;
  return defined;
}

/** The registered declaration, if the site registered one. */
export function configuredSiteWorkers(): SiteWorkersDeclaration | undefined {
  return state().declaration;
}

/**
 * Starts the registered queues in this process when the mode in force is
 * `inline`. Returns the queues it started, or none: separate mode, no
 * registration, no database, or already running in this process.
 */
export function startInlineWorkers(
  options: InlineWorkerSupervisorOptions & {
    readonly declaration?: SiteWorkersDeclaration;
  } = {}
): readonly string[] {
  const current = state();
  const declaration = options.declaration ?? current.declaration;
  const mode = resolveSiteWorkerMode(declaration?.mode ?? 'separate');
  if (mode !== 'inline' || current.supervisor || current.stopping) return [];
  const log = options.log ?? consoleLog;
  if (!declaration || Object.keys(declaration.queues).length === 0) {
    log.error(
      'CARLINACMS_WORKERS is "inline", but the site registers no queues; nothing runs inline.'
    );
    return [];
  }
  if (!databaseConfigured) {
    log.info('Inline workers are off: DATABASE_URL is not set.');
    return [];
  }
  current.supervisor = superviseInlineWorkers(declaration.queues, {
    ...options,
    log
  });
  log.info(
    `Inline workers running in this process: ${current.supervisor.queues.join(', ')}.`
  );
  return current.supervisor.queues;
}

/**
 * Stops the inline workers this process started and waits for the jobs in
 * hand, up to the declared timeout. Returns undefined when none run, so a
 * caller can close the pool at once.
 */
export function stopInlineWorkers(
  timeoutMs?: number
): Promise<InlineWorkerStopResult> | undefined {
  const current = state();
  if (current.stopping) return current.stopping;
  const supervisor = current.supervisor;
  if (!supervisor) return undefined;
  const limit =
    timeoutMs ??
    current.declaration?.shutdownTimeoutMs ??
    defaultShutdownTimeoutMs;
  const stopping = supervisor.stop(limit);
  current.stopping = stopping;
  // The registration stays until the last job finishes, so a queue still
  // running keeps the pool open (see inlineWorkersActive).
  void supervisor.settled.then(() => {
    if (current.supervisor === supervisor) current.supervisor = undefined;
    if (current.stopping === stopping) current.stopping = undefined;
  });
  return stopping;
}

/** Resolves when the inline workers this process started have all stopped. */
export function inlineWorkersSettled(): Promise<void> {
  return state().supervisor?.settled ?? Promise.resolve();
}

/**
 * Whether this process runs inline workers. A worker that would close the
 * database pool when it stops leaves it open then: the web process owns it.
 */
export function inlineWorkersActive(): boolean {
  return Boolean(state().supervisor);
}
