import { error, type RequestEvent } from '@sveltejs/kit';

export const API_ROUTE_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS'
] as const;

export type ApiRouteMethod = (typeof API_ROUTE_METHODS)[number];
export type ApiRouteEvent = RequestEvent<Record<string, string>>;
export type ApiRouteHandler = (
  event: ApiRouteEvent
) => Response | Promise<Response>;

export interface ApiRoute {
  /** Path below `/api`, with `[name]` parameters: `v1/users/[id]`. */
  readonly path: string;
  readonly methods: Partial<Record<ApiRouteMethod, ApiRouteHandler>>;
}

export type ApiRouter = Record<ApiRouteMethod, ApiRouteHandler>;

interface CompiledRoute extends ApiRoute {
  readonly segments: readonly string[];
}

const parameterSegment = /^\[([A-Za-z_][A-Za-z0-9_]*)\]$/;
const staticSegment = /^[A-Za-z0-9._~-]+$/;

function compile(route: ApiRoute): CompiledRoute {
  const segments = route.path.split('/');
  if (
    route.path === '' ||
    segments.some(
      (segment) =>
        !parameterSegment.test(segment) && !staticSegment.test(segment)
    )
  ) {
    throw new Error(`API route "${route.path}" has an unsupported path.`);
  }
  if (Object.keys(route.methods).length === 0) {
    throw new Error(`API route "${route.path}" declares no methods.`);
  }
  return { ...route, segments };
}

function compareSpecificity(left: CompiledRoute, right: CompiledRoute) {
  const length = Math.min(left.segments.length, right.segments.length);
  for (let index = 0; index < length; index += 1) {
    const leftParameter = parameterSegment.test(left.segments[index]!);
    const rightParameter = parameterSegment.test(right.segments[index]!);
    if (leftParameter !== rightParameter) return leftParameter ? 1 : -1;
  }
  return left.segments.length - right.segments.length;
}

function shapeOf(route: CompiledRoute) {
  return route.segments
    .map((segment) => (parameterSegment.test(segment) ? '[]' : segment))
    .join('/');
}

/** As SvelteKit answers a method a route does not export. */
function methodNotAllowed(route: CompiledRoute, method: string) {
  const allowed = Object.keys(route.methods);
  if (route.methods.GET) allowed.push('HEAD');
  return new Response(`${method} method not allowed`, {
    status: 405,
    headers: { allow: allowed.join(', ') }
  });
}

/**
 * Serve every API endpoint from one `api/[...path]` route. A more specific
 * route file still wins, which is how a site adds or replaces one endpoint.
 */
export function createApiRouter(routes: readonly ApiRoute[]): ApiRouter {
  const compiled = routes.map(compile);
  const shapes = new Map<string, string>();
  for (const route of compiled) {
    const shape = shapeOf(route);
    const existing = shapes.get(shape);
    if (existing) {
      throw new Error(
        `API routes "${existing}" and "${route.path}" claim the same path.`
      );
    }
    shapes.set(shape, route.path);
  }
  const ordered = [...compiled].sort(compareSpecificity);

  const dispatch = (method: ApiRouteMethod) => (event: ApiRouteEvent) => {
    const parts = (event.params.path ?? '').split('/');
    for (const route of ordered) {
      if (route.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let matched = true;
      for (let index = 0; index < parts.length; index += 1) {
        const segment = route.segments[index]!;
        const parameter = parameterSegment.exec(segment);
        if (parameter && parts[index] !== '') {
          params[parameter[1]!] = parts[index]!;
        } else if (segment !== parts[index]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      const handler = route.methods[method];
      if (!handler) return methodNotAllowed(route, method);
      return handler(
        Object.create(event, {
          params: { value: params, enumerable: true },
          route: { value: { id: `/api/${route.path}` }, enumerable: true }
        }) as ApiRouteEvent
      );
    }
    error(404, 'Not found');
  };

  return Object.fromEntries(
    API_ROUTE_METHODS.map((method) => [method, dispatch(method)])
  ) as ApiRouter;
}
