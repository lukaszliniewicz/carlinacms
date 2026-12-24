<script lang="ts">
  import StatusLabel from './StatusLabel.svelte';
  import { cmsPath } from '../../paths';
  import { ArrowDown, ArrowUp, Plus } from '@lucide/svelte';
  import {
    currentInterfaceLanguage,
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { collectionsText } from './collections.text';

  const {
    data,
    form
  }: {
    data: Record<string, any>;
    form?: any;
  } = $props();

  const t = useInterfaceText(collectionsText);
  const serverText = useServerText();
  const format = useInterfaceFormat();

  const labels = $derived(
    data.collection.labels?.[currentInterfaceLanguage()] ?? {
      label: data.collection.label,
      itemLabel: data.collection.itemLabel
    }
  );
  // Item labels are nouns in the middle of a phrase; German keeps capitals.
  const itemName = $derived(
    currentInterfaceLanguage() === 'de'
      ? labels.itemLabel
      : labels.itemLabel.toLocaleLowerCase(currentInterfaceLanguage())
  );
  const manual = $derived(data.collection.ordering === 'manual');
  const localeName = (code: string) => {
    const name = format.languageName(code, 'standalone');
    return name === code
      ? (data.locales.find((locale: any) => locale.code === code)?.nativeName ??
          code)
      : name;
  };
  const statusOf = (
    record: any
  ): { tone: 'published' | 'changed' | 'draft'; text: string } =>
    record.live
      ? record.status === 'published'
        ? { tone: 'published', text: t('live') }
        : { tone: 'changed', text: t('liveWithChanges') }
      : { tone: 'draft', text: t('draft') };
  const switchLocale = (event: Event) => {
    const url = new URL(window.location.href);
    url.searchParams.set(
      'locale',
      (event.currentTarget as HTMLSelectElement).value
    );
    window.location.href = url.toString();
  };
  const notice = $derived(
    form?.success && form.code === 'collections.reordered'
      ? t('reordered')
      : form?.message
        ? serverText({
            message: form.message,
            code: form.code,
            params: form.params
          })
        : ''
  );
</script>

<svelte:head>
  <title
    >{t('pageTitle', { collection: labels.label, site: data.siteName })}</title
  >
</svelte:head>

<header class="admin-page-heading collection-heading">
  <div>
    <h1>{labels.label}</h1>
    {#if data.collection.description}<p>{data.collection.description}</p>{/if}
  </div>
  {#if data.locale === data.primaryLocale}
    <a
      class="button-primary"
      href={cmsPath(
        `/admin/collections/${data.collection.id}/new` as `/${string}`
      )}
    >
      <Plus aria-hidden="true" />{t('newRecord', { item: itemName })}
    </a>
  {/if}
</header>

{#if notice}
  <div
    class={{
      'warning-summary': form?.success,
      'error-summary': !form?.success
    }}
    role="status"
  >
    {notice}
  </div>
{/if}
{#if data.error}
  <div class="error-summary" role="alert">{data.error}</div>
{/if}

<section class="admin-section">
  <div class="section-title">
    <div>
      <h2>{t('recordCount', { count: data.records.length })}</h2>
    </div>
    {#if data.locales.length > 1}
      <label class="target-locale-selector">
        {t('language')}
        <select value={data.locale} onchange={switchLocale}>
          {#each data.locales as locale (locale.code)}
            <option value={locale.code}>{localeName(locale.code)}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  {#if manual && data.records.length > 1}
    <p class="collection-hint">{t('manualOrder')}</p>
  {/if}
  {#if data.records.length}
    <ol class="collection-records">
      {#each data.records as record, index (record.id)}
        {const status = $derived(statusOf(record))}
        <li>
          <div class="collection-record-main">
            <a
              href={cmsPath(
                `/admin/collections/${data.collection.id}/${record.id}` as `/${string}`
              )}
            >
              {record.title}
            </a>
            <span class="collection-record-meta">
              <StatusLabel kind={status.tone}>{status.text}</StatusLabel>
              {#if record.translationStatus === 'outdated'}
                <StatusLabel kind="attention">{t('outdated')}</StatusLabel>
              {:else if record.needsReview}
                <StatusLabel kind="attention">
                  {t('reviewTranslation')}
                </StatusLabel>
              {/if}
              {#if record.slug}<code>{record.slug}</code>{/if}
              {#each record.tags as tag (tag)}<span class="collection-tag">
                  {tag}
                </span>{/each}
            </span>
          </div>
          {#if data.collection.localized && data.locales.length > 1}
            <span class="collection-languages">
              {#each data.locales as locale (locale.code)}
                <abbr
                  title={localeName(locale.code)}
                  class={{ present: record.languages.includes(locale.code) }}
                >
                  {locale.code}
                </abbr>
              {/each}
            </span>
          {/if}
          {#if manual && data.records.length > 1}
            <form
              method="POST"
              action={`?locale=${encodeURIComponent(data.locale)}&/move`}
              class="collection-move"
            >
              <input type="hidden" name="locale" value={data.locale} />
              <input type="hidden" name="id" value={record.id} />
              <button
                type="submit"
                name="direction"
                value="up"
                class="icon-button"
                disabled={index === 0}
                aria-label={t('moveUp', { title: record.title })}
              >
                <ArrowUp aria-hidden="true" />
              </button>
              <button
                type="submit"
                name="direction"
                value="down"
                class="icon-button"
                disabled={index === data.records.length - 1}
                aria-label={t('moveDown', { title: record.title })}
              >
                <ArrowDown aria-hidden="true" />
              </button>
            </form>
          {/if}
        </li>
      {/each}
    </ol>
  {:else}
    <p class="collection-hint">
      {data.locale === data.primaryLocale ? t('empty') : t('emptyTranslations')}
    </p>
  {/if}
</section>

<style>
  .collection-heading {
    align-items: start;
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    justify-content: space-between;
  }
  .collection-heading > a {
    align-items: center;
    display: inline-flex;
    gap: 0.4rem;
  }
  .collection-heading :global(svg),
  .collection-move :global(svg) {
    height: 1rem;
    width: 1rem;
  }
  .collection-hint {
    font-size: 0.88rem;
    margin: 0 0 0.75rem;
    opacity: 0.8;
  }
  .collection-records {
    display: grid;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .collection-records li {
    align-items: center;
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    padding: 0.7rem 0;
  }
  .collection-record-main {
    display: grid;
    flex: 1 1 16rem;
    gap: 0.3rem;
  }
  .collection-record-main > a {
    font-weight: 650;
  }
  .collection-record-meta {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    font-size: 0.82rem;
    gap: 0.4rem;
  }
  .collection-tag {
    border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
    border-radius: var(--cms-admin-radius-small);
    padding: 0 0.5rem;
  }
  .collection-languages {
    display: flex;
    gap: 0.25rem;
  }
  .collection-languages abbr {
    border-radius: var(--cms-admin-radius-small);
    font-size: 0.8125rem;
    opacity: 0.35;
    padding: 0.1rem 0.3rem;
    text-decoration: none;
  }
  .collection-languages abbr.present {
    background: color-mix(in srgb, currentColor 10%, transparent);
    opacity: 1;
  }
  .collection-move {
    display: flex;
    gap: 0.25rem;
  }
</style>
