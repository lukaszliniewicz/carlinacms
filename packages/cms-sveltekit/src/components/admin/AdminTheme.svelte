<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { RotateCcw, Save } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { colorContrastRatio } from '@carlinacms/core/theme';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import {
    serverCode,
    serverTextCatalogue,
    serverTextParts
  } from '@carlinacms/sveltekit/i18n/server-text';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { themeText } from './theme.text';
  import ThemeHueSlider from './ThemeHueSlider.svelte';

  const t = useInterfaceText(themeText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const tokenCode = (id: unknown) =>
    `theme.token.${String(id).replaceAll('.', '_').replaceAll('-', '_')}`;
  const tokenLabel = (token: any) =>
    defaultLabel(tokenCode(token.id), token.label);
  const tokenDescription = (token: any) =>
    defaultLabel(`${tokenCode(token.id)}_description`, token.description);
  const fontLabel = (option: any) =>
    defaultLabel(
      `theme.font.${String(option.id).replaceAll('-', '_')}`,
      option.label
    );
  // A token id, or a token label that still equals the engine default,
  // becomes the default label in the interface language; a label the
  // site wrote itself is shown as it is.
  const displayParams = (params: any) => {
    if (!params || typeof params !== 'object') return params;
    if (typeof params.label !== 'string' || typeof params.tokenId !== 'string')
      return params;
    const code = tokenCode(params.tokenId);
    const english = serverTextCatalogue.en[code];
    const next = { ...params };
    next.label =
      typeof english === 'string' &&
      (params.label === english || params.label === params.tokenId)
        ? defaultLabel(code, english)
        : defaultLabel(code, params.label);
    return next;
  };
  const issueText = (issue: any) =>
    serverText({
      message: issue.message,
      code: serverCode('theme', issue.code),
      params: displayParams(serverTextParts(issue).params)
    });
  const errorText = (error: any) =>
    typeof error === 'string'
      ? serverText({
          message: error,
          code: data.errorCode,
          params: data.errorParams
        })
      : serverText({
          message: error.message,
          code: error.code,
          params: error.params
        });
  const format = useInterfaceFormat();
  const groupHeadings: Record<string, InterfaceTextKey<typeof themeText>> = {
    color: 'colours',
    typography: 'typography',
    shape: 'shapes',
    implementation: 'otherValues'
  };
  const modeLabel = (mode: string) =>
    mode === 'shared'
      ? t('sharedValue')
      : mode === 'dark'
        ? t('darkMode')
        : t('lightMode');

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();

  let payload = $state(
    untrack(() =>
      structuredClone(
        data.theme?.payload ?? {
          schemaVersion: 1,
          values: {}
        }
      )
    )
  );
  let loadedLockVersion = $state(untrack(() => data.theme?.lockVersion ?? -1));
  $effect(() => {
    const nextLockVersion = data.theme?.lockVersion ?? -1;
    if (nextLockVersion !== loadedLockVersion && data.theme?.payload) {
      loadedLockVersion = nextLockVersion;
      payload = structuredClone(data.theme.payload);
    }
  });
  const definition = $derived(data.theme?.definition);
  const colorModes = $derived(
    (definition?.colorModes ?? ['light', 'dark']) as Array<'light' | 'dark'>
  );
  const payloadJson = $derived(JSON.stringify(payload));
  const tokens = (prefix: string) =>
    definition?.tokens.filter((token: any) => {
      const base =
        token.id.startsWith('color.') ||
        token.id.startsWith('typography.') ||
        token.id.startsWith('shape.');
      return prefix === 'implementation'
        ? !base
        : token.id.startsWith(`${prefix}.`);
    }) ?? [];
  const hasPalette = $derived(
    definition?.tokens.some(
      (token: any) => token.id === 'color.primary' && token.editable
    )
  );
  const value = (token: any, mode: string) =>
    payload.values[token.id]?.[mode] ?? '';
  const visibleTokenModes = (token: any) =>
    token.modes.filter(
      (mode: string) =>
        mode === 'shared' || colorModes.includes(mode as 'light' | 'dark')
    );
  const setValue = (token: any, mode: string, next: string) => {
    payload.values[token.id] ??= {};
    payload.values[token.id][mode] =
      token.kind === 'number' ? Number(next) : next;
  };
  const previewVariables = (mode: 'light' | 'dark') => {
    const values: string[] = [];
    for (const token of definition?.tokens ?? []) {
      const raw = value(token, token.modes.includes(mode) ? mode : 'shared');
      if (token.kind === 'color' && /^#[0-9a-f]{6}$/i.test(raw)) {
        values.push(`${token.cssVariable}:${raw}`);
      } else if (token.kind === 'number' && Number.isFinite(Number(raw))) {
        values.push(`${token.cssVariable}:${raw}${token.unit}`);
      } else if (token.kind === 'font') {
        const option = token.options.find((item: any) => item.id === raw);
        if (option) values.push(`${token.cssVariable}:${option.stack}`);
      }
    }
    // A theme may declare a colour without the text colour that goes on it. The
    // example then takes whichever of black and white reads.
    for (const id of ['primary', 'accent']) {
      const color = payload.values[`color.${id}`]?.[mode];
      if (
        /^#[0-9a-f]{6}$/i.test(color ?? '') &&
        !payload.values[`color.${id}-contrast`]
      ) {
        const readable =
          colorContrastRatio('#ffffff', color) >=
          colorContrastRatio('#111111', color)
            ? '#ffffff'
            : '#111111';
        values.push(`--cms-color-${id}-contrast:${readable}`);
      }
    }
    return values.join(';');
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <h1>{t('heading')}</h1>
    <p>{t('introduction')}</p>
  </div>
</header>

{#if data.error}
  <section class="warning-summary"><p>{errorText(data.error)}</p></section>
{:else if definition}
  <form
    method="POST"
    action="?/save"
    {@attach enhanceForm()}
    class="presentation-form"
  >
    <input type="hidden" name="lockVersion" value={data.theme.lockVersion} />
    <input type="hidden" name="payload" value={payloadJson} />

    <section class="editor-panel">
      <h2>{t('preview')}</h2>
      {#if colorModes.length === 1}
        <p class="field-help">
          {colorModes[0] === 'dark' ? t('fixedDarkOnly') : t('fixedLightOnly')}
        </p>
      {/if}
      <div class="theme-previews">
        {#each colorModes as mode (mode)}
          <article
            class={['theme-preview', { dark: mode === 'dark' }]}
            style={previewVariables(mode as 'light' | 'dark')}
          >
            <span>{modeLabel(mode)}</span>
            <h3>{t('previewHeading')}</h3>
            <p>{t('previewText')}</p>
            <button type="button">{t('exampleAction')}</button>
          </article>
        {/each}
      </div>
    </section>

    {#each ['color', 'typography', 'shape', 'implementation'] as group (group)}
      {#if tokens(group).length}
        <section class="editor-panel">
          <h2>{t(groupHeadings[group])}</h2>
          {#if group === 'color' && hasPalette}
            {#key loadedLockVersion}
              <ThemeHueSlider
                {definition}
                values={payload.values}
                onchange={(colors) => Object.assign(payload.values, colors)}
              />
            {/key}
          {/if}
          <div class="theme-token-grid">
            {#each tokens(group) as token (token.id)}
              <fieldset class="theme-token" disabled={!token.editable}>
                <legend>{tokenLabel(token)}</legend>
                <p>{tokenDescription(token)}</p>
                {#each visibleTokenModes(token) as mode (mode)}
                  <div class="field">
                    <label for={`theme-${token.id}-${mode}`}>
                      {modeLabel(mode)}
                    </label>
                    {#if token.kind === 'color'}
                      <div class="colour-input">
                        <input
                          id={`theme-${token.id}-${mode}`}
                          type="color"
                          value={value(token, mode)}
                          oninput={(event) =>
                            setValue(token, mode, event.currentTarget.value)}
                        />
                        <code>{value(token, mode)}</code>
                      </div>
                    {:else if token.kind === 'font'}
                      <select
                        id={`theme-${token.id}-${mode}`}
                        value={value(token, mode)}
                        onchange={(event) =>
                          setValue(token, mode, event.currentTarget.value)}
                      >
                        {#each token.options as option (option.id)}
                          <option value={option.id}>{fontLabel(option)}</option>
                        {/each}
                      </select>
                    {:else}
                      <input
                        id={`theme-${token.id}-${mode}`}
                        type="number"
                        min={token.minimum}
                        max={token.maximum}
                        step={token.step}
                        value={value(token, mode)}
                        oninput={(event) =>
                          setValue(token, mode, event.currentTarget.value)}
                      />
                      <span class="field-help">
                        {format.number(token.minimum)}–{format.number(
                          token.maximum
                        )}{token.unit}
                      </span>
                    {/if}
                  </div>
                {/each}
                {#if !token.editable}
                  <span class="plain-label">{t('setByTheme')}</span>
                {/if}
              </fieldset>
            {/each}
          </div>
        </section>
      {/if}
    {/each}

    {#if data.theme.issues?.length}
      <section class="warning-summary">
        <h2>{t('checks')}</h2>
        <ul>
          {#each data.theme.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if form?.details?.issues?.length}
      <section class="warning-summary">
        <h2>{t('checks')}</h2>
        <ul>
          {#each form.details.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    <div class="sticky-form-actions">
      <button class="button-primary" type="submit">
        <Save aria-hidden="true" />{t('saveTheme')}
      </button>
      <p class="form-status" aria-live="polite">
        {form?.message
          ? serverText({
              message: form.message,
              code: form.code,
              params: displayParams(form.params)
            })
          : ''}
      </p>
    </div>
  </form>

  <section class="admin-section">
    <div class="section-title"><h2>{t('history')}</h2></div>
    {#if data.revisions.length}
      <div class="revision-list">
        {#each data.revisions as revision (revision.id)}
          <article>
            <div>
              <strong>
                {t('version', { number: revision.revisionNumber })}
              </strong>
              <p>{format.date(revision.createdAt)}</p>
            </div>
            <form method="POST" action="?/restore" {@attach enhanceForm()}>
              <input type="hidden" name="revisionId" value={revision.id} />
              <input
                type="hidden"
                name="lockVersion"
                value={data.theme.lockVersion}
              />
              <button class="button-secondary" type="submit">
                <RotateCcw aria-hidden="true" />{t('restore')}
              </button>
            </form>
          </article>
        {/each}
      </div>
    {:else}
      <p>{t('historyEmpty')}</p>
    {/if}
  </section>
{/if}
