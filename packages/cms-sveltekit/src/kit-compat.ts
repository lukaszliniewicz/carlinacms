import { resolve } from '$app/paths';
import type { beforeNavigate } from '$app/navigation';
import type { sequence } from '@sveltejs/kit/hooks';

/**
 * SvelteKit moved these types between majors. Each is read from a runtime
 * export that exists in both, so the packages compile against either.
 */
export type Handle = Parameters<typeof sequence>[0];
export type BeforeNavigate = Parameters<
  Parameters<typeof beforeNavigate>[0]
>[0];

/**
 * `resolve` for an internal path the packages build themselves. SvelteKit 3
 * types a leading-slash path as a route ID and asks for its parameters, which
 * the packages cannot know. For a concrete path both majors return it
 * unchanged, with the configured base path.
 */
export function cmsPath(path: string): ReturnType<typeof resolve> {
  return (resolve as unknown as (path: string) => ReturnType<typeof resolve>)(
    path
  );
}
