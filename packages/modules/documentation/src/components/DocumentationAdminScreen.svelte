<script lang="ts">
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import type { InterfaceTextKey } from '@carlinacms/sveltekit/i18n/interface-text';
  import { pageEditorText } from '@carlinacms/sveltekit/components/admin/page-editor.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { documentationAdminText } from './documentation-admin.text';

  const { data, form }: { data: any; form?: any } = $props();

  const t = useInterfaceText(documentationAdminText);
  const pageEditor = useInterfaceText(pageEditorText);
  const format = useInterfaceFormat();
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (
    code: string,
    use: 'inline' | 'standalone' = 'inline'
  ) => {
    const name = format.languageName(code, use);
    const bare =
      use === 'standalone'
        ? code.charAt(0).toUpperCase() + code.slice(1)
        : code;
    return name === code || name === bare
      ? (data.locales.find((locale: any) => locale.code === code)?.nativeName ??
          name)
      : name;
  };
  const publicationLabel = (status: string) =>
    status === 'published' ? pageEditor('live') : pageEditor('notPublished');
  const translationStatusText: Record<
    string,
    InterfaceTextKey<typeof pageEditorText>
  > = {
    missing: 'translationMissing',
    in_progress: 'translationInProgress',
    needs_review: 'translationNeedsReview',
    current: 'translationCurrent',
    outdated: 'translationOutdated'
  };
  const translationStatusLabel = (status: string) => {
    const key = translationStatusText[status];
    return key ? pageEditor(key) : status.replaceAll('_', ' ');
  };
  const parentOptions = (pageGroupId?: string) =>
    data.outline.filter((node: any) => node.pageGroupId !== pageGroupId);
  const audienceOptions = () => [
    ['new_user', t('newUsers')],
    ['operator', t('operators')],
    ['developer', t('developers')],
    ['administrator', t('administrators')]
  ];
</script>

<svelte:head><title>{t('pageTitle')}</title></svelte:head>

<header class="admin-page-header">
  <div>
    <p class="eyebrow">{t('eyebrow')}</p>
    <h1>{t('heading')}</h1>
    <p>
      {t('introduction')}
    </p>
  </div>
  <a
    class="button-secondary"
    href={cmsPath(
      `/${data.primaryLocale}/${data.configuration.slug}` as `/${string}`
    )}
  >
    {t('viewDocumentation')}
  </a>
</header>

