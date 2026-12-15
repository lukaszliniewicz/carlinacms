<script lang="ts">
  import { onMount } from 'svelte';
  import type { AltchaWidgetElement } from 'altcha';

  const {
    challengeUrl,
    responseField,
    fallbackHref,
    fallbackLabel,
    language = 'en',
    theme = 'default',
    unavailableMessage = 'The security check could not be loaded. Please use the alternative below.'
  }: {
    challengeUrl: string;
    responseField: string;
    fallbackHref: string;
    fallbackLabel: string;
    language?: string;
    theme?: 'default' | 'dark';
    unavailableMessage?: string;
  } = $props();

  let widget: AltchaWidgetElement;
  let unavailable = $state(false);

  onMount(() => {
    let active = true;
    const onStateChange = (event: Event) => {
      const { state } = (event as CustomEvent<{ state: string }>).detail;
      unavailable = state === 'error';
    };
    widget.addEventListener('statechange', onStateChange);
    void import('altcha')
      .then(async () => {
        if (!active) return;
        await widget.configure({
          humanInteractionSignature: false,
          minDuration: 0,
          retryOnOutOfMemoryError: true
        });
      })
      .catch(() => {
        if (active) unavailable = true;
      });
    return () => {
      active = false;
      widget.removeEventListener('statechange', onStateChange);
    };
  });
</script>

<div class="carlinacms-altcha">
  <svelte:element
    this={"altcha-widget"}
    bind:this={widget}
    challenge={challengeUrl}
    name={responseField}
    auto="onsubmit"
    display="invisible"
    type="native"
    {language}
    {theme}
  ></svelte:element>
  {#if unavailable}
    <p role="alert">
      {unavailableMessage}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- The installation supplies a resolved fallback URL, including external contact destinations. -->
      <a href={fallbackHref}>{fallbackLabel}</a>
    </p>
  {/if}
  <noscript>
    <p>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- The installation supplies a resolved fallback URL, including external contact destinations. -->
      <a href={fallbackHref}>{fallbackLabel}</a>
    </p>
  </noscript>
</div>

<style>
  .carlinacms-altcha {
    display: grid;
    gap: var(--cms-spacing-small, 0.5rem);
  }

  p {
    margin: 0;
    color: var(--cms-color-muted-text, currentColor);
    font: inherit;
    line-height: 1.5;
  }

  a {
    color: var(--cms-color-primary, currentColor);
    text-underline-offset: 0.18em;
  }

  a:focus-visible {
    outline: 3px solid var(--cms-color-focus, Highlight);
    outline-offset: 0.18rem;
  }
</style>
