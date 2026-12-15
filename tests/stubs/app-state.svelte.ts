import { SvelteURL } from 'svelte/reactivity';

/**
 * Stands in for SvelteKit's `$app/state` in unit tests. Tests set
 * `page.data.interfaceLanguage` to render the interface in a language.
 */
export const page = $state<{
  data: Record<string, unknown>;
  url: URL;
  params: Record<string, string>;
}>({
  data: {},
  url: new SvelteURL('http://localhost/'),
  params: {}
});
