<script lang="ts">
  import type {
    PageFieldFallback,
    PageTextFieldDefinition
  } from '@carlinacms/core/page-fields';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import { pagePanelsText } from './page-panels.text';
  import type { PanelFallbacks } from './types';

  const {
    field,
    value,
    issues = [],
    fallbacks = {},
    readonly = false,
    onchange
  }: {
    field: PageTextFieldDefinition;
    value: string;
    issues?: readonly string[];
    fallbacks?: PanelFallbacks;
    readonly?: boolean;
    onchange: (value: string) => void;
  } = $props();

  const t = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();

  type PanelsKey = InterfaceTextKey<typeof pagePanelsText>;
  const labelKeys: Readonly<Partial<Record<string, PanelsKey>>> = {
    heroAlt: 'imageDescription',
    socialImageAlt: 'sharedImageDescription',
    seoTitle: 'titleInSearchResults',
    metaDescription: 'descriptionInSearchResults',
    socialTitle: 'titleWhenShared',
    socialDescription: 'descriptionWhenShared'
  };
  const shownLabel = $derived(
    labelKeys[field.id] ? t(labelKeys[field.id]!) : field.label
  );
  const shownHelp = $derived(
    field.id === 'heroAlt' || field.id === 'socialImageAlt'
      ? t('imageDescriptionHelp')
      : field.help
  );
  const fallbackMessages: Record<PageFieldFallback, PanelsKey> = {
    h1: 'fallbackHeading',
    introduction: 'fallbackIntroduction',
    heroAlt: 'fallbackHeroAlt',
    seoTitle: 'fallbackSeoTitle',
    metaDescription: 'fallbackMetaDescription'
  };

  const uid = $props.id();
  const inputId = `${uid}-input`;
  const issueId = `${uid}-issues`;
  const helpId = `${uid}-help`;
  /** The first fallback with a value: what the page shows instead. */
  const fallback = $derived(
    field.fallback?.find((name) => fallbacks[name]?.trim())
  );
  const help = $derived(
    [
      shownHelp,
      fallback && !value.trim() ? t(fallbackMessages[fallback]) : undefined
    ]
      .filter(Boolean)
      .join(' ')
  );
  /** Near the limit, say how much room is left. */
  const remaining = $derived(field.maxLength - value.length);
  const describedBy = $derived(
    [issues.length ? issueId : '', help || remaining <= 20 ? helpId : '']
      .filter(Boolean)
      .join(' ') || undefined
  );
</script>

<div
  class="page-panel-field"
  data-editor-field={field.id}
  lang={format.language}
>
  <label for={inputId}>{shownLabel}</label>
  {#if issues.length}
    <div class="page-panel-issues" id={issueId} role="alert">
      {#each issues as issue, index (index)}<p>{issue}</p>{/each}
    </div>
  {/if}
  {#if field.multiline}
    <textarea
      id={inputId}
      name={field.id}
      rows="3"
      maxlength={field.maxLength}
      {value}
      placeholder={fallback ? fallbacks[fallback] : undefined}
      {readonly}
      aria-invalid={issues.length ? 'true' : undefined}
      aria-describedby={describedBy}
      oninput={(event) => onchange(event.currentTarget.value)}></textarea>
  {:else}
    <input
      id={inputId}
      name={field.id}
      maxlength={field.maxLength}
      {value}
      placeholder={fallback ? fallbacks[fallback] : undefined}
      {readonly}
      aria-invalid={issues.length ? 'true' : undefined}
      aria-describedby={describedBy}
      oninput={(event) => onchange(event.currentTarget.value)}
    />
  {/if}
  {#if help || remaining <= 20}
    <p class="page-panel-help" id={helpId}>
      {help}{#if remaining <= 20}
        <span class="page-panel-count">
          {t('charactersLeft', { count: remaining })}
        </span>{/if}
    </p>
  {/if}
</div>

<style>
  .page-panel-field {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  label {
    font-size: 0.82rem;
    font-weight: 600;
  }

  input,
  textarea {
    inline-size: 100%;
    min-height: 2.75rem;
    padding: 0.6rem 0.65rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    color: var(--cms-admin-ink);
    background: var(--cms-admin-panel);
    font: inherit;
  }

  textarea {
    resize: vertical;
  }

  input::placeholder,
  textarea::placeholder {
    color: var(--cms-admin-muted);
    opacity: 0.85;
  }

  :is(input, textarea)[readonly] {
    border-style: dashed;
    background: transparent;
  }

  :is(input, textarea)[aria-invalid='true'] {
    border-color: var(--cms-admin-danger);
  }

  .page-panel-issues {
    display: grid;
    gap: 0.2rem;
    padding-inline-start: 0.65rem;
    border-inline-start: 3px solid var(--cms-admin-danger);
    color: var(--cms-admin-danger);
    font-size: 0.85rem;
    font-weight: 650;
  }

  .page-panel-issues p,
  .page-panel-help {
    margin: 0;
  }

  .page-panel-help {
    color: var(--cms-admin-muted);
    font-size: 0.8125rem;
  }

  .page-panel-count {
    margin-inline-start: 0.35rem;
    font-variant-numeric: tabular-nums;
  }
</style>