{#if form?.message}
  <p
    class={['admin-notice', { 'form-error': form.success === false }]}
    role={form.success === false ? 'alert' : 'status'}
  >
    {form.message}
  </p>
{/if}

{#if data.hierarchyHealth.cyclePageGroupIds.length || data.hierarchyHealth.orphanPageGroupIds.length}
  <section class="admin-panel" aria-labelledby="documentation-health-heading">
    <h2 id="documentation-health-heading">{t('hierarchyNeedsAttention')}</h2>
    <p role="alert">
      {t('hierarchyAttentionHelp')}
    </p>
  </section>
{/if}

{#if data.isAdmin}
  <section
    class="admin-panel"
    aria-labelledby="documentation-configuration-heading"
  >
    <h2 id="documentation-configuration-heading">{t('publicRouteHeading')}</h2>
    <form method="POST" action="?/configuration" class="admin-form-grid">
      <input
        type="hidden"
        name="lockVersion"
        value={data.configuration.lockVersion}
      />
      <label class="checkbox-field">
        <input
          type="checkbox"
          name="documentationEnabled"
          checked={data.configuration.enabled}
        />
        <span>{t('enablePublicDocumentation')}</span>
      </label>
      <label>
        {t('sectionAfterEachLanguage')}
        <input
          name="documentationSlug"
          value={data.configuration.slug}
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          required
        />
      </label>
      <button type="submit">{t('saveConfiguration')}</button>
    </form>
  </section>
{/if}

<section class="admin-panel" aria-labelledby="documentation-create-heading">
  <h2 id="documentation-create-heading">{t('createDraftHeading')}</h2>
  <form method="POST" action="?/create" class="admin-form-grid">
    <label>
      {t('headingLabel')}
      <input name="h1" maxlength="255" required />
    </label>
    <label>
      {t('addressLabel')}
      <input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required />
    </label>
    <label class="admin-form-wide">
      {t('introductionLabel')}
      <textarea name="introduction" maxlength="1000" rows="3" required
      ></textarea>
    </label>
    <label>
      {t('parentLabel')}
      <select name="parentPageGroupId">
        <option value="">{t('topLevel')}</option>
        {#each parentOptions() as parent (parent.pageGroupId)}
          <option value={parent.pageGroupId}>
            {'—'.repeat(parent.depth)}
            {parent.title}
          </option>
        {/each}
      </select>
    </label>
    <label>
      {t('minimumVersionLabel')}
      <input name="minimumVersion" maxlength="64" />
    </label>
    <fieldset class="admin-form-wide">
      <legend>{t('audienceLegend')}</legend>
      <div class="checkbox-row">
        {#each audienceOptions() as audience (audience[0])}
          <label>
            <input type="checkbox" name="audiences" value={audience[0]} />
            {audience[1]}
          </label>
        {/each}
      </div>
    </fieldset>
    <label class="admin-form-wide">
      {t('relatedAgentToolNames')}
      <textarea name="relatedTools" rows="2" placeholder="tool_one, tool_two"
      ></textarea>
    </label>
    <label class="checkbox-field admin-form-wide">
      <input type="checkbox" name="navigationHidden" />
      <span>{t('hideFromDocumentationTree')}</span>
    </label>
    <button type="submit">{t('createAndEditDraft')}</button>
  </form>
</section>

<section class="admin-panel" aria-labelledby="documentation-tree-heading">
  <div class="admin-panel-heading">
    <div>
      <h2 id="documentation-tree-heading">{t('hierarchyHeading')}</h2>
      <p>
        {t('pageCount', { count: data.outline.length })}
      </p>
    </div>
  </div>

  {#if data.outline.length}
    <div class="documentation-admin-list">
      {#each data.outline as node (node.pageGroupId)}
        <details class="documentation-admin-entry">
          <summary>
            <span
              style={`--documentation-depth: ${node.depth}`}
              class="documentation-admin-title"
            >
              {node.title}
            </span>
            <span class="status-badge">{publicationLabel(node.status)}</span>
            {#if node.navigationHidden}<span class="status-badge">
                {t('hidden')}
              </span>{/if}
            {#if node.hierarchyIssue}
              <span class="status-badge status-badge-danger">
                {node.hierarchyIssue === 'cycle'
                  ? t('repairCycle')
                  : t('repairOrphan')}
              </span>
            {/if}
          </summary>
          <div class="documentation-admin-entry-body">
            <form method="POST" action="?/metadata" class="admin-form-grid">
              <input
                type="hidden"
                name="pageGroupId"
                value={node.pageGroupId}
              />
              <input
                type="hidden"
                name="lockVersion"
                value={node.lockVersion}
              />
              <label>
                {t('parentLabel')}
                <select
                  name="parentPageGroupId"
                  value={node.parentPageGroupId ?? ''}
                >
                  <option value="">{t('topLevel')}</option>
                  {#each parentOptions(node.pageGroupId) as parent (parent.pageGroupId)}
                    <option
                      value={parent.pageGroupId}
                      selected={parent.pageGroupId === node.parentPageGroupId}
                    >
                      {'—'.repeat(parent.depth)}
                      {parent.title}
                    </option>
                  {/each}
                </select>
              </label>
              <label>
                {t('sortOrderLabel')}
                <input
                  name="sortOrder"
                  type="number"
                  min="0"
                  max="1000000"
                  value={node.sortOrder}
                />
              </label>
              <label>
                {t('minimumVersionLabel')}
                <input
                  name="minimumVersion"
                  maxlength="64"
                  value={node.minimumVersion ?? ''}
                />
              </label>
              <label class="admin-form-wide">
                {t('relatedAgentToolNames')}
                <textarea name="relatedTools" rows="2"
                  >{node.relatedTools.join(', ')}</textarea
                >
              </label>
              <fieldset class="admin-form-wide">
                <legend>{t('audienceLegend')}</legend>
                <div class="checkbox-row">
                  {#each audienceOptions() as audience (audience[0])}
                    <label>
                      <input
                        type="checkbox"
                        name="audiences"
                        value={audience[0]}
                        checked={node.audiences.includes(audience[0])}
                      />
                      {audience[1]}
                    </label>
                  {/each}
                </div>
              </fieldset>
              <label class="checkbox-field admin-form-wide">
                <input
                  type="checkbox"
                  name="navigationHidden"
                  checked={node.navigationHidden}
                />
                <span>{t('hideFromDocumentationTree')}</span>
              </label>
              <button type="submit">{t('saveHierarchySettings')}</button>
            </form>

            <div class="documentation-translation-grid">
              {#each data.locales as locale (locale.code)}
                {const page = $derived(node.variants[locale.code])}
                <section
                  aria-labelledby={`documentation-${node.pageGroupId}-${locale.code}`}
                >
                  <h3 id={`documentation-${node.pageGroupId}-${locale.code}`}>
                    {localeName(locale.code, 'standalone')}
                  </h3>
                  {#if page}
                    <p>
                      <span class="status-badge">
                        {publicationLabel(page.status)}
                      </span>
                      <span class="status-badge">
                        {translationStatusLabel(page.translationStatus)}
                      </span>
                      {#if page.needsReview}
                        <span class="status-badge status-badge-danger">
                          {t('reviewRequired')}
                        </span>
                      {/if}
                    </p>
                    <a
                      class="button-secondary"
                      href={cmsPath(
                        (page.documentationHref
                          ? `${page.documentationHref}?edit=1${page.sourcePageId ? '&translate=1' : ''}`
                          : `/admin/edit/${page.locale}/${page.slug}${page.sourcePageId ? `?translation=1&target=${page.locale}` : ''}`) as `/${string}`
                      )}
                    >
                      {page.sourcePageId
                        ? t('translateOnPage', {
                            language: localeName(page.locale)
                          })
                        : t('editOnPage', {
                            language: localeName(page.locale)
                          })}
                    </a>
                    <a
                      class="admin-text-link"
                      href={cmsPath(
                        `/admin/edit/${page.locale}/${page.slug}${page.sourcePageId ? `?translation=1&target=${page.locale}` : ''}` as `/${string}`
                      )}
                    >
                      {t('openFullEditor')}
                    </a>
                  {:else}
                    {const source = $derived(node.variants[data.primaryLocale])}
                    {#if source}
                      <form
                        method="POST"
                        action="?/createTranslation"
                        class="translation-create-form"
                      >
                        <input
                          type="hidden"
                          name="sourcePageId"
                          value={source.id}
                        />
                        <input
                          type="hidden"
                          name="targetLocale"
                          value={locale.code}
                        />
                        <label>
                          {t('addressInThisLanguage')}
                          <input
                            name="targetSlug"
                            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                            required
                          />
                        </label>
                        <button class="button-secondary" type="submit">
                          {t('createTranslation', {
                            language: localeName(locale.code)
                          })}
                        </button>
                      </form>
                    {/if}
                  {/if}
                </section>
              {/each}
            </div>
          </div>
        </details>
      {/each}
    </div>
  {:else}
    <p>{t('noDraftsYet')}</p>
  {/if}
</section>
