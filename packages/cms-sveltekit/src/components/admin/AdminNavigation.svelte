<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { SvelteMap } from 'svelte/reactivity';
  import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from '@lucide/svelte';
  import {
    useDefaultLabel,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { menusText } from './menus.text';

  type NavigationItem = {
    readonly id: string;
    readonly translationGroupId?: string | null;
    readonly locale: string;
    readonly area: string;
    readonly label: string;
    readonly href: string;
    readonly order: number;
    readonly lockVersion: number;
  };
  type NavigationArea = {
    readonly id: string;
    readonly label: string;
    readonly description?: string;
    readonly maxItems?: number;
  };
  type NavigationData = {
    readonly siteName: string;
    readonly navigation: readonly NavigationItem[];
    readonly areas: readonly NavigationArea[];
    readonly locales: readonly { code: string; nativeName: string }[];
    readonly primaryLocale: string;
    readonly targetLocales: readonly { code: string; nativeName: string }[];
    readonly targetLocale?: string;
    readonly pageOptions: readonly {
      id: string;
      locale: string;
      label: string;
      href: string;
    }[];
  };

  const {
    data,
    form
  }: {
    data: NavigationData;
    form?: any;
  } = $props();
  const t = useInterfaceText(menusText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  // A menu's name in a message follows the screen: the engine's default
  // names are translated, a site's own name is shown as written.
  const areaParams = (params: Record<string, string | number> | undefined) =>
    params &&
    typeof params.area === 'string' &&
    typeof params.label === 'string'
      ? {
          ...params,
          label: defaultLabel(`menu.area.${params.area}`, params.label)
        }
      : params;
  const format = useInterfaceFormat();
  let dirty = $state(false);
  const editLocaleCodes = $derived([
    data.primaryLocale,
    ...(data.targetLocale ? [data.targetLocale] : [])
  ]);
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the formatter cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    if (format.languageName(code) === code) {
      return (
        data.locales.find((locale) => locale.code === code)?.nativeName ??
        format.languageName(code, use)
      );
    }
    return format.languageName(code, use);
  };
  const groupsFor = (area: string) => {
    const groups = new SvelteMap<
      string,
      {
        id: string;
        items: Record<string, NavigationItem>;
        order: number;
      }
    >();
    for (const item of data.navigation.filter(
      (candidate) => candidate.area === area
    )) {
      const id = item.translationGroupId ?? item.id;
      const group = groups.get(id) ?? {
        id,
        items: {},
        order: item.order
      };
      group.items[item.locale] = item;
      group.order = Math.min(group.order, item.order);
      groups.set(id, group);
    }
    return [...groups.values()].sort((left, right) => left.order - right.order);
  };
  const pagesFor = (locale: string) =>
    data.pageOptions.filter((page) => page.locale === locale);
  const usePage = (event: Event, labelId: string, hrefId: string) => {
    const selected = (event.currentTarget as HTMLSelectElement).value;
    const page = data.pageOptions.find((item) => item.id === selected);
    if (!page) return;
    const label = document.getElementById(labelId) as HTMLInputElement | null;
    const href = document.getElementById(hrefId) as HTMLInputElement | null;
    if (label && !label.value.trim()) label.value = page.label;
    if (href) href.value = page.href;
    dirty = true;
  };
  const switchTarget = (event: Event) => {
    const target = (event.currentTarget as HTMLSelectElement).value;
    if (dirty && !window.confirm(t('switchLanguageDiscard'))) {
      (event.currentTarget as HTMLSelectElement).value =
        data.targetLocale ?? '';
      return;
    }
    const url = new URL(window.location.href);
    if (target) url.searchParams.set('target', target);
    else url.searchParams.delete('target');
    window.location.href = url.toString();
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('structure')}</p>
    <h1>{t('title')}</h1>
    <p>
      {t('introduction')}
    </p>
  </div>
  {#if data.targetLocales.length === 1}
    <span class="language-chip">
      {localeName(data.targetLocales[0]!.code, 'standalone')}
    </span>
  {:else if data.targetLocales.length > 1}
    <label class="target-locale-selector">
      {t('translationLanguage')}
      <select value={data.targetLocale} onchange={switchTarget}>
        {#each data.targetLocales as target (target.code)}
          <option value={target.code}>
            {localeName(target.code, 'standalone')} ({target.code})
          </option>
        {/each}
      </select>
    </label>
  {/if}
</header>

{#if form?.message}
  <div
    class={{ 'warning-summary': form.success, 'error-summary': !form.success }}
    role="status"
  >
    {serverText({
      message: form.message,
      code: form.code,
      params: areaParams(form.params)
    })}
  </div>
{/if}

{#each data.areas as area (area.id)}
  {const newLabelId = $derived(`new-label-${area.id}`)}
  {const newHrefId = $derived(`new-href-${area.id}`)}
  <section class="admin-section" oninput={() => (dirty = true)}>
    <div class="section-title">
      <div>
        <h2>{defaultLabel(`menu.area.${area.id}`, area.label)}</h2>
        {#if area.description}<p>
            {defaultLabel(`menu.area.${area.id}_description`, area.description)}
          </p>{/if}
      </div>
      {#if area.maxItems}<span>
          {t('maximum', { count: area.maxItems })}
        </span>{/if}
    </div>
    <div class="navigation-manager">
      {#each groupsFor(area.id) as group (group.id)}
        <article class="navigation-translation-group">
          {#each editLocaleCodes as locale (locale)}
            {const item = $derived(group.items[locale])}
            <section
              class={[
                'navigation-language',
                {
                  'navigation-source': locale === data.primaryLocale,
                  'navigation-target': locale !== data.primaryLocale
                }
              ]}
            >
              <h3>
                {locale === data.primaryLocale
                  ? t('originalSide', { language: localeName(locale) })
                  : t('translationSide', { language: localeName(locale) })}
              </h3>
              {#if item}
                <form
                  class="navigation-item-form"
                  method="POST"
                  action="?/save"
                  {@attach enhanceForm()}
                >
                  <input type="hidden" name="id" value={item.id} />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={item.lockVersion}
                  />
                  <div class="field">
                    <label for={`label-${item.id}`}>{t('linkText')}</label>
                    <input
                      id={`label-${item.id}`}
                      name="label"
                      value={item.label}
                      required
                    />
                  </div>
                  <div class="field">
                    <label for={`href-${item.id}`}>{t('destination')}</label>
                    <input
                      id={`href-${item.id}`}
                      name="href"
                      value={item.href}
                      required
                    />
                  </div>
                  <button
                    class="navigation-save"
                    type="submit"
                    aria-label={t('saveItem', { label: item.label })}
                  >
                    <Save aria-hidden="true" />
                  </button>
                </form>
                <div class="navigation-item-actions">
                  <form method="POST" action="?/move" {@attach enhanceForm()}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" name="direction" value="up">
                      <ArrowUp aria-hidden="true" />
                      <span class="visually-hidden">
                        {t('moveUp', { label: item.label })}
                      </span>
                    </button>
                  </form>
                  <form method="POST" action="?/move" {@attach enhanceForm()}>
                    <input type="hidden" name="id" value={item.id} />
                    <button type="submit" name="direction" value="down">
                      <ArrowDown aria-hidden="true" />
                      <span class="visually-hidden">
                        {t('moveDown', { label: item.label })}
                      </span>
                    </button>
                  </form>
                  <form method="POST" action="?/remove" {@attach enhanceForm()}>
                    <input type="hidden" name="id" value={item.id} />
                    <input
                      type="hidden"
                      name="lockVersion"
                      value={item.lockVersion}
                    />
                    <button
                      class="danger-icon"
                      type="submit"
                      onclick={(event) => {
                        if (!confirm(t('removeConfirm', { label: item.label })))
                          event.preventDefault();
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                      <span class="visually-hidden">
                        {t('removeItem', { label: item.label })}
                      </span>
                    </button>
                  </form>
                </div>
              {:else}
                {const source = $derived(group.items[data.primaryLocale])}
                {const missingLabelId = $derived(
                  `missing-label-${group.id}-${locale}`
                )}
                {const missingHrefId = $derived(
                  `missing-href-${group.id}-${locale}`
                )}
                <form
                  class="navigation-add-form"
                  method="POST"
                  action="?/add"
                  {@attach enhanceForm()}
                >
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="area" value={area.id} />
                  <input
                    type="hidden"
                    name="translationGroupId"
                    value={group.id}
                  />
                  <div class="field">
                    <label for={missingLabelId}>
                      {t('translationLinkText')}
                    </label>
                    <input
                      id={missingLabelId}
                      name="label"
                      value={source?.label ?? ''}
                      required
                    />
                  </div>
                  <div class="field">
                    <label for={missingHrefId}>
                      {t('translationDestination')}
                    </label>
                    <input
                      id={missingHrefId}
                      name="href"
                      placeholder={`/${locale}/…`}
                      required
                    />
                  </div>
                  {#if pagesFor(locale).length}
                    <label class="page-link-suggestion">
                      {t('usePublishedPage')}
                      <select
                        onchange={(event) =>
                          usePage(event, missingLabelId, missingHrefId)}
                      >
                        <option value="">{t('choosePage')}</option>
                        {#each pagesFor(locale) as page (page.id)}
                          <option value={page.id}>{page.label}</option>
                        {/each}
                      </select>
                    </label>
                  {/if}
                  <button class="button-secondary" type="submit">
                    <Plus aria-hidden="true" />{t('createTranslationLink')}
                  </button>
                </form>
              {/if}
            </section>
          {/each}
        </article>
      {/each}
    </div>

    <form
      class="navigation-add-form editor-panel"
      method="POST"
      action="?/add"
      {@attach enhanceForm()}
    >
      <input type="hidden" name="locale" value={data.primaryLocale} />
      <input type="hidden" name="area" value={area.id} />
      <div class="field">
        <label for={newLabelId}>{t('originalLinkText')}</label>
        <input id={newLabelId} name="label" required />
      </div>
      <div class="field">
        <label for={newHrefId}>{t('destination')}</label>
        <input
          id={newHrefId}
          name="href"
          placeholder={`/${data.primaryLocale}/…`}
          required
        />
      </div>
      {#if pagesFor(data.primaryLocale).length}
        <label class="page-link-suggestion">
          {t('usePublishedPage')}
          <select onchange={(event) => usePage(event, newLabelId, newHrefId)}>
            <option value="">{t('choosePage')}</option>
            {#each pagesFor(data.primaryLocale) as page (page.id)}
              <option value={page.id}>{page.label}</option>
            {/each}
          </select>
        </label>
      {/if}
      <button class="button-primary" type="submit">
        <Plus aria-hidden="true" />{t('addOriginalLink')}
      </button>
    </form>
  </section>
{/each}
