import { describe, expect, it, vi } from 'vitest';
import {
  defineCapability,
  defineCapabilityCollection,
  defineCapabilityRequirement,
  type CapabilityRequirement
} from '@carlinacms/core/capabilities';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { CapabilityProvider } from '@carlinacms/sveltekit/server/capabilities';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import {
  composeSite,
  defineContribution,
  entry,
  provide,
  type CompositionEnvironment,
  type ContributionBindContext,
  type ContributionLazyContext,
  type SiteComposition,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';

interface ClockContract {
  now(): number;
}

interface MailerContract {
  send(): string;
}

interface GreeterContract {
  greet(name: string): string;
}

const clock = defineCapability<ClockContract>({
  id: 'site.clock',
  version: 1,
  description: 'Read the current time.'
});

const mailer = defineCapability<MailerContract>({
  id: 'site.mailer',
  version: 1,
  description: 'Send a rendered message.'
});

const newerMailer = defineCapability<MailerContract>({
  id: 'site.mailer',
  version: 2,
  description: 'Send a rendered message.'
});

const notes = defineCapabilityCollection<string>({
  id: 'cms.notes',
  version: 1,
  description: 'Collected notes.'
});

const newerNotes = defineCapabilityCollection<string>({
  id: 'cms.notes',
  version: 2,
  description: 'Collected notes.'
});

// The composition engine reads none of the site fields, so a single cast
// through unknown keeps the stub faithful without restating the whole shape.
const site = {
  id: 'test-site',
  name: 'Test site',
  organization: {
    name: 'Test organisation',
    countryCode: 'GB',
    logo: { path: '/logo.svg', width: 32, height: 32 },
    contactType: 'organisation'
  },
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  agent: {
    serverName: 'test-site',
    apiName: 'Test site',
    toolPrefix: 'test',
    resourceScheme: 'test',
    appPasswordHeader: 'X-Test-App-Password'
  },
  auth: { cookiePrefix: 'test', editModeCookie: 'test-edit' },
  mail: { defaultFrom: 'test@example.com' }
} as unknown as SiteDefinition;

interface ComposeOverrides {
  readonly modules?: readonly string[];
  readonly ports?: readonly CapabilityProvider[];
  readonly requires?: readonly CapabilityRequirement[];
  readonly environment?: () => CompositionEnvironment;
  readonly database?: () => unknown;
  readonly operationRegistry?: () => ServerOperationRegistry;
}

function compose(
  contributions: readonly SiteContribution<unknown, unknown>[],
  overrides: ComposeOverrides = {}
): SiteComposition {
  const modules = overrides.modules ?? [];
  return composeSite({
    site,
    registry: { hasModule: (id: string) => modules.includes(id) },
    database: overrides.database ?? (() => ({ pool: 'stub' })),
    contributions,
    ...(overrides.ports ? { ports: overrides.ports } : {}),
    ...(overrides.requires ? { requires: overrides.requires } : {}),
    ...(overrides.environment ? { environment: overrides.environment } : {}),
    ...(overrides.operationRegistry
      ? { operationRegistry: overrides.operationRegistry }
      : {})
  });
}

function idle(id: string): SiteContribution<unknown, unknown> {
  return defineContribution({ id, bind: () => ({}) });
}

function operationContext(): OperationContext {
  // The stub registry never reads its context; this keeps the call well typed.
  return {
    surface: 'admin',
    principal: {
      kind: 'staff',
      userId: 'test-user',
      isAdmin: true,
      canPublish: true,
      ipAddress: '127.0.0.1'
    }
  };
}

describe('site composition engine', () => {
  it('defines a frozen collection token that validates its definition', () => {
    expect(Object.isFrozen(notes)).toBe(true);
    expect(notes.kind).toBe('collection');
    expect(notes.id).toBe('cms.notes');
    expect(notes.version).toBe(1);

    expect(() =>
      defineCapabilityCollection({
        id: 'Cms.Notes',
        version: 1,
        description: 'Invalid identifier.'
      })
    ).toThrow('lowercase');
    expect(() =>
      defineCapabilityCollection({
        id: 'cms.notes',
        version: 0,
        description: 'Invalid version.'
      })
    ).toThrow('positive integer');
  });

  it('defines contributions, validating the id and freezing declared arrays', () => {
    const contribution = defineContribution({
      id: 'alpha',
      provides: [clock],
      adds: [notes],
      requires: [defineCapabilityRequirement(mailer, false)],
      bind: () => ({})
    });

    expect(Object.isFrozen(contribution)).toBe(true);
    expect(Object.isFrozen(contribution.provides)).toBe(true);
    expect(Object.isFrozen(contribution.adds)).toBe(true);
    expect(Object.isFrozen(contribution.requires)).toBe(true);
    expect(
      defineContribution({ id: '@carlinacms/demo', bind: () => ({}) })
    ).toBeDefined();
    expect(
      defineContribution({
        id: '@carlinacms/sveltekit/demo',
        bind: () => ({})
      })
    ).toBeDefined();

    expect(() => defineContribution({ id: 'Alpha', bind: () => ({}) })).toThrow(
      'Contribution id "Alpha" is invalid.'
    );
  });

  it('rejects a contribution listed twice', () => {
    expect(() =>
      compose([idle('alpha'), { id: 'alpha', bind: () => ({}) }])
    ).toThrow('Contribution "alpha" is listed twice.');
  });

  it('rejects a contribution for an unregistered module', () => {
    const contribution = defineContribution({
      id: 'alpha',
      moduleId: 'cms-missing',
      bind: () => ({})
    });
    expect(() => compose([contribution])).toThrow(
      'Contribution "alpha" serves module "cms-missing", which is not in the site\'s registry.'
    );
    expect(() =>
      compose([contribution], { modules: ['cms-missing'] })
    ).not.toThrow();
  });

  it('rejects a capability provided twice, including a site port', () => {
    const contribution = defineContribution({
      id: 'alpha',
      provides: [clock],
      bind: () => ({})
    });
    expect(() =>
      compose([contribution], {
        ports: [provide(clock, { now: () => 1 })]
      })
    ).toThrow(
      'Capability "site.clock" is provided by both the site and "alpha".'
    );
  });

  it('rejects a contribution that adds to and collects one collection', () => {
    const contribution = defineContribution({
      id: 'alpha',
      adds: [notes],
      collects: [notes],
      bind: () => ({})
    });
    expect(() => compose([contribution])).toThrow(
      'Contribution "alpha" both adds to and collects collection "cms.notes".'
    );
  });

  it('rejects one collection used with two versions', () => {
    const adder = defineContribution({
      id: 'alpha',
      adds: [notes],
      bind: () => ({})
    });
    const collector = defineContribution({
      id: 'beta',
      collects: [newerNotes],
      bind: () => ({})
    });
    expect(() => compose([adder, collector])).toThrow(
      'Collection "cms.notes" is used with versions 1 and 2.'
    );
  });

  it('reports an unprovided required capability with its description', () => {
    const contribution = defineContribution({
      id: 'alpha',
      requires: [defineCapabilityRequirement(mailer)],
      bind: () => ({})
    });
    expect(() => compose([contribution])).toThrow(
      'Contribution "alpha" requires capability "site.mailer" version 1 (Send a rendered message.), which no listed contribution provides.'
    );
  });

  it('reports a version mismatch for required and optional requirements', () => {
    const provider = defineContribution({
      id: 'alpha',
      provides: [newerMailer],
      bind: () => ({})
    });
    const required = defineContribution({
      id: 'beta',
      requires: [defineCapabilityRequirement(mailer)],
      bind: () => ({})
    });
    expect(() => compose([provider, required])).toThrow(
      'Contribution "beta" requires capability "site.mailer" version 1, but "alpha" provides version 2.'
    );

    const optional = defineContribution({
      id: 'gamma',
      requires: [defineCapabilityRequirement(mailer, false)],
      bind: () => ({})
    });
    expect(() => compose([provider, optional])).toThrow(
      'Contribution "gamma" requires capability "site.mailer" version 1, but "alpha" provides version 2.'
    );
  });

  it('reports an unprovided required capability declared by the site', () => {
    expect(() =>
      compose([], { requires: [defineCapabilityRequirement(mailer)] })
    ).toThrow(
      'The site requires capability "site.mailer" version 1 (Send a rendered message.), which no listed contribution provides.'
    );
  });

  it('does not configure, bind, touch the database, or read the environment at import time', () => {
    const events: string[] = [];
    const configure = vi.fn(() => {
      events.push('configure');
      return undefined;
    });
    const bind = vi.fn(() => ({ ports: [provide(clock, { now: () => 1 })] }));
    const database = vi.fn(() => ({ pool: 'stub' }));
    const environment = vi.fn(() => ({}));

    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      configure,
      bind,
      operations: () => {
        events.push('operations:alpha');
        return [{ id: 'op-alpha', handler: async () => 'alpha' }];
      },
      adminScreens: () => {
        events.push('screens:alpha');
        return [{ contribution: 'cms-content.screen-alpha' }];
      }
    });
    const beta = defineContribution({
      id: 'beta',
      bind: () => ({}),
      operations: () => {
        events.push('operations:beta');
        return [{ id: 'op-beta', handler: async () => 'beta' }];
      },
      runtimes: () => {
        events.push('runtimes:beta');
        return [{ moduleId: 'cms-content' }];
      }
    });

    const composition = compose([alpha, beta], { database, environment });

    expect(configure).not.toHaveBeenCalled();
    expect(bind).not.toHaveBeenCalled();
    expect(database).not.toHaveBeenCalled();
    expect(environment).not.toHaveBeenCalled();
    expect(events).toEqual([
      'operations:alpha',
      'screens:alpha',
      'operations:beta',
      'runtimes:beta'
    ]);
    expect(composition.operations.map((operation) => operation.id)).toEqual([
      'op-alpha',
      'op-beta'
    ]);
    expect(composition.runtimes.map((runtime) => runtime.moduleId)).toEqual([
      'cms-content'
    ]);
    expect(composition.adminScreens).toHaveLength(1);
    expect(Object.isFrozen(composition.operations)).toBe(true);
    expect(Object.isFrozen(composition.runtimes)).toBe(true);
    expect(Object.isFrozen(composition.adminScreens)).toBe(true);
  });

  it('binds a provider once on the first forwarded call and passes its configuration', () => {
    const bind = vi.fn(
      (context: ContributionBindContext<{ interval: number }>) => ({
        ports: [provide(clock, { now: () => context.configuration.interval })]
      })
    );
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      configure: () => ({ interval: 250 }),
      bind
    });

    const composition = compose([alpha]);
    const resolved = composition.container.resolve(clock);
    expect(resolved.now()).toBe(250);
    expect(resolved.now()).toBe(250);
    expect(bind).toHaveBeenCalledTimes(1);
    expect(bind.mock.calls[0][0].configuration).toEqual({ interval: 250 });
  });

  it('reads configuration for every contribution on the first bind', () => {
    const order: string[] = [];
    const alpha = defineContribution({
      id: 'alpha',
      configure: () => {
        order.push('alpha');
      },
      bind: () => ({})
    });
    const beta = defineContribution({
      id: 'beta',
      configure: () => {
        order.push('beta');
      },
      bind: () => ({})
    });

    const composition = compose([alpha, beta]);
    expect(order).toEqual([]);
    composition.services(beta);
    expect(order).toEqual(['alpha', 'beta']);
  });

  it('reports every configuration failure together and reads the environment once', () => {
    const alpha = defineContribution({
      id: 'alpha',
      configure: (): undefined => {
        throw new Error('first failure');
      },
      bind: () => ({})
    });
    const beta = defineContribution({
      id: 'beta',
      configure: (): undefined => {
        throw new Error('second failure');
      },
      bind: () => ({})
    });
    const environment = vi.fn(() => ({}));

    const composition = compose([alpha, beta], { environment });
    const readiness = composition.readiness();
    expect(readiness.ready).toBe(false);
    expect(
      readiness.configuration.map((issue) => [
        issue.contribution,
        issue.message
      ])
    ).toEqual([
      ['alpha', 'first failure'],
      ['beta', 'second failure']
    ]);

    expect(() => composition.configure()).toThrow(
      'Site configuration failed:\n- "alpha": first failure\n- "beta": second failure'
    );
    expect(() => composition.configure()).toThrow('Site configuration failed');
    expect(environment).toHaveBeenCalledTimes(1);

    // The outcome is cached, but every caller gets its own Error so a later
    // caller does not see the first caller's stack; the cached one is the cause.
    const failure = (run: () => void): Error => {
      try {
        run();
      } catch (cause) {
        if (cause instanceof Error) return cause;
      }
      throw new Error('expected a configuration failure');
    };
    const first = failure(() => composition.configure());
    const second = failure(() => composition.configure());
    expect(second).not.toBe(first);
    expect(second.message).toBe(first.message);
    expect(second.cause).toBe(first.cause);
    expect(second.cause).toBeInstanceOf(Error);
    expect((second.cause as Error).message).toContain('"alpha": first failure');
    expect(environment).toHaveBeenCalledTimes(1);
  });

  it('rejects key material repeated across domains without leaking the key', () => {
    const key = new TextEncoder().encode('super-secret-key-material');
    const alpha = defineContribution({
      id: 'alpha',
      configure: (context) => {
        context.claimKeys('session', [key]);
      },
      bind: () => ({})
    });
    const beta = defineContribution({
      id: 'beta',
      configure: (context) => {
        context.claimKeys('mail', [key]);
      },
      bind: () => ({})
    });

    const composition = compose([alpha, beta]);
    const readiness = composition.readiness();
    expect(readiness.ready).toBe(false);
    expect(readiness.configuration).toHaveLength(1);
    const issue = readiness.configuration[0];
    expect(issue.contribution).toBe('beta');
    expect(issue.message).toContain('"session"');
    expect(issue.message).toContain('"mail"');
    expect(issue.message).toContain('"alpha"');
    expect(issue.message).toContain('"beta"');
    expect(issue.message).not.toContain('super-secret-key-material');
    expect(issue.message).not.toContain(Buffer.from(key).toString('hex'));
    expect(issue.message).not.toContain(Buffer.from(key).toString('base64'));
  });

  it('reports a domain claimed twice and an invalid domain', () => {
    const alpha = defineContribution({
      id: 'alpha',
      configure: (context) => {
        context.claimKeys('session', [new Uint8Array([1])]);
      },
      bind: () => ({})
    });
    const beta = defineContribution({
      id: 'beta',
      configure: (context) => {
        context.claimKeys('session', [new Uint8Array([2])]);
      },
      bind: () => ({})
    });
    const gamma = defineContribution({
      id: 'gamma',
      configure: (context) => {
        context.claimKeys('Invalid Domain', [new Uint8Array([3])]);
      },
      bind: () => ({})
    });

    const composition = compose([alpha, beta, gamma]);
    expect(
      composition.readiness().configuration.map((issue) => issue.message)
    ).toEqual([
      'Key domain "session" is already claimed by "alpha".',
      'Key domain "Invalid Domain" is invalid.'
    ]);
  });

  it('binds only the provider whose port is called', () => {
    const first = defineCapability<{ read(): string }>({
      id: 'demo.value',
      version: 1,
      description: 'Read a value.'
    });
    const second = defineCapability<{ write(): string }>({
      id: 'demo.other',
      version: 1,
      description: 'Write a value.'
    });
    const bindSecond = vi.fn(() => ({
      ports: [provide(second, { write: () => 'beta' })]
    }));

    const alpha = defineContribution({
      id: 'alpha',
      provides: [first],
      requires: [defineCapabilityRequirement(second)],
      bind: () => ({ ports: [provide(first, { read: () => 'alpha' })] })
    });
    const beta = defineContribution({
      id: 'beta',
      provides: [second],
      requires: [defineCapabilityRequirement(first)],
      bind: bindSecond
    });

    const composition = compose([alpha, beta]);
    expect(composition.container.resolve(first).read()).toBe('alpha');
    expect(bindSecond).not.toHaveBeenCalled();
  });

  it('fails with the cycle message when a bind calls back through a port', () => {
    const ping = defineCapability<{ ping(): string }>({
      id: 'demo.ping',
      version: 1,
      description: 'Ping.'
    });
    const pong = defineCapability<{ pong(): string }>({
      id: 'demo.pong',
      version: 1,
      description: 'Pong.'
    });

    const alpha = defineContribution({
      id: 'alpha',
      provides: [ping],
      requires: [defineCapabilityRequirement(pong)],
      bind: (context) => {
        void context.port(pong).pong();
        return { ports: [provide(ping, { ping: () => 'alpha' })] };
      }
    });
    const beta = defineContribution({
      id: 'beta',
      provides: [pong],
      requires: [defineCapabilityRequirement(ping)],
      bind: (context) => {
        void context.port(ping).ping();
        return { ports: [provide(pong, { pong: () => 'beta' })] };
      }
    });

    const composition = compose([alpha, beta]);
    expect(() => composition.container.resolve(ping).ping()).toThrow(
      'Contribution "alpha" was used while it was binding: "alpha" -> "beta" -> "alpha". A bind must not call through a port or service of a contribution that is still binding.'
    );
  });

  it('rejects a bind that omits a declared port', () => {
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      bind: () => ({})
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" declares capability "site.clock" but its bind did not provide it.'
    );
  });

  it('rejects a bind that provides a capability twice', () => {
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      bind: () => ({
        ports: [
          provide(clock, { now: () => 1 }),
          provide(clock, { now: () => 2 })
        ]
      })
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" provided capability "site.clock" more than once.'
    );
  });

  it('rejects a bind that provides an undeclared capability', () => {
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({ ports: [provide(clock, { now: () => 1 })] })
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" provided capability "site.clock", which it does not declare.'
    );
  });

  it('rejects a bind that adds an undeclared collection entry', () => {
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({ entries: [entry(notes, 'note')] })
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" added an entry to collection "cms.notes", which it does not declare.'
    );
  });

  it('rejects a port of an undeclared capability', () => {
    const alpha = defineContribution({
      id: 'alpha',
      bind: (context) => {
        void context.port(clock);
        return {};
      }
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" uses capability "site.clock" without declaring it in requires.'
    );
  });

  it('throws for port and returns undefined for optionalPort when an optional capability is missing', () => {
    const eager = defineContribution({
      id: 'alpha',
      requires: [defineCapabilityRequirement(clock, false)],
      bind: (context) => {
        void context.port(clock);
        return {};
      }
    });
    expect(() => compose([eager]).services(eager)).toThrow(
      'Contribution "alpha" uses optional capability "site.clock", which no listed contribution provides; use optionalPort.'
    );

    let optional: ClockContract | undefined = { now: () => 0 };
    const tolerant = defineContribution({
      id: 'beta',
      requires: [defineCapabilityRequirement(clock, false)],
      bind: (context) => {
        optional = context.optionalPort(clock);
        return {};
      }
    });
    const composition = compose([tolerant]);
    composition.services(tolerant);
    expect(optional).toBeUndefined();
  });

  it('returns a site port as given', () => {
    const clockValue: ClockContract = { now: () => 42 };
    let seen: ClockContract | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      requires: [defineCapabilityRequirement(clock)],
      bind: (context) => {
        seen = context.port(clock);
        return {};
      }
    });
    const composition = compose([alpha], {
      ports: [provide(clock, clockValue)]
    });
    composition.services(alpha);
    expect(seen).toBe(clockValue);
  });

  it('collects entries from every adder in list order', () => {
    const alpha = defineContribution({
      id: 'alpha',
      adds: [notes],
      bind: () => ({ entries: [entry(notes, 'one')] })
    });
    const beta = defineContribution({
      id: 'beta',
      adds: [notes],
      bind: () => ({ entries: [entry(notes, 'two')] })
    });
    const gamma = defineContribution({
      id: 'gamma',
      adds: [notes],
      bind: () => ({ entries: [entry(notes, 'three')] })
    });
    let seen: readonly string[] = [];
    const consumer = defineContribution({
      id: 'delta',
      collects: [notes],
      bind: (context) => {
        seen = context.collect(notes);
        return {};
      }
    });

    const composition = compose([alpha, beta, gamma, consumer]);
    composition.services(consumer);
    expect(seen).toEqual(['one', 'two', 'three']);
    expect(Object.isFrozen(seen)).toBe(true);
    expect(composition.collect(notes)).toEqual(['one', 'two', 'three']);
    expect(Object.isFrozen(composition.collect(notes))).toBe(true);
  });

  it('rejects collect of an undeclared collection', () => {
    const alpha = defineContribution({
      id: 'alpha',
      bind: (context) => {
        void context.collect(notes);
        return {};
      }
    });
    expect(() => compose([alpha]).services(alpha)).toThrow(
      'Contribution "alpha" collects collection "cms.notes" without declaring it in collects.'
    );
  });

  it('exposes a lazy services view to operations', async () => {
    const services = {
      greeter: {
        greet(name: string): string {
          return `hello ${name}`;
        }
      }
    };
    const bind = vi.fn(() => ({ services }));
    let lazy: ContributionLazyContext<typeof services> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind,
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha]);
    if (!lazy) throw new Error('operations did not receive its context');
    const view = lazy.services as {
      greeter: GreeterContract & { then?: unknown };
    };
    expect(bind).not.toHaveBeenCalled();
    expect(view.greeter.then).toBeUndefined();
    expect(view.greeter).toBe(view.greeter);
    expect(bind).not.toHaveBeenCalled();
    expect(await Promise.resolve(view.greeter)).toBe(view.greeter);
    expect(bind).not.toHaveBeenCalled();

    const member = view.greeter;
    expect(member.greet).toBe(member.greet);
    expect(member.greet('Ada')).toBe('hello Ada');
    expect(bind).toHaveBeenCalledTimes(1);
    expect(lazy.resolve()).toBe(services);
    expect(bind).toHaveBeenCalledTimes(1);
    expect(() => (member as unknown as { missing(): void }).missing()).toThrow(
      '"missing" is not a method of service "greeter" of "alpha".'
    );
  });

  it('exposes the site operation registry without reading it while building', () => {
    const invoke = vi.fn(async () => 'result');
    // The engine never inspects registry internals; only invoke is reached.
    const registry = { invoke } as unknown as ServerOperationRegistry;
    const operationRegistry = vi.fn(() => registry);
    let lazy: ContributionLazyContext<unknown> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({}),
      adminScreens: (context) => {
        lazy = context;
        return [{ contribution: 'cms-content.screen-alpha' }];
      }
    });

    compose([alpha], { operationRegistry });
    expect(operationRegistry).not.toHaveBeenCalled();
    if (!lazy) throw new Error('adminScreens did not receive its context');
    const siteRegistry = lazy.operationRegistry;
    expect(siteRegistry.invoke).toBeInstanceOf(Function);
    expect(siteRegistry).toBe(lazy.operationRegistry);
    expect(operationRegistry).not.toHaveBeenCalled();
    expect(siteRegistry).not.toBe(registry);
  });

  it('reaches the site operation registry on the first forwarded call', async () => {
    const invoke = vi.fn(async () => 'result');
    // The engine never inspects registry internals; only invoke is reached.
    const registry = { invoke } as unknown as ServerOperationRegistry;
    const operationRegistry = vi.fn(() => registry);
    let lazy: ContributionLazyContext<unknown> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({}),
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha], { operationRegistry });
    if (!lazy) throw new Error('operations did not receive its context');
    await expect(
      lazy.operationRegistry.invoke('op-alpha', {}, operationContext())
    ).resolves.toBe('result');
    await expect(
      lazy.operationRegistry.invoke('op-alpha', {}, operationContext())
    ).resolves.toBe('result');
    expect(operationRegistry).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('reports a missing operation registry only when a call needs it', () => {
    let lazy: ContributionLazyContext<unknown> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({}),
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha]);
    if (!lazy) throw new Error('operations did not receive its context');
    const siteRegistry = lazy.operationRegistry;
    expect(siteRegistry.invoke).toBeInstanceOf(Function);
    expect(() =>
      siteRegistry.invoke('op-alpha', {}, operationContext())
    ).toThrow('The site composition has no operation registry.');
  });

  it('gives lazy hooks the site definition without binding', () => {
    const bind = vi.fn(() => ({}));
    let lazy: ContributionLazyContext<unknown> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind,
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha]);
    if (!lazy) throw new Error('operations did not receive its context');
    expect(lazy.site).toBe(site);
    expect(bind).not.toHaveBeenCalled();
  });

  it('reads the installation database only when a lazy hook asks for it', () => {
    interface InstallationDatabase {
      readonly pool: string;
    }
    const database = vi.fn(() => ({ pool: 'stub' }));
    const bind = vi.fn(() => ({}));
    let lazy: ContributionLazyContext<unknown> | undefined;
    const alpha = defineContribution({
      id: 'alpha',
      bind,
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha], { database });
    if (!lazy) throw new Error('operations did not receive its context');
    expect(database).not.toHaveBeenCalled();
    expect(bind).not.toHaveBeenCalled();
    const value = lazy.database<InstallationDatabase>();
    expect(value).toEqual({ pool: 'stub' });
    expect(database).toHaveBeenCalledTimes(1);
    expect(bind).not.toHaveBeenCalled();
  });

  it('reports a non-object service target as a missing method without caching it', () => {
    interface BrokenServices {
      readonly broken: { run(): string } | null;
    }
    let lazy: ContributionLazyContext<BrokenServices> | undefined;
    const alpha = defineContribution<undefined, BrokenServices>({
      id: 'alpha',
      bind: () => ({ services: { broken: null } }),
      operations: (context) => {
        lazy = context;
        return [];
      }
    });

    compose([alpha]);
    if (!lazy) throw new Error('operations did not receive its context');
    const broken = lazy.services.broken as unknown as { run(): string };
    expect(() => broken.run()).toThrow(
      '"run" is not a method of service "broken" of "alpha".'
    );
    // The unusable target is deliberately not cached.
    expect(() => broken.run()).toThrow(
      '"run" is not a method of service "broken" of "alpha".'
    );
  });

  it('rejects an unlisted contribution object that reuses a listed id', () => {
    const alpha = defineContribution({
      id: 'alpha',
      bind: () => ({})
    });
    const impostor: SiteContribution<unknown, unknown> = {
      id: 'alpha',
      bind: () => ({})
    };
    const beta = defineContribution({
      id: 'beta',
      bind: (context) => {
        void context.servicesOf(impostor);
        return {};
      }
    });

    const composition = compose([alpha]);
    expect(() => composition.services(impostor)).toThrow(
      'Contribution "alpha" is not listed in this site\'s composition.'
    );
    expect(() => compose([alpha, beta]).services(beta)).toThrow(
      'Contribution "alpha" is not listed in this site\'s composition.'
    );
  });

  it('retries a bind that threw on the next call', () => {
    let attempts = 0;
    const bind = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient bind failure');
      return { ports: [provide(clock, { now: () => 1 })] };
    });
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      bind
    });

    const composition = compose([alpha]);
    expect(() => composition.services(alpha)).toThrow('transient bind failure');
    expect(composition.container.resolve(clock).now()).toBe(1);
    expect(bind).toHaveBeenCalledTimes(2);
  });

  it('makes capability forwarders read-only and rejects missing methods', () => {
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      bind: () => ({ ports: [provide(clock, { now: () => 1 })] })
    });
    const composition = compose([alpha]);
    const resolved = composition.container.resolve(clock);

    expect(() => {
      (resolved as unknown as Record<string, unknown>).extra = 1;
    }).toThrow('capability "site.clock" is read-only.');
    expect(() =>
      (resolved as unknown as { missing(): void }).missing()
    ).toThrow('"missing" is not a method of capability "site.clock".');
  });

  it('reports whether the composition provides a declared requirement without binding', () => {
    const bind = vi.fn(() => ({
      ports: [provide(mailer, { send: () => 'sent' })]
    }));
    const provider = defineContribution({
      id: 'provider',
      provides: [mailer],
      bind
    });
    const seen: boolean[] = [];
    const consumer = defineContribution({
      id: 'consumer',
      requires: [
        defineCapabilityRequirement(clock),
        defineCapabilityRequirement(mailer, false)
      ],
      configure: (context) => {
        seen.push(context.provided(clock), context.provided(mailer));
        return undefined;
      },
      bind: () => ({})
    });

    const composition = compose([provider, consumer], {
      ports: [provide(clock, { now: () => 1 })]
    });
    composition.configure();
    expect(seen).toEqual([true, true]);
    expect(bind).not.toHaveBeenCalled();

    // An absent optional requirement is reported as not provided, not an error.
    const withoutMailer = compose([consumer], {
      ports: [provide(clock, { now: () => 1 })]
    });
    expect(withoutMailer.readiness().ready).toBe(true);
    expect(seen).toEqual([true, true, true, false]);
  });

  it('rejects asking about a capability the contribution does not require', () => {
    const alpha = defineContribution({
      id: 'alpha',
      configure: (context) => {
        context.provided(mailer);
        return undefined;
      },
      bind: () => ({})
    });
    const composition = compose([alpha]);
    const readiness = composition.readiness();
    expect(readiness.ready).toBe(false);
    expect(readiness.configuration).toEqual([
      {
        contribution: 'alpha',
        message:
          'Contribution "alpha" asks about capability "site.mailer", which it does not require.'
      }
    ]);
  });

  it('reports readiness without throwing', () => {
    const alpha = defineContribution({
      id: 'alpha',
      provides: [clock],
      requires: [defineCapabilityRequirement(mailer, false)],
      bind: () => ({ ports: [provide(clock, { now: () => 1 })] })
    });
    const composition = compose([alpha]);
    const readiness = composition.readiness();
    expect(readiness.ready).toBe(true);
    expect(readiness.capabilities.ready).toBe(true);
    expect(readiness.capabilities.missing.map((entry) => entry.id)).toEqual([
      'site.mailer'
    ]);
    expect(readiness.configuration).toEqual([]);
  });

  it('is not ready with configuration issues and does not throw', () => {
    const alpha = defineContribution({
      id: 'alpha',
      configure: (): undefined => {
        throw new Error('broken configuration');
      },
      bind: () => ({})
    });
    const composition = compose([alpha]);
    expect(() => composition.readiness()).not.toThrow();
    expect(composition.readiness().ready).toBe(false);
    expect(composition.readiness().configuration).toHaveLength(1);
  });
});
