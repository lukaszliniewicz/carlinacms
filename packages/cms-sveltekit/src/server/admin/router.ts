import { error, type RequestEvent, type ServerLoadEvent } from '@sveltejs/kit';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';

/**
 * The event an administration screen receives. `params` holds the screen's
 * own path parameters, so a loader written for `admin/edit/[locale]/[slug]`
 * reads `event.params.locale` exactly as it did as a route of its own.
 */
export type AdminScreenLoadEvent = ServerLoadEvent<Record<string, string>>;
export type AdminScreenActionEvent = RequestEvent<Record<string, string>>;

export type AdminScreenLoad = (event: AdminScreenLoadEvent) => unknown;
export type AdminScreenAction = (event: AdminScreenActionEvent) => unknown;

interface AdminScreenBehaviour {
  readonly load?: AdminScreenLoad;
  /** Named form actions. A mounted screen cannot use SvelteKit's `default` action. */
  readonly actions?: Readonly<Record<string, AdminScreenAction>>;
}

/** A screen the engine or a site mounts at a path of its own. */
export interface AdminScreen extends AdminScreenBehaviour {
  /** Stable screen id; the browser resolves the screen component by it. */
  readonly id: string;
  /** Path below `/admin`, with `[name]` parameters: `''`, `pages`, `edit/[locale]/[slug]`. */
  readonly path: string;
}

/**
 * A module's screen. Its id and path come from the module's registered
 * `admin-screen` contribution, so a screen mounts only for a module the
 * installation's registry contains.
 */
export interface AdminContributedScreen extends AdminScreenBehaviour {
  readonly contribution: string;
}

export type AdminScreenMount = AdminScreen | AdminContributedScreen;

export interface AdminRouterOptions {
  /** Required when any mount names a contribution. */
  readonly registry?: Pick<CmsRegistry, 'getContribution'>;
}

export interface AdminRouter {
  readonly load: (
    event: AdminScreenLoadEvent
  ) => Promise<Record<string, unknown> & { adminScreen: string }>;
  readonly actions: Readonly<
    Record<string, (event: AdminScreenActionEvent) => unknown>
  >;
}

interface CompiledScreen extends AdminScreenBehaviour {
  readonly id: string;
  readonly path: string;
  readonly segments: readonly string[];
}

const parameterSegment = /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/;
const staticSegment = /^[A-Za-z0-9._~-]+$/;

function compileScreen(
  mount: AdminScreenMount,
  options: AdminRouterOptions
): CompiledScreen {
  let id: string;
  let path: string;
  if ('contribution' in mount) {
    if (!options.registry) {
      throw new Error(
        `Administration screen "${mount.contribution}" names a module contribution, but the router has no registry.`
      );
    }
    const contribution = options.registry.getContribution(mount.contribution);
    if (!contribution || contribution.kind !== 'admin-screen') {
      throw new Error(
        `Administration screen "${mount.contribution}" is not a registered admin-screen contribution.`
      );
    }
    if (
      contribution.path !== '/admin' &&
      !contribution.path?.startsWith('/admin/')
    ) {
      throw new Error(
        `Administration screen "${mount.contribution}" declares a path outside /admin.`
      );
    }
    id = contribution.id;
    path = contribution.path.slice('/admin'.length).replace(/^\//, '');
  } else {
    id = mount.id;
    path = mount.path;
  }
  const segments = path === '' ? [] : path.split('/');
  for (const segment of segments) {
    if (!parameterSegment.test(segment) && !staticSegment.test(segment)) {
      throw new Error(
        `Administration screen "${id}" has an unsupported path segment "${segment}".`
      );
    }
  }
  for (const name of Object.keys(mount.actions ?? {})) {
    if (name === 'default') {
      throw new Error(
        `Administration screen "${id}" uses SvelteKit's default form action; a mounted screen names its actions.`
      );
    }
  }
  return {
    id,
    path,
    segments,
    load: mount.load,
    actions: mount.actions
  };
}

/** Static segments win over parameters at the first place two paths differ. */
function compareSpecificity(left: CompiledScreen, right: CompiledScreen) {
  const length = Math.min(left.segments.length, right.segments.length);
  for (let index = 0; index < length; index += 1) {
    const leftParameter = parameterSegment.test(left.segments[index]!);
    const rightParameter = parameterSegment.test(right.segments[index]!);
    if (leftParameter !== rightParameter) return leftParameter ? 1 : -1;
  }
  return left.segments.length - right.segments.length;
}

function shapeOf(screen: CompiledScreen) {
  return screen.segments
    .map((segment) => (parameterSegment.test(segment) ? '[]' : segment))
    .join('/');
}

function match(screens: readonly CompiledScreen[], path: string) {
  const parts = path === '' ? [] : path.split('/');
  if (parts.some((part) => part === '')) return undefined;
  for (const screen of screens) {
    if (screen.segments.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let index = 0; index < parts.length; index += 1) {
      const segment = screen.segments[index]!;
      const parameter = parameterSegment.exec(segment);
      if (parameter) {
        params[parameter[1]!] = parts[index]!;
      } else if (segment !== parts[index]) {
        matched = false;
        break;
      }
    }
    if (matched) return { screen, params };
  }
  return undefined;
}

/**
 * The event a screen sees: the route's own event with the screen's params
 * and route id. Every other member, including SvelteKit's dependency
 * tracking, is read through to the original event.
 */
function screenEvent<TEvent extends object>(
  event: TEvent,
  screen: CompiledScreen,
  params: Record<string, string>
): TEvent {
  return Object.create(event, {
    params: { value: params, enumerable: true },
    route: {
      value: { id: screen.path ? `/admin/${screen.path}` : '/admin' },
      enumerable: true
    }
  }) as TEvent;
}

/**
 * Serve every administration screen from one `admin/[...path]` route.
 * SvelteKit still prefers a more specific route file, which is how a site
 * replaces one screen.
 */
export function createAdminRouter(
  mounts: readonly AdminScreenMount[],
  options: AdminRouterOptions = {}
): AdminRouter {
  const screens = mounts.map((mount) => compileScreen(mount, options));
  const ids = new Set<string>();
  const shapes = new Map<string, string>();
  for (const screen of screens) {
    if (ids.has(screen.id)) {
      throw new Error(`Administration screen "${screen.id}" is mounted twice.`);
    }
    ids.add(screen.id);
    const shape = shapeOf(screen);
    const existing = shapes.get(shape);
    if (existing) {
      throw new Error(
        `Administration screens "${existing}" and "${screen.id}" claim the same path.`
      );
    }
    shapes.set(shape, screen.id);
  }
  const ordered = [...screens].sort(compareSpecificity);

  const resolve = (event: { params: Partial<Record<string, string>> }) => {
    const found = match(ordered, event.params.path ?? '');
    if (!found) error(404, 'Not found');
    return found;
  };

  const actionNames = new Set(
    screens.flatMap((screen) => Object.keys(screen.actions ?? {}))
  );
  const actions = Object.fromEntries(
    [...actionNames].sort().map((name) => [
      name,
      (event: AdminScreenActionEvent) => {
        const { screen, params } = resolve(event);
        const action = screen.actions?.[name];
        if (!action) error(404, 'Not found');
        return action(screenEvent(event, screen, params));
      }
    ])
  );

  return {
    async load(event) {
      const { screen, params } = resolve(event);
      const data = screen.load
        ? await screen.load(screenEvent(event, screen, params))
        : undefined;
      return {
        ...((data ?? {}) as Record<string, unknown>),
        adminScreen: screen.id
      };
    },
    actions
  };
}
