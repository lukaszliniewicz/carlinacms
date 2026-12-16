import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

type Runner = (options: { readonly signal: AbortSignal }) => Promise<void>;
type RunnerMock = ReturnType<typeof vi.fn<Runner>>;

type DurableHandlers = Readonly<Record<string, () => Promise<undefined>>>;
type DurableWorkerOptions = {
  readonly handlers: DurableHandlers;
  readonly signal: AbortSignal;
};

const {
  mediaRun,
  publicationRun,
  calendarRun,
  calendarServices,
  end,
  durableHandlers,
  durableRun,
  createDurableWorker
} = vi.hoisted(() => ({
  mediaRun: vi.fn<Runner>(),
  publicationRun: vi.fn<Runner>(),
  calendarRun: vi.fn<Runner>(),
  calendarServices: vi.fn<(handle: unknown) => unknown>(),
  end: vi.fn<() => Promise<void>>(),
  durableHandlers: vi.fn<() => DurableHandlers>(),
  durableRun: vi.fn<() => Promise<void>>(),
  createDurableWorker:
    vi.fn<
      (options: DurableWorkerOptions) => { readonly run: () => Promise<void> }
    >()
}));

vi.mock('dotenv/config', () => ({}));
vi.mock('@carlinacms/sveltekit/server/db', () => ({ pool: { end } }));
vi.mock('@carlinacms/media/server/worker', () => ({
  runMediaWorker: mediaRun
}));
vi.mock('@carlinacms/sveltekit/server/page-publication-worker', () => ({
  runPagePublicationWorker: publicationRun
}));
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/application',
  () => ({})
);
vi.mock('../../apps/reference-site/src/lib/site/application', () => ({}));
vi.mock('@carlinacms/sveltekit/server/durable-work', () => ({
  enqueueDurableWork: vi.fn(),
  createDurableWorkWorker: createDurableWorker
}));
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/durable-work',
  () => ({ selectedDurableWorkHandlers: durableHandlers })
);

type SignalName = 'SIGINT' | 'SIGTERM';
type Entrypoint = {
  readonly name: string;
  readonly load: () => Promise<unknown>;
  readonly run: RunnerMock;
  readonly runtimeMessage: string;
  readonly cleanupMessage: string;
};

const mediaEntrypoints: readonly Entrypoint[] = [
  {
    name: 'starter media worker',
    load: () =>
      import('../../packages/cms-cli/template/site/scripts/media-worker'),
    run: mediaRun,
    runtimeMessage: 'Media worker stopped because its runtime is unavailable.',
    cleanupMessage: 'Media worker database cleanup failed.'
  },
  {
    name: 'reference media worker',
    load: () => import('../../apps/reference-site/scripts/media-worker'),
    run: mediaRun,
    runtimeMessage: 'Media worker stopped because its runtime is unavailable.',
    cleanupMessage: 'Media worker database cleanup failed.'
  },
  {
    name: 'starter page publication worker',
    load: () =>
      import('../../packages/cms-cli/template/site/scripts/publication-worker'),
    run: publicationRun,
    runtimeMessage:
      'Page publication worker stopped because its runtime is unavailable.',
    cleanupMessage: 'Page publication worker database cleanup failed.'
  },
  {
    name: 'reference page publication worker',
    load: () => import('../../apps/reference-site/scripts/publication-worker'),
    run: publicationRun,
    runtimeMessage:
      'Page publication worker stopped because its runtime is unavailable.',
    cleanupMessage: 'Page publication worker database cleanup failed.'
  }
];

// Feature files are partial overlays whose relative imports reach base
// starter files, and the assembled static types are verified by the packed
// consumer. The lifecycle test copies the real entry point beside stubs of
// those base files in an ignored workspace folder, where the repository's
// packages still resolve, and mocks the stubs.
const featureEntrypointPath = new URL(
  [
    '../../packages/cms-cli/template/recipes/',
    'calendar/files/scripts/calendar-channel-scheduler.ts'
  ].join(''),
  import.meta.url
).pathname;
const calendarHandle = Object.freeze({ id: 'calendar' });

const previousExitCode = process.exitCode;
let signalHandlers: Partial<Record<SignalName, () => void>>;

function installProcessSpies(): void {
  signalHandlers = {};
  process.exitCode = previousExitCode;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'once').mockImplementation((event, listener) => {
    if (event === 'SIGINT' || event === 'SIGTERM') {
      signalHandlers[event] = listener as () => void;
    }
    return process;
  });
  vi.spyOn(process, 'removeListener');
}

