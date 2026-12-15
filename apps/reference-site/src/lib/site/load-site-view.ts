import type { Component } from 'svelte';

const views = import.meta.glob<{ default: Component<any> }>([
  './components/SitePublicPage.svelte',
  './components/SiteEditorPage.svelte'
]);

export async function loadSiteView(data: Record<string, any>) {
  const name = data.editMode ? 'SiteEditorPage' : 'SitePublicPage';
  return (await views[`./components/${name}.svelte`]()).default;
}
