<script module lang="ts">
  const TURNSTILE_SCRIPT =
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  let loader: Promise<TurnstileApi> | undefined;

  interface TurnstileApi {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    remove(widgetId: string): void;
    reset(widgetId: string): void;
  }

  function loadTurnstile(): Promise<TurnstileApi> {
    if (loader) return loader;
    loader = new Promise((resolve, reject) => {
      const existing = (window as Window & { turnstile?: TurnstileApi })
        .turnstile;
      if (existing) {
        resolve(existing);
        return;
      }
      const script =
        document.querySelector<HTMLScriptElement>(
          `script[src="${TURNSTILE_SCRIPT}"]`
        ) ?? document.createElement('script');
      const loaded = () => {
        const api = (window as Window & { turnstile?: TurnstileApi }).turnstile;
        if (api) resolve(api);
        else reject(new Error('Turnstile did not expose its browser API.'));
      };
      script.addEventListener('load', loaded, { once: true });
      script.addEventListener(
        'error',
        () => reject(new Error('Turnstile could not be loaded.')),
        { once: true }
      );
      if (!script.src) {
        script.src = TURNSTILE_SCRIPT;
        script.async = true;
        script.defer = true;
        document.head.append(script);
      }
    });
    loader.catch(() => {
      loader = undefined;
    });
    return loader;
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import {
    normalizeTurnstileWidgetConfiguration,
    type TurnstileWidgetConfiguration
  } from '../server';

  const {
    configuration,
    label = 'Security check',
    unavailableMessage = 'The security check could not be loaded. Please try again.'
  }: {
    configuration: TurnstileWidgetConfiguration;
    label?: string;
    unavailableMessage?: string;
  } = $props();

  const normalized = $derived(
    normalizeTurnstileWidgetConfiguration(configuration)
  );
  let container: HTMLDivElement;
  let unavailable = $state(false);

  onMount(() => {
    let active = true;
    let api: TurnstileApi | undefined;
    let widgetId: string | undefined;
    void loadTurnstile()
      .then((loaded) => {
        if (!active) return;
        api = loaded;
        widgetId = loaded.render(container, {
          sitekey: normalized.siteKey,
          action: normalized.action,
          theme: normalized.theme,
          'response-field': true,
          'response-field-name': normalized.responseField,
          'error-callback': () => {
            unavailable = true;
          },
          'expired-callback': () => {
            if (widgetId) loaded.reset(widgetId);
          },
          'timeout-callback': () => {
            if (widgetId) loaded.reset(widgetId);
          }
        });
      })
      .catch(() => {
        if (active) unavailable = true;
      });
    return () => {
      active = false;
      if (api && widgetId) api.remove(widgetId);
    };
  });
</script>

<div class="carlinacms-turnstile" role="group" aria-label={label}>
  <div bind:this={container}></div>
  {#if unavailable}
    <p role="alert">{unavailableMessage}</p>
  {/if}
</div>

<style>
  .carlinacms-turnstile {
    display: grid;
    justify-items: start;
    gap: var(--cms-spacing-small, 0.5rem);
    max-width: 100%;
  }

  .carlinacms-turnstile > div {
    max-width: 100%;
  }

  p {
    margin: 0;
    color: var(--cms-color-danger, currentColor);
    font: inherit;
  }
</style>
