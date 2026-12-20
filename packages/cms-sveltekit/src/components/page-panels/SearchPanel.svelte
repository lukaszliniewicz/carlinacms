<script lang="ts">
  import { pageTextField } from '@carlinacms/core/page-fields';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import PanelTextField from './PanelTextField.svelte';
  import { pagePanelsText } from './page-panels.text';
  import type { PanelFallbacks, PanelIssues, SearchPanelValue } from './types';

  const {
    value,
    issues = () => [],
    fallbacks = {},
    address,
    readonly = false,
    onchange
  }: {
    value: SearchPanelValue;
    issues?: PanelIssues;
    /** The page heading and introduction, used when a field is empty. */
    fallbacks?: PanelFallbacks;
    /** The page's public address, shown in the preview. */
    address?: string;
    readonly?: boolean;
    onchange: (change: Partial<SearchPanelValue>) => void;
  } = $props();

  const t = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();
  const title = pageTextField('seoTitle');
  const description = pageTextField('metaDescription');
  const shown = (text: string, field: typeof title) =>
    text.trim() ||
    field.fallback?.map((name) => fallbacks[name]).find((v) => v?.trim()) ||
    '';
</script>

<div class="page-panel" lang={format.language}>
  <PanelTextField
    field={title}
    value={value.seoTitle}
    issues={issues('seoTitle')}
    {fallbacks}
    {readonly}
    onchange={(seoTitle) => onchange({ seoTitle })}
  />
  <PanelTextField
    field={description}
    value={value.metaDescription}
    issues={issues('metaDescription')}
    {fallbacks}
    {readonly}
    onchange={(metaDescription) => onchange({ metaDescription })}
  />
  <label class="page-panel-check" data-editor-field="excludeFromSearch">
    <input
      type="checkbox"
      name="excludeFromSearch"
      value="true"
      checked={value.excludeFromSearch}
      disabled={readonly}
      onchange={(event) =>
        onchange({ excludeFromSearch: event.currentTarget.checked })}
    /><span>{t('excludeFromSearch')}</span>
  </label>
  {#if !value.excludeFromSearch}
    <figure class="search-panel-preview">
      <figcaption>{t('searchResultPreview')}</figcaption>
      {#if address}<span class="search-panel-address">{address}</span>{/if}
      <strong>{shown(value.seoTitle, title)}</strong>
      <p>{shown(value.metaDescription, description)}</p>
    </figure>
  {/if}
</div>

<style>
  .page-panel {
    display: grid;
    gap: 1.1rem;
    min-width: 0;
  }

  .page-panel-check {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    font-size: 0.88rem;
  }

  .search-panel-preview {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0.85rem 1rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    background: var(--cms-admin-panel);
  }

  figcaption {
    margin-block-end: 0.35rem;
    color: var(--cms-admin-muted);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .search-panel-address {
    overflow: hidden;
    color: var(--cms-admin-muted);
    font-size: 0.78rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .search-panel-preview strong {
    color: var(--cms-admin-primary);
    font-size: 1rem;
    font-weight: 600;
  }

  .search-panel-preview p {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--cms-admin-ink);
    font-size: 0.85rem;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
</style>
