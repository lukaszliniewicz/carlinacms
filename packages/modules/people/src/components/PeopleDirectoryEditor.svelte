<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import { beforeNavigate } from '$app/navigation';
  import {
    ChevronDown,
    ChevronUp,
    GripVertical,
    Pencil,
    Plus,
    Save,
    Trash2,
    X
  } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import type {
    LocaleCode,
    SiteLocale,
    TranslationReviewPolicy
  } from '@carlinacms/core/content-types';
  import type { PersonRecord } from '../types';
  import {
    fallbackLocaleMessages,
    type LocaleMessages
  } from '@carlinacms/sveltekit/i18n/messages';
  import { withPeopleLocaleMessages } from '../messages';
  import MediaPicker, {
    type MediaPickerAsset
  } from '@carlinacms/sveltekit/components/admin/MediaPicker.svelte';
  import RichTextEditor from '@carlinacms/sveltekit/components/admin/RichTextEditor.svelte';
  import ResponsiveImage from '@carlinacms/sveltekit/components/ResponsiveImage.svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { peopleText } from './people.text';

  const {
    members,
    sourceMembers = [],
    locale,
    locales = [],
    primaryLocale = 'en',
    translationReviewPolicy = 'advisory',
    messages = fallbackLocaleMessages(locale),
    editMode = false,
    isAdmin = false,
    canPublish
  }: {
    members: PersonRecord[];
    sourceMembers?: PersonRecord[];
    locale: LocaleCode;
    locales?: SiteLocale[];
    primaryLocale?: string;
    translationReviewPolicy?: TranslationReviewPolicy;
    messages?: LocaleMessages;
    editMode?: boolean;
    isAdmin?: boolean;
    /** Publishers and administrators. Defaults to `isAdmin`. */
    canPublish?: boolean;
  } = $props();
  const t = useInterfaceText(peopleText);
  const common = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  // Languages are named in the interface language; a site's own name is the
  // fallback for a language the browser cannot name.
  const localeName = (code: string) => {
    const name = format.languageName(code);
    return name === code
      ? (locales.find((item) => item.code === code)?.nativeName ?? name)
      : name;
  };
  const resolvedMessages = $derived(withPeopleLocaleMessages(messages, locale));
  const initialMembers = untrack(() => members);
  const initialSourceMembers = untrack(() => sourceMembers);
  let localMembers = $state(initialMembers.map((member) => ({ ...member })));
  let localSourceMembers = $state(
    initialSourceMembers.map((member) => ({ ...member }))
  );
  let draft = $state<PersonRecord | null>(null);
  let isNew = $state(false);
  let busy = $state(false);
  let message = $state('');
  let teamDialog = $state<HTMLDialogElement>();
  let draggingIndex = $state<number | null>(null);
  let dropIndex = $state<number | null>(null);
  let orderSaveInFlight = false;
  let orderSaveQueued = false;
  let orderRevision = 0;
  let creatingTranslationId = $state<string | null>(null);
  let draftBaseline = $state('');
  const sourceLocale = $derived(locale === primaryLocale);
  const translatedGroupIds = $derived(
    new Set(
      localMembers.map((member) => member.translationGroupId ?? member.id)
    )
  );
  const missingSourceMembers = $derived(
    localSourceMembers.filter(
      (member) =>
        !translatedGroupIds.has(member.translationGroupId ?? member.id)
    )
  );

  const showModal = (node: HTMLDialogElement) => {
    node.showModal();
    return {};
  };
  const draftFingerprint = (member: PersonRecord | null) =>
    member
      ? JSON.stringify({
          name: member.name,
          summary: member.summary,
          biographyHtml: member.biographyHtml,
          portraitMediaId: member.portraitMediaId,
          alt: member.alt,
          needsReview: member.needsReview
        })
      : '';
  const draftDirty = $derived(
    Boolean(draft && draftFingerprint(draft) !== draftBaseline)
  );
  const closeEditor = () => {
    if (draftDirty && !window.confirm(t('closeEditorDiscardConfirm'))) return;
    teamDialog?.close();
  };
  const cancelEditorClose = (event: Event) => {
    if (!draftDirty || window.confirm(t('closeEditorDiscardConfirm'))) return;
    event.preventDefault();
  };
  const editorClosed = () => {
    draft = null;
    draftBaseline = '';
    isNew = false;
  };

  const openMember = (member: PersonRecord) => {
    draft = { ...member };
    draftBaseline = draftFingerprint(draft);
    isNew = false;
    message = '';
  };
  const addMember = () => {
    draft = {
      id: 'new',
      locale,
      name: '',
      summary: '',
      biographyHtml: '<p></p>',
      image: '',
      imageWidth: 350,
      imageHeight: 350,
      alt: '',
      order: localMembers.length + 1,
      portraitMediaId: '',
      lockVersion: 1,
      status: 'draft',
      needsReview: false,
      translationStatus: 'current'
    };
    draftBaseline = draftFingerprint(draft);
    isNew = true;
    message = '';
  };
  const choosePortrait = (asset: MediaPickerAsset) => {
    if (!draft) return;
    draft.portraitMediaId = asset.id;
    draft.image = asset.src;
    draft.imageWidth = asset.width ?? 350;
    draft.imageHeight = asset.height ?? 350;
    if (!draft.alt) draft.alt = asset.localizations[locale] ?? '';
  };
  const saveMember = async (intent: 'save' | 'publish') => {
    if (!draft) return;
    let reviewDecision: '' | 'publish_anyway' = '';
    if (
      intent === 'publish' &&
      draft.sourceMemberId &&
      (draft.needsReview || draft.translationStatus !== 'current')
    ) {
      if (translationReviewPolicy === 'required') {
        window.alert(t('publishTranslationRequiredAlert'));
        return;
      }
      if (translationReviewPolicy === 'advisory') {
        if (!window.confirm(t('publishAnywayConfirm'))) return;
        reviewDecision = 'publish_anyway';
      }
    }
    busy = true;
    message = '';
    try {
      const endpoint = isNew
        ? '/api/admin/team'
        : `/api/admin/team/${draft.id}`;
      const response = await fetch(endpoint, {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locale,
          name: draft.name,
          summary: draft.summary,
          biographyHtml: draft.biographyHtml,
          portraitMediaId: draft.portraitMediaId,
          portraitAlt: draft.alt,
          needsReview: Boolean(draft.needsReview),
          markTranslationReviewed: Boolean(
            draft.sourceMemberId && !draft.needsReview
          ),
          ...(reviewDecision ? { reviewDecision } : {}),
          lockVersion: draft.lockVersion,
          intent
        })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('saveMemberFallback'));
      const saved = data.member as PersonRecord;
      localMembers = isNew
        ? [...localMembers, saved]
        : localMembers.map((member) =>
            member.id === saved.id ? saved : member
          );
      draft = null;
      draftBaseline = '';
      isNew = false;
      message = data.message;
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('saveMemberFallback');
    } finally {
      busy = false;
    }
  };
  const queueOrderSave = async () => {
    if (orderSaveInFlight) {
      orderSaveQueued = true;
      return;
    }
    orderSaveInFlight = true;
    try {
      do {
        orderSaveQueued = false;
        const submittedRevision = orderRevision;
        const submitted = localMembers.map((member) => ({
          id: member.id,
          lockVersion: member.lockVersion
        }));
        const response = await fetch('/api/admin/team', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ locale, items: submitted })
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.message ?? t('saveOrderFallback'));
        for (const item of data.items ?? []) {
          const member = localMembers.find(
            (candidate) => candidate.id === item.id
          );
          if (member) member.lockVersion = item.lockVersion;
        }
        message = data.message;
        if (submittedRevision !== orderRevision) orderSaveQueued = true;
      } while (orderSaveQueued);
    } catch (cause) {
      orderSaveQueued = false;
      message = t('saveOrderFailedReload', {
        message: cause instanceof Error ? cause.message : t('saveOrderFallback')
      });
    } finally {
      orderSaveInFlight = false;
    }
  };
  const moveMember = async (index: number, amount: -1 | 1) => {
    const target = index + amount;
    if (target < 0 || target >= localMembers.length) return;
    const next = [...localMembers];
    [next[index], next[target]] = [next[target], next[index]];
    localMembers = next.map((member, order) => ({
      ...member,
      order: order + 1
    }));
    message = '';
    orderRevision += 1;
    await queueOrderSave();
  };
  const dropMember = async (targetIndex: number) => {
    if (draggingIndex === null || draggingIndex === targetIndex) {
      draggingIndex = null;
      dropIndex = null;
      return;
    }
    const next = [...localMembers];
    const [moved] = next.splice(draggingIndex, 1);
    next.splice(targetIndex, 0, moved);
    localMembers = next.map((member, order) => ({
      ...member,
      order: order + 1
    }));
    draggingIndex = null;
    dropIndex = null;
    message = '';
    orderRevision += 1;
    await queueOrderSave();
  };
  const createTranslation = async (source: PersonRecord) => {
    creatingTranslationId = source.id;
    message = '';
    try {
      const response = await fetch(
        `/api/admin/team/${source.id}/translations`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            locale,
            sourceLockVersion: source.lockVersion
          })
        }
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('createTranslationFallback'));
      localMembers = [...localMembers, data.member].sort(
        (a, b) => a.order - b.order
      );
      localSourceMembers = localSourceMembers.map((member) =>
        member.id === source.id
          ? { ...member, lockVersion: data.sourceLockVersion }
          : member
      );
      message = data.message;
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('createTranslationFallback');
    } finally {
      creatingTranslationId = null;
    }
  };
  const removeMember = async (member: PersonRecord) => {
    if (!window.confirm(t('removePersonConfirm', { name: member.name })))
      return;
    message = '';
    try {
      const response = await fetch(`/api/admin/team/${member.id}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lockVersion: member.lockVersion })
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.message ?? t('removeMemberFallback'));
      localMembers = localMembers.filter((item) => item.id !== member.id);
      message = data.message;
    } catch (cause) {
      message =
        cause instanceof Error ? cause.message : t('removeMemberFallback');
    }
  };

  beforeNavigate((navigation) => {
    if (draftDirty && !window.confirm(t('leavePageDiscardConfirm')))
      navigation.cancel();
  });
  onMount(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!draftDirty) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
</script>

<section class="team-list" aria-labelledby="team-list-heading">
  <h2 id="team-list-heading" class="visually-hidden">
    {resolvedMessages.teamMembers}
  </h2>
  {#if editMode}
    <div class="team-inline-heading">
      <div>
        <span class="eyebrow">{t('editTeam')}</span>
        <p>{t('editTeamHelp')}</p>
      </div>
      {#if sourceLocale}<button
          class="button-primary"
          type="button"
          onclick={addMember}
        >
          <Plus aria-hidden="true" />{t('addMember')}
        </button>{/if}
    </div>
    {#if message}<p class="form-status team-editor-status" aria-live="polite">
        {message}
      </p>{/if}
    {#if !sourceLocale && missingSourceMembers.length}
      <section
        class="team-missing-translations"
        aria-labelledby="team-missing-translations-heading"
      >
        <h3 id="team-missing-translations-heading">
          {t('missingTeamTranslations', { language: localeName(locale) })}
        </h3>
        <p>
          {t('missingTeamTranslationsHelp')}
        </p>
        <div>
          {#each missingSourceMembers as source (source.id)}
            <button
              class="button-secondary"
              type="button"
              onclick={() => createTranslation(source)}
              disabled={creatingTranslationId === source.id}
            >
              <Plus aria-hidden="true" />{creatingTranslationId === source.id
                ? t('creating')
                : t('translatePerson', { name: source.name })}
            </button>
          {/each}
        </div>
      </section>
    {/if}
  {/if}
  {#each localMembers as member, index (member.id)}
    <article
      class={[
        'team-card',
        {
          'team-card-editing': editMode,
          'team-card-drop-target': dropIndex === index
        }
      ]}
      ondragover={(event) => {
        if (editMode) {
          event.preventDefault();
          dropIndex = index;
        }
      }}
      ondrop={(event) => {
        event.preventDefault();
        void dropMember(index);
      }}
    >
      {#if editMode}
        <div
          class="team-card-editor"
          aria-label={t('editControlsFor', { name: member.name })}
        >
          <button
            class="team-drag-handle"
            type="button"
            draggable="true"
            ondragstart={() => {
              draggingIndex = index;
              dropIndex = index;
            }}
            ondragend={() => {
              draggingIndex = null;
              dropIndex = null;
            }}
          >
            <GripVertical aria-hidden="true" /><span class="visually-hidden">
              {t('dragToReorder', { name: member.name })}
            </span>
          </button>
          <button
            type="button"
            onclick={() => moveMember(index, -1)}
            disabled={index === 0}
          >
            <ChevronUp aria-hidden="true" /><span class="visually-hidden">
              {t('moveUp', { name: member.name })}
            </span>
          </button>
          <button
            type="button"
            onclick={() => moveMember(index, 1)}
            disabled={index === localMembers.length - 1}
          >
            <ChevronDown aria-hidden="true" /><span class="visually-hidden">
              {t('moveDown', { name: member.name })}
            </span>
          </button>
          <button type="button" onclick={() => openMember(member)}>
            <Pencil aria-hidden="true" /><span class="visually-hidden">
              {t('editPerson', { name: member.name })}
            </span>
          </button>
          {#if isAdmin}<button
              class="danger"
              type="button"
              onclick={() => removeMember(member)}
            >
              <Trash2 aria-hidden="true" /><span class="visually-hidden">
                {t('removePerson', { name: member.name })}
              </span>
            </button>{/if}
        </div>
      {/if}
      <figure>
        <ResponsiveImage
          src={member.image}
          source={member.imageMedia}
          alt={member.alt}
          width={member.imageWidth}
          height={member.imageHeight}
          sizes="(min-width: 760px) 220px, 40vw"
        />
        {#if member.credit}<figcaption>
            {resolvedMessages.photo}: {member.credit}
          </figcaption>{/if}
        {#if member.creditPending}<figcaption class="credit-pending">
            {t('creditAwaitingConfirmation')}
          </figcaption>{/if}
      </figure>
      <div>
        <h2>{member.name}</h2>
        {#if editMode && member.status === 'draft'}<span class="draft-badge">
            {t('statusDraft')}
          </span>{/if}
        <p>{member.summary}</p>
        {#if member.needsReview}<p class="review-note">
            {member.translationStatus === 'outdated'
              ? t('sourceChangedUpdateTranslation')
              : t('translationAwaitingReview')}
          </p>{/if}
        <details>
          <summary
            aria-label={`${resolvedMessages.readBiography}: ${member.name}`}
          >
            {resolvedMessages.readBiography} — {member.name}
          </summary>
          <div class="biography">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- People biography HTML follows the server sanitization contract. -->
            {@html member.biographyHtml}
          </div>
        </details>
      </div>
    </article>
  {/each}
</section>

{#if draft}
  <dialog
    bind:this={teamDialog}
    {@attach fromAction(showModal)}
    class="content-block-dialog team-editor-dialog"
    aria-labelledby="team-editor-heading"
    oncancel={cancelEditorClose}
    onclose={editorClosed}
    onclick={(event) => {
      if (event.target === event.currentTarget) closeEditor();
    }}
  >
    <div class="content-block-card">
      <header>
        <div>
          <span class="eyebrow">
            {isNew ? t('newTeamMember') : t('teamMember')}
          </span>
          <h2 id="team-editor-heading">
            {isNew
              ? t('addPersonHeading')
              : t('editPerson', { name: draft.name })}
          </h2>
          <p>
            {t('editorHelp')}
          </p>
        </div>
        <button type="button" onclick={closeEditor}>
          <X aria-hidden="true" /><span class="visually-hidden">
            {t('closeTeamEditor')}
          </span>
        </button>
      </header>
      <div class="team-editor-grid">
        <div>
          <div class="field">
            <label for="team-name">{t('nameLabel')}</label><input
              id="team-name"
              bind:value={draft.name}
              required
            />
          </div>
          <div class="field">
            <label for="team-summary">
              {t('conciseSummaryLabel')}
            </label><textarea
              id="team-summary"
              bind:value={draft.summary}
              rows="5"
              required></textarea>
          </div>
          <div class="field">
            <label for="team-alt">{t('portraitDescriptionLabel')}</label><input
              id="team-alt"
              bind:value={draft.alt}
              required
            />
          </div>
          {#if draft.sourceMemberId}<label class="check-field">
              <input type="checkbox" bind:checked={draft.needsReview} /><span>
                {t('translationStillNeedsReview')}
              </span>
            </label>{/if}
        </div>
        <div>
          <span class="field-label">{t('portraitLabel')}</span>
          {#if draft.image}<img
              class="team-editor-portrait"
              src={draft.image}
              alt=""
            />{/if}
          <MediaPicker
            onchoose={choosePortrait}
            selectedIds={draft.portraitMediaId ? [draft.portraitMediaId] : []}
            sourceLocale={primaryLocale}
            targetLocale={locale}
            {locales}
            compact
          />
        </div>
      </div>
      <div class="field team-biography-editor">
        <span class="field-label">
          {t('completeBiographyLabel')}
        </span><RichTextEditor
          value={draft.biographyHtml}
          {locale}
          variant="compact"
          onchange={(html) => {
            if (draft) draft.biographyHtml = html;
          }}
        />
      </div>
      {#if message}<p class="form-status" aria-live="polite">{message}</p>{/if}
      <div class="team-editor-actions">
        <button
          class="button-secondary"
          type="button"
          onclick={() => saveMember('save')}
          disabled={busy}
        >
          <Save aria-hidden="true" />{busy ? common('saving') : t('saveDraft')}
        </button>{#if canPublish ?? isAdmin}<button
            class="button-primary"
            type="button"
            onclick={() => saveMember('publish')}
            disabled={busy}
          >
            <Save aria-hidden="true" />{t('saveAndPublish')}
          </button>{/if}
      </div>
    </div>
  </dialog>
{/if}
