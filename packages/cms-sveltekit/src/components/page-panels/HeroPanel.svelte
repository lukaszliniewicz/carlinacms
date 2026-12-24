<script lang="ts">
  import { pageField, pageTextField } from '@carlinacms/core/page-fields';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import MediaChoice from './MediaChoice.svelte';
  import { pagePanelsText } from './page-panels.text';
  import type {
    HeroPanelValue,
    PanelFallbacks,
    PanelIssues,
    PanelMediaOptions
  } from './types';

  const {
    value,
    issues = () => [],
    fallbacks = {},
    media,
    readonly = false,
    onchange,
    onremove
  }: {
    value: HeroPanelValue;
    issues?: PanelIssues;
    fallbacks?: PanelFallbacks;
    media: PanelMediaOptions;
    readonly?: boolean;
    onchange: (change: Partial<HeroPanelValue>) => void;
    /** Removes the image; by default the choice is simply cleared. */
    onremove?: () => void;
  } = $props();

  const t = useInterfaceText(pagePanelsText);
  const format = useInterfaceFormat();
  const uid = $props.id();
  const layout = pageField('heroVariant');
  const alt = pageTextField('heroAlt');
  const options = layout.kind === 'choice' ? layout.options : [];
  const optionLabel = (option: (typeof options)[number]) =>
    option.value === 'split'
      ? t('heroLayoutSplit')
      : option.value === 'overlay'
        ? t('heroLayoutOverlay')
        : option.label;
  const optionDescription = (option: (typeof options)[number]) =>
    option.value === 'split'
      ? t('heroLayoutSplitDescription')
      : option.value === 'overlay'
        ? t('heroLayoutOverlayDescription')
        : option.description;
</script>

<div class="page-panel" lang={format.language}>
  <fieldset
    class="hero-panel-layout"
    disabled={readonly}
    data-editor-field="heroVariant"
  >
    <legend>{t('heroLayout')}</legend>
    {#if issues('heroVariant').length}
      <div class="hero-panel-issues" id={`${uid}-layout-issues`} role="alert">
        {#each issues('heroVariant') as issue, index (index)}<p>
            {issue}
          </p>{/each}
      </div>
    {/if}
    {#each options as option (option.value)}
      <label>
        <input
          type="radio"
          name="heroVariant"
          id={`${uid}-${option.value}`}
          value={option.value}
          checked={value.variant === option.value}
          aria-describedby={issues('heroVariant').length
            ? `${uid}-layout-issues`
            : undefined}
          onchange={() =>
            onchange({ variant: option.value as HeroPanelValue['variant'] })}
        /><span>
          <strong>
            {optionLabel(option)}
          </strong>{#if optionDescription(option)}<small>
              {optionDescription(option)}
            </small>{/if}
        </span>
      </label>
    {/each}
  </fieldset>
  <MediaChoice
    text={{
      empty: t('heroImageEmpty'),
      choose: t('chooseHeroImage'),
      replace: t('replaceHeroImage'),
      remove: t('removeHeroImage')
    }}
    {value}
    names={{
      mediaId: 'heroMediaId',
      alt: 'heroAlt',
      decorative: 'heroDecorative',
      focalX: 'heroFocalX',
      focalY: 'heroFocalY'
    }}
    altLabel={t('imageDescription')}
    altHelp={t('imageDescriptionHelp')}
    altMaxLength={alt.maxLength}
    altPlaceholder={alt.fallback
      ?.map((name) => fallbacks[name])
      .find((text) => text?.trim())}
    decorative
    focus
    mediaIssues={issues('heroMediaId')}
    altIssues={issues('heroAlt')}
    {media}
    {readonly}
    {onchange}
    {onremove}
  />
</div>

<style>
  .page-panel {
    display: grid;
    gap: 1.1rem;
    min-width: 0;
  }

  .hero-panel-layout {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }

  legend {
    margin-block-end: 0.5rem;
    padding: 0;
    font-size: 0.82rem;
    font-weight: 600;
  }

  .hero-panel-layout label {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--cms-admin-line);
    border-radius: var(--cms-admin-radius-small, 0.45rem);
    cursor: pointer;
  }

  .hero-panel-layout label:has(input:checked) {
    border-color: var(--cms-admin-primary);
    box-shadow: inset 0 0 0 1px var(--cms-admin-primary);
  }

  .hero-panel-layout label:has(input:focus-visible) {
    outline: 2px solid var(--cms-admin-primary);
    outline-offset: 2px;
  }

  .hero-panel-layout span {
    display: grid;
    gap: 0.15rem;
  }

  .hero-panel-layout strong {
    font-size: 0.9rem;
  }

  .hero-panel-layout small {
    color: var(--cms-admin-muted);
    font-size: 0.8125rem;
  }

  .hero-panel-issues {
    grid-column: 1 / -1;
    padding-inline-start: 0.65rem;
    border-inline-start: 3px solid var(--cms-admin-danger);
    color: var(--cms-admin-danger);
    font-size: 0.85rem;
    font-weight: 650;
  }

  .hero-panel-issues p {
    margin: 0;
  }
</style>