function expectBothListenersRemoved(): void {
  expect(process.removeListener).toHaveBeenCalledWith(
    'SIGINT',
    signalHandlers.SIGINT
  );
  expect(process.removeListener).toHaveBeenCalledWith(
    'SIGTERM',
    signalHandlers.SIGTERM
  );
}

describe.each(mediaEntrypoints)('$name resource lifecycle', (entrypoint) => {
  beforeEach(() => {
    vi.resetModules();
    entrypoint.run.mockReset().mockResolvedValue(undefined);
    end.mockReset().mockResolvedValue(undefined);
    installProcessSpies();
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
  });

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'aborts on %s and waits for the active run before closing the pool',
    async (signalName) => {
      const order: string[] = [];
      let finish: (() => void) | undefined;
      entrypoint.run.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = () => {
              order.push('run settled');
              resolve();
            };
          })
      );
      end.mockImplementation(async () => {
        order.push('pool closed');
      });

      const invocation = entrypoint.load();
      await vi.waitFor(() => expect(entrypoint.run).toHaveBeenCalledOnce(), {
        timeout: workerImportTimeout
      });
      const stop = signalHandlers[signalName];
      expect(stop).toBeTypeOf('function');
      stop?.();
      expect(entrypoint.run.mock.calls[0]?.[0].signal.aborted).toBe(true);
      expect(end).not.toHaveBeenCalled();

      finish?.();
      await invocation;

      expect(order).toEqual(['run settled', 'pool closed']);
      expect(end).toHaveBeenCalledOnce();
      expectBothListenersRemoved();
    }
  );

  it('catches worker failure with a safe message and closes the pool', async () => {
    entrypoint.run.mockRejectedValue(new Error('private worker details'));

    await entrypoint.load();

    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(entrypoint.runtimeMessage);
    expect(process.exitCode).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });

  it('reports pool cleanup failure safely and still removes both listeners', async () => {
    end.mockRejectedValue(new Error('private database details'));

    await entrypoint.load();

    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(entrypoint.cleanupMessage);
    expect(process.exitCode).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });
});

// Loading a worker imports its module graph, which takes longer than
// vi.waitFor's one-second default on a busy machine.
const workerImportTimeout = 10_000;

describe('starter durable work worker resource lifecycle', () => {
  const loadWorker = () =>
    import('../../packages/cms-cli/template/site/scripts/durable-work-worker');
  const handlers: DurableHandlers = Object.freeze({
    'site-test:deliver': async () => undefined
  });

  beforeEach(() => {
    vi.resetModules();
    durableHandlers.mockReset().mockReturnValue(handlers);
    durableRun.mockReset().mockResolvedValue(undefined);
    createDurableWorker.mockReset().mockReturnValue({ run: durableRun });
    end.mockReset().mockResolvedValue(undefined);
    installProcessSpies();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
  });

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'runs the selected handlers, aborts on %s and waits before closing the pool',
    async (signalName) => {
      const order: string[] = [];
      let finish: (() => void) | undefined;
      durableRun.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = () => {
              order.push('run settled');
              resolve();
            };
          })
      );
      end.mockImplementation(async () => {
        order.push('pool closed');
      });

      const invocation = loadWorker();
      await vi.waitFor(() => expect(durableRun).toHaveBeenCalledOnce(), {
        timeout: workerImportTimeout
      });
      expect(createDurableWorker).toHaveBeenCalledOnce();
      expect(createDurableWorker.mock.calls[0]?.[0].handlers).toBe(handlers);
      const stop = signalHandlers[signalName];
      expect(stop).toBeTypeOf('function');
      stop?.();
      expect(createDurableWorker.mock.calls[0]?.[0].signal.aborted).toBe(true);
      expect(end).not.toHaveBeenCalled();

      finish?.();
      await invocation;

      expect(order).toEqual(['run settled', 'pool closed']);
      expect(end).toHaveBeenCalledOnce();
      expectBothListenersRemoved();
    }
  );

  it('stops at once when no selected contribution adds durable work', async () => {
    durableHandlers.mockReturnValue(Object.freeze({}));

    await loadWorker();

    expect(createDurableWorker).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(
      'No selected contribution adds durable work, so the worker has nothing to run.'
    );
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(previousExitCode);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });

  it.each([
    {
      failure: 'handler collection',
      arrange: () =>
        durableHandlers.mockImplementation(() => {
          throw new Error('private configuration details');
        })
    },
    {
      failure: 'worker',
      arrange: () =>
        durableRun.mockRejectedValue(new Error('private worker details'))
    }
  ])(
    'reports a $failure failure safely and closes the pool',
    async ({ arrange }) => {
      arrange();

      await loadWorker();

      expect(console.error).toHaveBeenCalledOnce();
      expect(console.error).toHaveBeenCalledWith(
        'Durable work worker stopped because its runtime is unavailable.'
      );
      expect(process.exitCode).toBe(1);
      expect(end).toHaveBeenCalledOnce();
      expectBothListenersRemoved();
    }
  );

  it('reports pool cleanup failure safely and still removes both listeners', async () => {
    end.mockRejectedValue(new Error('private database details'));

    await loadWorker();

    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      'Durable work worker database cleanup failed.'
    );
    expect(process.exitCode).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });
});

