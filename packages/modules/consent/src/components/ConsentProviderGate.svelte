<script lang="ts">
  import {
    resolveConsentProviderGates,
    type ConsentProviderGateSet
  } from '../public/contracts';

  const { gates, activeGateIds, confirmed }: ConsentProviderGateSet = $props();

  let host = $state<HTMLElement>();

  function runtimeDisposer(runtime: unknown): (() => void) | undefined {
    if (!runtime || typeof runtime !== 'object') return undefined;
    const candidate = runtime as { dispose?: unknown };
    if (typeof candidate.dispose !== 'function') return undefined;
    const dispose = candidate.dispose as () => void;
    return () => dispose.call(runtime);
  }

  $effect(() => {
    if (!confirmed || typeof window === 'undefined' || !host) return;
    let cancelled = false;
    const cleanups: Array<() => void> = [];
    for (const gate of resolveConsentProviderGates({
      gates,
      activeGateIds,
      confirmed
    })) {
      void gate
        .load()
        .then((runtime) => {
          const dispose = runtimeDisposer(runtime);
          if (cancelled) {
            dispose?.();
            return;
          }
          if (!gate.render || !host) {
            if (dispose) cleanups.push(dispose);
            return;
          }
          try {
            const cleanup = gate.render(runtime, host);
            if (cleanup) cleanups.push(cleanup);
            if (dispose) cleanups.push(dispose);
          } catch {
            dispose?.();
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // One provider must not prevent another provider from being removed.
        }
      }
    };
  });
</script>

{#if confirmed && activeGateIds.length > 0}
  <div bind:this={host} data-consent-provider-gate aria-hidden="true"></div>
{/if}
