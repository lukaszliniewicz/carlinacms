import { redirect } from '@sveltejs/kit';

/**
 * `redirect` to another origin. SvelteKit 3 refuses an external location
 * unless the option says so and its types require the option; SvelteKit 2's
 * types take two arguments and its runtime ignores the third.
 */
export function redirectExternal(status: number, location: string): never {
  return (
    redirect as unknown as (
      status: number,
      location: string,
      options: { external: boolean }
    ) => never
  )(status, location, { external: true });
}