describe('generated calendar scheduler CLI resource lifecycle', () => {
  let siteRoot = '';
  const entrypoint = () =>
    path.join(siteRoot, 'scripts/calendar-channel-scheduler.ts');
  const loadCalendarEntrypoint = () =>
    vi.importActual<Record<string, never>>(entrypoint());

  beforeAll(async () => {
    const workspace = new URL('../../.temp/', import.meta.url).pathname;
    await mkdir(workspace, { recursive: true });
    siteRoot = await mkdtemp(path.join(workspace, 'calendar-scheduler-'));
    await mkdir(path.join(siteRoot, 'scripts'));
    await mkdir(path.join(siteRoot, 'src/lib/site/server'), {
      recursive: true
    });
    await cp(featureEntrypointPath, entrypoint());
    for (const stub of [
      'src/lib/site/application.ts',
      'src/lib/site/server/composition.ts',
      'src/lib/site/server/selected-contributions.ts'
    ]) {
      await writeFile(path.join(siteRoot, stub), 'export {};\n');
    }
  });

  afterAll(async () => {
    if (siteRoot) await rm(siteRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    vi.resetModules();
    vi.doMock(path.join(siteRoot, 'src/lib/site/application.ts'), () => ({}));
    vi.doMock(
      path.join(siteRoot, 'src/lib/site/server/composition.ts'),
      () => ({
        siteComposition: { services: calendarServices }
      })
    );
    vi.doMock(
      path.join(siteRoot, 'src/lib/site/server/selected-contributions.ts'),
      () => ({ calendar: calendarHandle })
    );
    calendarRun.mockReset().mockResolvedValue(undefined);
    calendarServices
      .mockReset()
      .mockReturnValue({ scheduler: { run: calendarRun } });
    end.mockReset().mockResolvedValue(undefined);
    installProcessSpies();
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
  });

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'aborts on %s and waits for the active schedule before closing the pool',
    async (signalName) => {
      const order: string[] = [];
      let finish: (() => void) | undefined;
      calendarRun.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = () => {
              order.push('schedule settled');
              resolve();
            };
          })
      );
      end.mockImplementation(async () => {
        order.push('pool closed');
      });

      const invocation = loadCalendarEntrypoint();
      await vi.waitFor(() => expect(calendarRun).toHaveBeenCalledOnce(), {
        timeout: workerImportTimeout
      });
      expect(calendarServices).toHaveBeenCalledWith(calendarHandle);
      const stop = signalHandlers[signalName];
      expect(stop).toBeTypeOf('function');
      stop?.();
      expect(calendarRun.mock.calls[0]?.[0].signal.aborted).toBe(true);
      expect(end).not.toHaveBeenCalled();

      finish?.();
      await invocation;

      expect(order).toEqual(['schedule settled', 'pool closed']);
      expect(end).toHaveBeenCalledOnce();
      expectBothListenersRemoved();
    }
  );

  it('reports runtime failure safely and closes the pool', async () => {
    calendarRun.mockRejectedValue(new Error('private scheduler details'));

    await loadCalendarEntrypoint();

    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      'Calendar channel scheduler stopped due to unavailable configuration or storage.'
    );
    expect(process.exitCode).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });

  it('reports cleanup failure safely and still removes both listeners', async () => {
    end.mockRejectedValue(new Error('private database details'));

    await loadCalendarEntrypoint();

    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      'Calendar channel scheduler database cleanup failed.'
    );
    expect(process.exitCode).toBe(1);
    expect(end).toHaveBeenCalledOnce();
    expectBothListenersRemoved();
  });
});
