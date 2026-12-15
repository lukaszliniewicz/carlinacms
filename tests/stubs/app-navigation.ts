export function beforeNavigate() {}

/** Records the address a component replaced, as SvelteKit would apply it. */
export function replaceState(url: string | URL) {
  window.history.replaceState(window.history.state, '', String(url));
}

/** Reloads nothing: tests set `page.data` themselves. */
export async function invalidateAll() {}
