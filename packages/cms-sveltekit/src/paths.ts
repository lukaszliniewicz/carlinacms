import { resolve } from '$app/paths';

/**
 * `resolve` for an internal path built at runtime, from content, a locale or a
 * read model. SvelteKit types a leading-slash path as a route ID and asks for
 * its parameters, which such a path does not have. A concrete path comes back
 * unchanged, with the configured base path.
 */
export function cmsPath(path: string): ReturnType<typeof resolve> {
  return (resolve as unknown as (path: string) => ReturnType<typeof resolve>)(
    path
  );
}
