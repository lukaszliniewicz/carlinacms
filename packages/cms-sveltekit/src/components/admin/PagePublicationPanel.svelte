<script lang="ts">
  import { enhanceForm } from '../../forms';
  import {
    useInterfaceFormat,
    useInterfaceText,
    useServerText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { pagePublicationText } from './page-publication.text';

  type Schedule = {
    publishAt: string;
    snapshotLockVersion: number | null;
    error: string | null;
  };

  const {
    page,
    publication,
    lockVersion,
    unsaved,
    isLive,
    canPublish,
    translationReview,
    form,
    moved
  }: {
    page: { id: string; locale: string; slug: string };
    publication: {
      addressEditable: boolean;
      schedulable: boolean;
      schedule: Schedule | null;
      /** The schedule's version, which a schedule or cancel must name. */
      scheduleVersion: number;
    };
    /** The draft version the editor holds, which a request must match. */
    lockVersion: number;
    /** Unsaved or in-flight edits: neither panel acts on them. */
    unsaved: boolean;
    isLive: boolean;
    canPublish: boolean;
    /** For a translation: whether review is pending, and the site policy. */
    translationReview?: { pending: boolean; policy: string };
    form?: any;
    moved?: string | null;
  } = $props();

  const t = useInterfaceText(pagePublicationText);
  const serverText = useServerText();
  const format = useInterfaceFormat();

  let newSlug = $state('');
  const path = (slug: string) => `/${page.locale}${slug ? `/${slug}` : ''}`;
  const schedule = $derived(publication.schedule);
  const reviewBlocks = $derived(
    Boolean(translationReview?.pending) &&
      translationReview?.policy === 'required'
  );
  const reviewAdvisory = $derived(
    Boolean(translationReview?.pending) &&
      translationReview?.policy === 'advisory'
  );
  const result = (action: string) =>
    form?.publishing === action && form?.message ? form : undefined;
  type Submission = {
    formData: FormData;
    cancel: () => void;
  };
  // Confirmation runs in the enhance callback: preventing the submit event
  // does not stop an enhanced form, so declining has to cancel it there.
  const confirmMove = ({ cancel }: Submission) => {
    const target = path(newSlug.trim().toLowerCase());
    if (
      !window.confirm(
        isLive
          ? t('addressConfirmLive', { path: target })
          : t('addressConfirmDraft', { path: target })
      )
    )
      cancel();
  };
  // The browser knows the publisher's time zone; the server takes only a
  // time with an explicit offset.
  const prepareSchedule = ({ formData }: Submission) => {
    const local = formData.get('publishAt');
    if (typeof local === 'string' && local) {
      const at = new Date(local);
      if (!Number.isNaN(at.getTime()))
        formData.set('publishAtIso', at.toISOString());
    }
  };
  const confirmCancel = ({ cancel }: Submission) => {
    if (!window.confirm(t('cancelScheduleConfirm'))) cancel();
  };
</script>

{#snippet outcome(action: string)}
  {const item = $derived(result(action))}
  {#if item}
    <p
      class={{
        'warning-summary': item.success,
        'error-summary': !item.success
      }}
      role="status"
    >
      {serverText({
        message: item.message,
        code: item.code,
        params: item.params
      })}
    </p>
  {/if}
{/snippet}

<div class="page-publication-panels">
  {#if publication.addressEditable}
    <section class="editor-panel" aria-labelledby="page-address-title">
      <h2 id="page-address-title">{t('addressHeading')}</h2>
      {#if moved === 'redirected' || moved === 'draft'}
        <p class="warning-summary" role="status">
          {moved === 'redirected' ? t('movedRedirected') : t('movedDraft')}
        </p>
      {/if}
      {@render outcome('changeSlug')}
      <p class="page-address-current">
        <span>{t('currentAddress')}</span>
        <code>{path(page.slug)}</code>
      </p>
      {#if canPublish}
        <form
          method="POST"
          action="?/changeSlug"
          class="page-address-form"
          {@attach enhanceForm(confirmMove)}
        >
          <input type="hidden" name="pageId" value={page.id} />
          <input type="hidden" name="lockVersion" value={lockVersion} />
          <div class="field">
            <label for="page-new-slug">
              {t('newAddress', { code: page.locale })}
            </label>
            <input
              id="page-new-slug"
              name="slug"
              bind:value={newSlug}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              maxlength="180"
              autocomplete="off"
              spellcheck="false"
              required
              aria-describedby="page-address-help"
            />
          </div>
          <p class="field-help" id="page-address-help">
            {unsaved
              ? t('addressSaveFirst')
              : isLive
                ? t('addressHelpLive')
                : t('addressHelpDraft')}
            {t('otherLanguagesKeepAddress')}
          </p>
          <button
            class="button-secondary"
            type="submit"
            disabled={unsaved || !newSlug.trim() || newSlug === page.slug}
          >
            {t('changeAddress')}
          </button>
        </form>
      {/if}
    </section>
  {/if}

  {#if publication.schedulable}
    <section class="editor-panel" aria-labelledby="page-schedule-title">
      <h2 id="page-schedule-title">{t('scheduleHeading')}</h2>
      {@render outcome('schedule')}
      {@render outcome('cancelSchedule')}
      {#if schedule}
        <p class="schedule-state">
          {t('scheduledFor', { date: format.date(schedule.publishAt) })}
        </p>
        {#if schedule.snapshotLockVersion !== null && schedule.snapshotLockVersion !== lockVersion}
          <p class="field-help">{t('scheduleOlderSnapshot')}</p>
        {/if}
        {#if schedule.error}
          <p class="error-summary">
            {t('scheduleFailed', { error: schedule.error })}
          </p>
        {/if}
        {#if canPublish}
          <form
            method="POST"
            action="?/cancelSchedule"
            {@attach enhanceForm(confirmCancel)}
          >
            <input type="hidden" name="pageId" value={page.id} />
            <input type="hidden" name="lockVersion" value={lockVersion} />
            <input
              type="hidden"
              name="scheduleVersion"
              value={publication.scheduleVersion}
            />
            <button class="text-button" type="submit" disabled={unsaved}>
              {t('cancelSchedule')}
            </button>
          </form>
        {/if}
      {:else}
        <p class="schedule-state">{t('notScheduled')}</p>
      {/if}
      {#if canPublish}
        <form
          method="POST"
          action="?/schedule"
          class="page-schedule-form"
          {@attach enhanceForm(prepareSchedule)}
        >
          <input type="hidden" name="pageId" value={page.id} />
          <input type="hidden" name="lockVersion" value={lockVersion} />
          <input
            type="hidden"
            name="scheduleVersion"
            value={publication.scheduleVersion}
          />
          <input type="hidden" name="publishAtIso" />
          <div class="field">
            <label for="page-publish-at">{t('publishAtLocalTime')}</label>
            <input
              id="page-publish-at"
              type="datetime-local"
              name="publishAt"
              required
              aria-describedby="page-schedule-help"
            />
          </div>
          {#if reviewAdvisory}
            <label class="check-field">
              <input
                type="checkbox"
                name="reviewDecision"
                value="publish_anyway"
              />
              <span>{t('scheduleDespiteReview')}</span>
            </label>
          {/if}
          <p class="field-help" id="page-schedule-help">
            {reviewBlocks
              ? t('completeTranslationReview')
              : unsaved
                ? t('scheduleSaveFirst')
                : t('scheduleHelp')}
          </p>
          <button
            class="button-secondary"
            type="submit"
            disabled={unsaved || reviewBlocks}
          >
            {schedule ? t('reschedule') : t('schedule')}
          </button>
        </form>
      {:else}
        <p class="field-help">{t('publisherOnly')}</p>
      {/if}
    </section>
  {/if}
</div>

<style>
  .page-publication-panels {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
    gap: var(--space-4, 1rem);
    margin-block-start: var(--space-6, 1.5rem);
  }

  .page-publication-panels form {
    display: grid;
    gap: var(--space-3, 0.75rem);
    justify-items: start;
  }

  .page-publication-panels .field {
    justify-self: stretch;
  }

  .page-address-current {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5ch;
    align-items: baseline;
  }

  .page-address-current code {
    overflow-wrap: anywhere;
  }

  .schedule-state {
    font-weight: 600;
  }
</style>
