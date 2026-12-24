<script lang="ts">
  import StatusLabel from '@carlinacms/sveltekit/components/admin/StatusLabel.svelte';
  import { enhanceForm, type EnhanceSubmit } from '@carlinacms/sveltekit/forms';
  import { beforeNavigate } from '$app/navigation';
  import { onMount } from 'svelte';
  import { Languages, Plus } from '@lucide/svelte';
  import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
  import { pageEditorText } from '@carlinacms/sveltekit/components/admin/page-editor.text';
  import { editorChromeText } from '@carlinacms/sveltekit/components/editor-chrome.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { peopleText } from './people.text';

  const { data, form } = $props();
  const t = useInterfaceText(peopleText);
  const pageEditor = useInterfaceText(pageEditorText);
  const editorChrome = useInterfaceText(editorChromeText);
  const format = useInterfaceFormat();
  let dirty = $state(false);
  let openPairs = $state<Record<string, boolean>>({});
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
  const memberStatusLabel = (member: any) =>
    !member?.status
      ? t('statusMissing')
      : member.status === 'published'
        ? t('statusPublished')
        : t('statusDraft');
  const columns = (pair: any) => [
    {
      locale: data.primaryLocale,
      label: pageEditor('originalSide', {
        language: localeName(data.primaryLocale)
      }),
      member: pair.members[data.primaryLocale],
      counterpart: pair.members[data.targetLocale]
    },
    ...(data.targetLocale
      ? [
          {
            locale: data.targetLocale,
            label: pageEditor('translationSide', {
              language: localeName(data.targetLocale)
            }),
            member: pair.members[data.targetLocale],
            counterpart: pair.members[data.primaryLocale]
          }
        ]
      : [])
  ];
  const portraitSource = (pair: any) => {
    const portrait =
      pair.members[data.primaryLocale]?.portraitMediaId ??
      pair.members[data.targetLocale]?.portraitMediaId ??
      '';
    return String(portrait).startsWith('/media/')
      ? portrait
      : `/media/${portrait}`;
  };
  const switchTarget = (event: Event) => {
    const target = (event.currentTarget as HTMLSelectElement).value;
    if (dirty && !window.confirm(editorChrome('switchLanguageDiscard'))) {
      (event.currentTarget as HTMLSelectElement).value =
        data.targetLocale ?? '';
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('target', target);
    window.location.href = url.toString();
  };
  const saveEnhance: EnhanceSubmit =
    () =>
    async ({ result, update }) => {
      await update();
      if (result.type === 'success') dirty = false;
    };
  const setPairOpen = (key: string, event: Event) => {
    openPairs = {
      ...openPairs,
      [key]: (event.currentTarget as HTMLDetailsElement).open
    };
  };
  const reviewPending = (member: any) =>
    Boolean(
      member?.sourceMemberId &&
      (member.needsReview || member.translationStatus !== 'current')
    );
  const preparePublish = (event: SubmitEvent, member: any) => {
    const submitter = event.submitter as HTMLButtonElement | null;
    if (submitter?.value !== 'publish' || !reviewPending(member)) return;
    const formElement = event.currentTarget as HTMLFormElement;
    if (
      formElement.elements.namedItem('markTranslationReviewed') instanceof
        HTMLInputElement &&
      (
        formElement.elements.namedItem(
          'markTranslationReviewed'
        ) as HTMLInputElement
      ).checked
    )
      return;
    if (data.translationReviewPolicy === 'required') {
      event.preventDefault();
      window.alert(t('markReviewedBeforePublishing'));
      return;
    }
    if (
      data.translationReviewPolicy === 'advisory' &&
      !window.confirm(t('publishAnywayConfirm'))
    ) {
      event.preventDefault();
      return;
    }
    const decision = formElement.elements.namedItem('reviewDecision');
    if (decision instanceof HTMLInputElement) decision.value = 'publish_anyway';
  };

  beforeNavigate((navigation) => {
    if (dirty && !window.confirm(t('leavePageDiscardConfirm')))
      navigation.cancel();
  });
  onMount(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
</script>

<svelte:head>
  <title
    >{t('adminPageTitle', {
      editor: data.editorName ?? t('cmsEditor')
    })}</title
  >
</svelte:head>
<header class="admin-page-heading">
  <div>
    <h1>{t('teamTranslationsHeading')}</h1>
    <p>
      {t('teamTranslationsIntroduction')}
    </p>
  </div>
  {#if data.targetLocales.length === 1}<span class="plain-label">
      {localeName(data.targetLocales[0].code, 'standalone')}
    </span>{:else if data.targetLocales.length > 1}<label
      class="target-locale-selector"
    >
      {editorChrome('translationLanguage')}<select
        value={data.targetLocale}
        onchange={switchTarget}
      >
        {#each data.targetLocales as target (target.code)}<option
            value={target.code}
          >
            {localeName(target.code, 'standalone')} ({target.code})
          </option>{/each}
      </select>
    </label>{/if}
</header>
<p class="form-status" aria-live="polite">{form?.message ?? ''}</p>

<div
  class="admin-accordion team-translation-accordion"
  oninput={() => (dirty = true)}
>
  {#each data.pairs as pair (pair.key)}
    {const source = $derived(pair.members[data.primaryLocale])}
    {const target = $derived(pair.members[data.targetLocale])}
    <details ontoggle={(event) => setPairOpen(pair.key, event)}>
      <summary>
        <span class="team-pair-summary">
          <img src={portraitSource(pair)} alt="" /><span>
            <strong>
              {source?.name ?? target?.name ?? t('unnamedPerson')}
            </strong><small>
              {data.targetLocale
                ? t('pairLanguages', {
                    original: localeName(data.primaryLocale),
                    translation: localeName(data.targetLocale)
                  })
                : pageEditor('originalSide', {
                    language: localeName(data.primaryLocale)
                  })}
            </small>
          </span>
        </span>
        <span class="team-pair-status">
          <span>
            {data.primaryLocale.toUpperCase()} · {memberStatusLabel(source)}
          </span>{#if data.targetLocale}<Languages aria-hidden="true" /><span>
              {data.targetLocale.toUpperCase()} · {memberStatusLabel(target)}
            </span>{/if}
        </span>
      </summary>
      {#if openPairs[pair.key]}
        <div class="team-translation-grid">
          {#each columns(pair) as column (column.locale)}
            <section
              class={[
                'team-translation-column',
                { 'team-translation-missing': !column.member }
              ]}
            >
              <header>
                <div>
                  <span class="translation-column-kicker">
                    {column.locale.toUpperCase()}
                  </span>
                  <h3>{column.label}</h3>
                </div>
                <StatusLabel
                  kind={column.member?.status === 'published'
                    ? 'published'
                    : 'draft'}
                >
                  {memberStatusLabel(column.member)}
                </StatusLabel>
              </header>
              {#if column.member}
                <form
                  class="editor-panel"
                  method="POST"
                  action="?/save"
                  {@attach enhanceForm(saveEnhance)}
                  onsubmit={(event) => preparePublish(event, column.member)}
                >
                  <input
                    type="hidden"
                    name="id"
                    value={column.member.id}
                  /><input
                    type="hidden"
                    name="lockVersion"
                    value={column.member.lockVersion}
                  />
                  <input type="hidden" name="reviewDecision" value="" />
                  <div class="field">
                    <label for={`name-${column.member.id}`}>
                      {t('nameLabel')}
                    </label><input
                      id={`name-${column.member.id}`}
                      name="name"
                      value={column.member.name}
                      required
                    />
                  </div>
                  <div class="field">
                    <label for={`summary-${column.member.id}`}>
                      {t('conciseSummaryLabel')}
                    </label><textarea
                      id={`summary-${column.member.id}`}
                      name="summary"
                      rows="5"
                      required>{column.member.summary}</textarea
                    >
                  </div>
                  <div class="field team-biography-pair-editor">
                    <span class="field-label">
                      {t('completeBiographyLabel')}
                    </span><RichTextEditor
                      value={column.member.biographyHtml}
                      name="biographyHtml"
                      locale={column.locale}
                      variant="compact"
                    />
                  </div>
                  <div class="field">
                    <label for={`alt-${column.member.id}`}>
                      {t('portraitDescriptionLabel')}
                    </label><input
                      id={`alt-${column.member.id}`}
                      name="portraitAlt"
                      value={column.member.portraitAlt}
                      required
                    />
                  </div>
                  {#if column.member.sourceMemberId}
                    <label class="check-field">
                      <input
                        type="checkbox"
                        name="markTranslationReviewed"
                      /><span>{t('reviewedCurrentSource')}</span>
                    </label>
                    {#if reviewPending(column.member)}
                      <p class="translation-review-note">
                        {column.member.translationStatus === 'outdated'
                          ? t('sourceChangedAfterReview')
                          : t('translationNotReviewed')}
                      </p>
                    {/if}
                  {:else}
                    <label class="check-field">
                      <input
                        type="checkbox"
                        name="needsReview"
                        checked={column.member.needsReview}
                      /><span>{t('needsEditorialReview')}</span>
                    </label>
                  {/if}
                  <div class="editor-actions">
                    <button
                      class="button-secondary"
                      type="submit"
                      name="intent"
                      value="save"
                    >
                      {t('saveDraftInLanguage', {
                        language: localeName(column.locale)
                      })}
                    </button>
                    <button
                      class="button-primary"
                      type="submit"
                      name="intent"
                      value="publish"
                    >
                      {t('publish')}
                    </button>
                  </div>
                </form>
              {:else if column.counterpart && column.locale !== data.primaryLocale}
                <div class="team-missing-translation">
                  <Languages aria-hidden="true" />
                  <h4>
                    {t('noTranslationYet', {
                      language: localeName(column.locale)
                    })}
                  </h4>
                  <p>
                    {t('missingTranslationHelp')}
                  </p>
                  <form
                    method="POST"
                    action="?/createTranslation"
                    {@attach enhanceForm(saveEnhance)}
                  >
                    <input
                      type="hidden"
                      name="sourceId"
                      value={column.counterpart.id}
                    /><input
                      type="hidden"
                      name="sourceLockVersion"
                      value={column.counterpart.lockVersion}
                    /><input
                      type="hidden"
                      name="targetLocale"
                      value={column.locale}
                    /><button class="button-secondary" type="submit">
                      <Plus aria-hidden="true" />{t('createDraftInLanguage', {
                        language: localeName(column.locale)
                      })}
                    </button>
                  </form>
                </div>
              {:else}<p class="error-summary">
                  {t('missingOriginalRecord')}
                </p>{/if}
            </section>
          {/each}
        </div>
      {/if}
    </details>
  {/each}
</div>
