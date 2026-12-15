/**
 * Starts a Svelte effect root outside a component. Tests use this to install
 * effects the way a component's initialisation would.
 */
export function effectRoot(callback: () => void): () => void {
  return $effect.root(callback);
}
