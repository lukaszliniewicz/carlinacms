<script lang="ts">
  import type { PageContent, SiteLocale } from '@carlinacms/core/content-types';
  import { localizedPath } from '@carlinacms/sveltekit/seo';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { editorChromeText } from './editor-chrome.text';

  const t = useInterfaceText(editorChromeText);
  const format = useInterfaceFormat();

  const {
    page,
    alternates = [],
    locales = [],
    primaryLocale,
    dirty = false
  }: {
    page: PageContent;
    alternates?: PageContent[];
    locales?: SiteLocale[];
    primaryLocale: string;
    dirty?: boolean;
  } = $props();
  const order = $derived(
    new Map(locales.map((locale) => [locale.code, locale.sortOrder]))
  );
  const targets = $derived(
    [page, ...alternates]
      .filter(
        (variant, index, all) =>
          variant.locale !== primaryLocale &&
          all.findIndex((item) => item.locale === variant.locale) === index
      )
      .sort(
        (a, b) => (order.get(a.locale) ?? 999) - (order.get(b.locale) ?? 999)
      )
  );
  const selected = $derived(
    page.locale !== primaryLocale ? page.locale : targets[0]?.locale
  );
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (code: string) => {
    const name = format.languageName(code, 'standalone');
    return name === code
      ? (locales.find((locale) => locale.code === code)?.nativeName ?? code)
      : name;
  };
  const switchTarget = (event: Event) => {
    const code = (event.currentTarget as HTMLSelectElement).value;
    const target = targets.find((variant) => variant.locale === code);
    if (!target) return;
    if (dirty && !window.confirm(t('switchLanguageDiscard'))) {
      (event.currentTarget as HTMLSelectElement).value = selected ?? '';
      return;
    }
    window.location.href = `${localizedPath(target)}?edit=1&translate=1&target=${target.locale}`;
  };
</script>

{#if targets.length > 1}
  <label class="frontend-target-selector" data-cms-ui lang={format.language}>
    {t('translationLanguage')}<select value={selected} onchange={switchTarget}>
      {#each targets as target (target.locale)}<option value={target.locale}>
          {localeName(target.locale)} ({target.locale})
        </option>{/each}
    </select>
  </label>
{/if}
