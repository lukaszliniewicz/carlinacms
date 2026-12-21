<script lang="ts">
  import { enhanceForm, type EnhanceSubmit } from '@carlinacms/sveltekit/forms';
  import { SvelteURLSearchParams, SvelteMap } from 'svelte/reactivity';
  import { cmsPath } from '@carlinacms/sveltekit/kit-compat';
  import { beforeNavigate } from '$app/navigation';
  import { onMount, untrack } from 'svelte';
  import { commonText } from '@carlinacms/sveltekit/i18n/common.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
  import { crmAdminText } from './crm-admin.text';

  type Name = {
    given?: string;
    family?: string;
    organization?: string;
    display?: string;
  };
  type Contact = {
    kind: 'email' | 'phone';
    value?: string;
    verified?: boolean;
  };
  type Address = {
    street?: string;
    locality?: string;
    region?: string;
    postalCode?: string;
    countryCode?: string;
    label?: string;
  };
  type Draft = {
    kind: 'person' | 'organization';
    names: Name[];
    contactPoints: Contact[];
    addresses: Address[];
  };
  type NoteDraft = { title: string; body: string };
  type AssociationLink = {
    direction: 'outgoing' | 'incoming';
    relationType: string;
    label: string;
    relatedPartyId: string;
    relatedDisplayName: string;
    relatedKind: 'person' | 'organization';
  };
  type RelationshipDraft = { targetPartyId: string; relationType: string };

  const { data, form }: { data: any; form?: any } = $props();
  const t = useInterfaceText(crmAdminText);
  const tc = useInterfaceText(commonText);
  const format = useInterfaceFormat();
  // Server and browser render the same text, and the zone is named.
  const utcTime: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short'
  };
  // Stored kind, state and reason values stay codes in the data; the words
  // shown are selected from the catalogue. Fallbacks keep the choices the
  // screen and the server repositories already made for an unknown value.
  const partyKindLabel = (kind: unknown) =>
    t(kind === 'person' ? 'person' : 'organisation');
  const partyStateKeys = {
    active: 'stateActive',
    restricted: 'stateRestricted',
    anonymized: 'stateAnonymised',
    merged: 'stateMerged'
  } as const;
  const partyStateLabel = (state: unknown) =>
    t(
      partyStateKeys[String(state ?? '') as keyof typeof partyStateKeys] ??
        'stateActive'
    );
  const interactionKindKeys = {
    note: 'interactionNote',
    email: 'email',
    phone: 'phone',
    meeting: 'interactionMeeting',
    system: 'interactionSystem'
  } as const;
  const interactionKindLabel = (kind: unknown) =>
    t(
      interactionKindKeys[
        String(kind ?? '') as keyof typeof interactionKindKeys
      ] ?? 'interactionNote'
    );
  const reasonKeys = {
    'exact-email': 'reasonExactEmail',
    'exact-phone': 'reasonExactPhone',
    'exact-source-key': 'reasonExactSourceKey',
    'normalized-name': 'reasonNormalisedName',
    'normalized-name-and-address': 'reasonNormalisedNameAndAddress'
  } as const;
  const candidateReasons = (codes: readonly string[] | undefined) =>
    format.list(
      (codes ?? []).flatMap((code) => {
        const key = reasonKeys[code as keyof typeof reasonKeys];
        return key ? [t(key)] : [];
      })
    );
  const emptyDraft = (): Draft => ({
    kind: 'person',
    names: [{ display: '' }],
    contactPoints: [],
    addresses: []
  });
  const toDraft = (party: any): Draft =>
    party
      ? {
          kind: party.kind,
          names: party.names.length
            ? party.names.map((name: Name) => ({ ...name }))
            : [{ display: '' }],
          contactPoints: party.contactPoints.map((contact: Contact) => ({
            ...contact
          })),
          addresses: party.addresses.map((address: Address) => ({ ...address }))
        }
      : emptyDraft();

  const initial = untrack(() => ({
    selected: data.selected,
    associations: data.associations,
    partyValues: form?.values,
    noteValues: form?.noteValues,
    tagValues: form?.tagValues,
    relationshipValues: form?.relationshipValues
  }));
  let newDraft = $state<Draft>(
    !initial.selected && initial.partyValues
      ? toDraft(initial.partyValues)
      : emptyDraft()
  );
  let editDraft = $state<Draft>(
    initial.selected
      ? toDraft(initial.partyValues ?? initial.selected)
      : emptyDraft()
  );
  let noteDraft = $state<NoteDraft>({
    title: initial.noteValues?.title ?? '',
    body: initial.noteValues?.body ?? ''
  });
  let tagDraft = $state<string[]>([
    ...(initial.tagValues?.tagKeys ??
      initial.associations?.tags?.map((tag: { key: string }) => tag.key) ??
      [])
  ]);
  let relationshipDraft = $state<RelationshipDraft[]>(
    (
      initial.relationshipValues?.relationships ??
      initial.associations?.outgoing?.map((link: AssociationLink) => ({
        targetPartyId: link.relatedPartyId,
        relationType: link.relationType
      })) ??
      []
    ).map((item: RelationshipDraft) => ({ ...item }))
  );
  let selectedId = $state<string | undefined>(initial.selected?.id);
  // Action values are ordinary objects. Keep their identity raw so Svelte's
  // deep proxying cannot make this hydration guard perpetually unequal.
  let hydratedValues = $state.raw<unknown>(initial.partyValues);
  let hydratedNoteValues = $state.raw<unknown>(initial.noteValues);
  let hydratedTagValues = $state.raw<unknown>(initial.tagValues);
  let hydratedRelationshipValues = $state.raw<unknown>(
    initial.relationshipValues
  );
  let partyDirty = $state(Boolean(initial.partyValues));
  let noteDirty = $state(Boolean(initial.noteValues));
  let tagDirty = $state(Boolean(initial.tagValues));
  let relationshipDirty = $state(Boolean(initial.relationshipValues));
  let tagRecoveryRequiresReview = $state(
    Boolean(initial.tagValues?.recoveryRequiresReview)
  );
  let relationshipRecoveryRequiresReview = $state(
    Boolean(initial.relationshipValues?.recoveryRequiresReview)
  );
  const dirty = $derived(
    partyDirty || noteDirty || tagDirty || relationshipDirty
  );

  $effect(() => {
    const submitted = form?.values;
    if (submitted && submitted !== hydratedValues) {
      hydratedValues = submitted;
      selectedId = data.selected?.id;
      if (data.selected) editDraft = toDraft(submitted);
      else newDraft = toDraft(submitted);
      partyDirty = true;
      return;
    }
    if (data.selected?.id !== selectedId) {
      selectedId = data.selected?.id;
      if (!submitted) editDraft = toDraft(data.selected);
      noteDraft = { title: '', body: '' };
      tagDraft =
        data.associations?.tags?.map((tag: { key: string }) => tag.key) ?? [];
      relationshipDraft =
        data.associations?.outgoing?.map((link: AssociationLink) => ({
          targetPartyId: link.relatedPartyId,
          relationType: link.relationType
        })) ?? [];
      partyDirty = false;
      noteDirty = false;
      tagDirty = false;
      relationshipDirty = false;
      tagRecoveryRequiresReview = false;
      relationshipRecoveryRequiresReview = false;
    }
  });

  $effect(() => {
    const submitted = form?.noteValues;
    if (submitted && submitted !== hydratedNoteValues) {
      hydratedNoteValues = submitted;
      noteDraft = { title: submitted.title ?? '', body: submitted.body ?? '' };
      noteDirty = true;
    }
  });

  $effect(() => {
    const submitted = form?.tagValues;
    if (submitted && submitted !== hydratedTagValues) {
      hydratedTagValues = submitted;
      tagDraft = [...(submitted.tagKeys ?? [])];
      tagDirty = true;
      tagRecoveryRequiresReview = Boolean(submitted.recoveryRequiresReview);
    }
  });

  $effect(() => {
    const submitted = form?.relationshipValues;
    if (submitted && submitted !== hydratedRelationshipValues) {
      hydratedRelationshipValues = submitted;
      relationshipDraft = (submitted.relationships ?? []).map(
        (item: RelationshipDraft) => ({ ...item })
      );
      relationshipDirty = true;
      relationshipRecoveryRequiresReview = Boolean(
        submitted.recoveryRequiresReview
      );
    }
  });

  function addName(draft: Draft) {
    draft.names = [...draft.names, { display: '' }];
    partyDirty = true;
  }
  function addContact(draft: Draft) {
    draft.contactPoints = [
      ...draft.contactPoints,
      { kind: 'email', value: '' }
    ];
    partyDirty = true;
  }
  function addAddress(draft: Draft) {
    draft.addresses = [...draft.addresses, { street: '', countryCode: '' }];
    partyDirty = true;
  }
  function remove<T>(items: T[], index: number, minimum = 1) {
    if (items.length <= minimum) return items;
    partyDirty = true;
    return items.filter((_, itemIndex) => itemIndex !== index);
  }
  function move<T>(items: T[], index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= items.length) return items;
    const copy = [...items];
    [copy[index], copy[next]] = [copy[next]!, copy[index]!];
    partyDirty = true;
    return copy;
  }
  type LinkOptions = {
    partyId?: string;
    cursor?: string;
    interactionCursor?: string;
    clearParty?: boolean;
  };
  function crmHref(options: LinkOptions = {}) {
    const query = new SvelteURLSearchParams();
    if (data.filters?.kind) query.set('kind', data.filters.kind);
    if (data.filters?.state) query.set('state', data.filters.state);
    if (data.filters?.limit) query.set('limit', data.filters.limit);
    if (!options.clearParty && options.partyId)
      query.set('partyId', options.partyId);
    if (options.cursor) query.set('cursor', options.cursor);
    if (options.interactionCursor)
      query.set('interactionCursor', options.interactionCursor);
    const serialized = query.toString();
    return serialized ? `/admin/crm?${serialized}` : '/admin/crm';
  }
  const saveEnhance: EnhanceSubmit =
    () =>
    async ({ result, update }) => {
      await update({ reset: false });
      if (result.type === 'success') partyDirty = false;
    };
  const createEnhance: EnhanceSubmit =
    ({ submitter }) =>
    async ({ result, update }) => {
      // Candidate lookup is non-mutating; leave the form visibly dirty. A
      // successful create is PRG navigation, so clear the guard before update
      // starts that navigation rather than prompting after a successful save.
      const created =
        submitter?.getAttribute('formaction') !== '?/findCandidates' &&
        (result.type === 'success' || result.type === 'redirect');
      if (created) partyDirty = false;
      await update({ reset: false });
    };
  const noteEnhance: EnhanceSubmit = ({ cancel }) => {
    if (
      (partyDirty || tagDirty || relationshipDirty) &&
      !window.confirm(t('noteReloadConfirm'))
    ) {
      cancel();
      return;
    }
    return async ({ result, update }) => {
      if (result.type === 'success' || result.type === 'redirect') {
        partyDirty = false;
        noteDirty = false;
      }
      await update({ reset: false });
    };
  };

  const associationEnhance: (kind: 'tags' | 'relationships') => EnhanceSubmit =
    (kind) =>
    ({ cancel }) => {
      const otherDirty =
        kind === 'tags'
          ? partyDirty || noteDirty || relationshipDirty
          : partyDirty || noteDirty || tagDirty;
      if (otherDirty && !window.confirm(t('associationReloadConfirm'))) {
        cancel();
        return;
      }
      return async ({ result, update }) => {
        if (result.type === 'success' || result.type === 'redirect') {
          partyDirty = false;
          noteDirty = false;
          tagDirty = false;
          relationshipDirty = false;
        }
        await update({ reset: false });
      };
    };

  function addTag(key: string) {
    if (tagDraft.includes(key)) return;
    tagDraft = [...tagDraft, key];
    tagDirty = true;
  }
  function removeTag(key: string) {
    tagDraft = tagDraft.filter((item) => item !== key);
    tagDirty = true;
  }
  function toggleTag(event: Event, key: string) {
    const input = event.currentTarget as HTMLInputElement;
    if (input.checked) addTag(key);
    else removeTag(key);
    tagRecoveryRequiresReview = false;
  }
  function addRelationship() {
    const first = data.associations?.relationshipTypeOptions?.[0]?.key ?? '';
    relationshipDraft = [
      ...relationshipDraft,
      { targetPartyId: '', relationType: first }
    ];
    relationshipDirty = true;
  }
  function removeRelationship(index: number) {
    relationshipDraft = relationshipDraft.filter(
      (_, itemIndex) => itemIndex !== index
    );
    relationshipDirty = true;
  }
  function relationshipParties() {
    const options = new SvelteMap<
      string,
      { id: string; displayName: string; kind: string }
    >();
    for (const party of data.page?.items ?? []) {
      if (party.id !== data.selected?.id && party.state === 'active')
        options.set(party.id, party);
    }
    for (const link of data.associations?.outgoing ?? []) {
      if (!options.has(link.relatedPartyId))
        options.set(link.relatedPartyId, {
          id: link.relatedPartyId,
          displayName: link.relatedDisplayName,
          kind: link.relatedKind
        });
    }
    return [...options.values()];
  }
  function mergeParty(partyId: string | undefined) {
    if (!partyId) return undefined;
    if (data.selected?.id === partyId) return data.selected;
    return (data.mergeCandidates ?? []).find(
      (party: { id: string }) => party.id === partyId
    );
  }

  beforeNavigate((navigation) => {
    if (dirty && !window.confirm(t('leavePageConfirm'))) navigation.cancel();
  });
  onMount(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
</script>

<svelte:head><title>{t('pageTitle')}</title></svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('privateWorkspace')}</p>
    <h1>{t('heading')}</h1>
    <p>
      {t('introduction')}
    </p>
  </div>
  <a
    class="button-secondary"
    href={cmsPath(crmHref({ clearParty: true }) as `/${string}`)}
  >
    {t('newParty')}
  </a>
</header>

{#if data.error}<p class="error-summary" role="alert">{data.error}</p>{/if}
<p class="form-status" aria-live="polite">{form?.message ?? ''}</p>
{#if form?.values?.recoveryTruncated}
  <p class="warning-summary" role="alert">
    {t('recoveryTruncatedValues')}
  </p>
{/if}
{#if form?.noteValues?.recoveryTruncated}
  <p class="warning-summary" role="alert">
    {t('recoveryTruncatedNote')}
  </p>
{/if}
{#if form?.tagValues?.recoveryTruncated || form?.relationshipValues?.recoveryTruncated}
  <p class="warning-summary" role="alert">
    {t('recoveryTruncatedAssociations')}
  </p>
{/if}
{#if form?.tagValues?.recoveryRequiresReview}
  <aside class="warning-summary" role="alert">
    <p>
      {t('tagRecoveryWarning')}
    </p>
    <details>
      <summary>{t('submittedTagKeys')}</summary>
      <ul>
        {#each form.tagValues.tagKeys ?? [] as key, index (index)}<li>
            <code>{key || t('emptyValue')}</code>
          </li>{/each}
      </ul>
    </details>
  </aside>
{/if}
{#if form?.relationshipValues?.recoveryRequiresReview}
  <aside class="warning-summary" role="alert">
    <p>
      {t('relationshipRecoveryWarning')}
    </p>
    <details>
      <summary>{t('submittedRelationships')}</summary>
      <ul>
        {#each form.relationshipValues.relationships ?? [] as relationship, index (index)}<li>
            <code>{relationship.relationType || t('emptyType')}</code> →
            <code>{relationship.targetPartyId || t('emptyParty')}</code>
          </li>{/each}
      </ul>
    </details>
  </aside>
{/if}

<div class="crm-admin-layout">
  <aside class="crm-directory" aria-label={t('directoryLabel')}>
    <header class="crm-directory-heading">
      <div>
        <p class="eyebrow">{t('directoryEyebrow')}</p>
        <h2>{t('partiesHeading')}</h2>
      </div>
      <span>{t('partiesShown', { count: data.page?.items?.length ?? 0 })}</span>
    </header>
    <form method="GET" class="crm-filters">
      <label>
        {t('kindLabel')}<select name="kind" value={data.filters?.kind ?? ''}>
          <option value="">{t('all')}</option><option value="person">
            {t('people')}
          </option><option value="organization">{t('organisations')}</option>
        </select>
      </label>
      <label>
        {t('stateLabel')}<select name="state" value={data.filters?.state ?? ''}>
          <option value="">{t('all')}</option><option value="active">
            {t('stateActive')}
          </option><option value="restricted">
            {t('stateRestricted')}
          </option><option value="anonymized">
            {t('stateAnonymised')}
          </option><option value="merged">{t('stateMerged')}</option>
        </select>
      </label>
      {#if data.filters?.limit}<input
          type="hidden"
          name="limit"
          value={data.filters.limit}
        />{/if}
      <button class="button-secondary" type="submit">{t('filter')}</button>
    </form>
    <nav aria-label={t('recordsLabel')}>
      <ul class="crm-party-list">
        {#each data.page?.items ?? [] as party (party.id)}
          <li>
            <a
              class={{ current: party.id === data.selected?.id }}
              href={cmsPath(crmHref({ partyId: party.id }) as `/${string}`)}
            >
              <span>
                <strong>{party.displayName}</strong><small>
                  {partyKindLabel(party.kind)}
                </small>
              </span><span class="crm-state" data-state={party.state}>
                {partyStateLabel(party.state)}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </nav>
    {#if data.page?.nextCursor}<a
        class="button-secondary"
        href={cmsPath(
          crmHref({ cursor: data.page.nextCursor }) as `/${string}`
        )}
      >
        {t('loadMore')}
      </a>{/if}
  </aside>

  <main class="crm-editor" aria-live="polite">
    {#if data.selected}
      <section aria-labelledby="crm-edit-heading">
        <header>
          <p class="eyebrow">{t('selectedPartyEyebrow')}</p>
          <h2 id="crm-edit-heading">{data.selected.displayName}</h2>
          <p>
            {t('selectedSummary', {
              kind: partyKindLabel(data.selected.kind),
              state: partyStateLabel(data.selected.state)
            })}
          </p>
        </header>
        {#if !data.selected.editable}<p class="crm-read-only" role="note">
            {t('readOnlyNote')}
          </p>{/if}
        {#if data.selected.state === 'merged'}
          <aside class="crm-merged-party" role="note">
            <strong>{t('mergedPartyHeading')}</strong>
            <p>
              {t('mergedPartyNote')}
            </p>
            {#if data.selected.canonicalPartyId}<a
                class="button-secondary"
                href={cmsPath(
                  crmHref({
                    partyId: data.selected.canonicalPartyId
                  }) as `/${string}`
                )}
              >
                {t('openSurvivingParty')}
              </a>{/if}
          </aside>
        {/if}
        <form
          method="POST"
          action="?/update"
          {@attach enhanceForm(saveEnhance)}
          oninput={() => (partyDirty = true)}
        >
          <input type="hidden" name="partyId" value={data.selected.id} />
          <input
            type="hidden"
            name="lockVersion"
            value={data.selected.version}
          />
          <fieldset disabled={!data.selected.editable}>
            {@render PartyFields(editDraft)}
          </fieldset>
          {#if data.selected.editable}<div class="editor-actions">
              <button class="button-primary" type="submit">
                {t('saveChanges')}
              </button><span>
                {partyDirty ? t('unsavedPartyChanges') : t('savedVersion')}
              </span>
            </div>{/if}
        </form>
      </section>
      {#if data.selected.state === 'active'}
        <section class="crm-timeline" aria-labelledby="crm-timeline-heading">
          <header>
            <p class="eyebrow">{t('privateTimelineEyebrow')}</p>
            <h2 id="crm-timeline-heading">{t('timelineHeading')}</h2>
            <p>
              {t('timelineIntroduction')}
            </p>
          </header>
          {#if data.interactionError}<p class="error-summary" role="alert">
              {data.interactionError}
            </p>{/if}
          <ol class="crm-interaction-list">
            {#each data.interactions?.items ?? [] as interaction (interaction.id)}
              <li>
                <header>
                  <strong>{interaction.title}</strong><small>
                    {interactionKindLabel(interaction.kind)} ·
                    <time datetime={interaction.occurredAt}>
                      {format.date(interaction.occurredAt, utcTime)}
                    </time>
                    · {interaction.actorId ?? t('systemActor')}
                  </small>
                </header>
                <p>{interaction.body}</p>
              </li>
            {:else}
              <li class="crm-empty-state">{t('noInteractions')}</li>
            {/each}
          </ol>
          {#if data.interactions?.nextCursor}<a
              class="button-secondary"
              href={cmsPath(
                crmHref({
                  partyId: data.selected.id,
                  interactionCursor: data.interactions.nextCursor
                }) as `/${string}`
              )}
            >
              {t('loadMore')}
            </a>{/if}
          <form
            method="POST"
            action="?/createInteraction"
            {@attach enhanceForm(noteEnhance)}
            oninput={() => (noteDirty = true)}
          >
            <input type="hidden" name="partyId" value={data.selected.id} />
            <input
              type="hidden"
              name="interactionRequestId"
              value={form?.noteValues?.interactionRequestId ??
                data.interactionRequestId}
            />
            <label>
              {t('noteTitle')}<input
                name="interactionTitle"
                bind:value={noteDraft.title}
                required
                maxlength="255"
              />
            </label>
            <label>
              {t('noteBody')}<textarea
                name="interactionBody"
                bind:value={noteDraft.body}
                required
                maxlength="12000"
                rows="5"></textarea>
            </label>
            <div class="editor-actions">
              <button class="button-primary" type="submit">
                {t('addNote')}
              </button><span>{noteDirty ? t('unsavedNote') : ''}</span>
            </div>
          </form>
        </section>
        {#if data.associationError && !data.associations}<p
            class="error-summary"
            role="alert"
          >
            {data.associationError}
          </p>{/if}
        {#if data.associations}
          <section
            class="crm-associations"
            aria-labelledby="crm-associations-heading"
          >
            <header>
              <p class="eyebrow">{t('privateAssociationsEyebrow')}</p>
              <h2 id="crm-associations-heading">{t('associationsHeading')}</h2>
              <p>
                {t('associationsIntroduction')}
              </p>
            </header>
            {#if data.associationError}<p class="error-summary" role="alert">
                {data.associationError}
              </p>{/if}
            {#if data.associations.configured}
              {#if data.associations.configurationDrift}
                <aside class="warning-summary" role="alert">
                  <p>
                    {t('configurationDriftWarning')}
                  </p>
                  {#if data.associations.configurationDrift.tagKeyCount}
                    <details>
                      <summary>
                        {t('legacyTagKeys', {
                          count:
                            data.associations.configurationDrift.tagKeyCount
                        })}
                      </summary>
                      <ul>
                        {#each data.associations.configurationDrift.tagKeys as key (key)}<li>
                            <code>{key}</code>
                          </li>{/each}
                      </ul>
                    </details>
                  {/if}
                  {#if data.associations.configurationDrift.outgoingRelationshipTypeCount}
                    <details>
                      <summary>
                        {t('legacyOutgoingRelationshipTypes', {
                          count:
                            data.associations.configurationDrift
                              .outgoingRelationshipTypeCount
                        })}
                      </summary>
                      <ul>
                        {#each data.associations.configurationDrift.outgoingRelationshipTypes as key (key)}<li>
                            <code>{key}</code>
                          </li>{/each}
                      </ul>
                    </details>
                  {/if}
                  {#if data.associations.configurationDrift.incomingRelationshipTypeCount}
                    <details>
                      <summary>
                        {t('legacyIncomingRelationshipTypes', {
                          count:
                            data.associations.configurationDrift
                              .incomingRelationshipTypeCount
                        })}
                      </summary>
                      <ul>
                        {#each data.associations.configurationDrift.incomingRelationshipTypes as key (key)}<li>
                            <code>{key}</code>
                          </li>{/each}
                      </ul>
                    </details>
                  {/if}
                </aside>
              {/if}
              {#if !data.associations.configurationDrift?.tagKeyCount}
                <form
                  method="POST"
                  action="?/replaceTags"
                  {@attach enhanceForm(associationEnhance('tags'))}
                  oninput={() => (tagDirty = true)}
                >
                  <input
                    type="hidden"
                    name="partyId"
                    value={data.selected.id}
                  />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={data.associations.version}
                  />
                  {#if tagRecoveryRequiresReview}
                    <input
                      type="hidden"
                      name="associationRecoveryRequired"
                      value="true"
                    />
                    <label class="check-field">
                      <input
                        type="checkbox"
                        name="associationRecoveryReviewed"
                        value="true"
                        required
                      />{t('tagReviewLabel')}
                    </label>
                  {/if}
                  <fieldset>
                    <legend>
                      {t('tagsLegend', { count: tagDraft.length })}
                    </legend>
                    {#each data.associations.tagOptions ?? [] as tag (tag.key)}
                      <label class="tag-option">
                        <input
                          type="checkbox"
                          name="tagKey"
                          value={tag.key}
                          checked={tagDraft.includes(tag.key)}
                          onchange={(event) => toggleTag(event, tag.key)}
                        />{tag.label}
                      </label>
                    {:else}<p class="crm-empty-state">
                        {t('noTagsConfigured')}
                      </p>{/each}
                  </fieldset>
                  <div class="editor-actions">
                    <button class="button-primary" type="submit">
                      {t('saveTags')}
                    </button><span>
                      {tagRecoveryRequiresReview
                        ? t('confirmTagReviewOrChange')
                        : tagDirty
                          ? t('unsavedTagChanges')
                          : ''}
                    </span>
                  </div>
                </form>
              {/if}
              {#if !data.associations.configurationDrift?.outgoingRelationshipTypeCount}
                <form
                  method="POST"
                  action="?/replaceRelationships"
                  {@attach enhanceForm(associationEnhance('relationships'))}
                  oninput={() => {
                    relationshipDirty = true;
                    relationshipRecoveryRequiresReview = false;
                  }}
                >
                  <input
                    type="hidden"
                    name="partyId"
                    value={data.selected.id}
                  />
                  <input
                    type="hidden"
                    name="lockVersion"
                    value={data.associations.version}
                  />
                  {#if relationshipRecoveryRequiresReview}
                    <input
                      type="hidden"
                      name="associationRecoveryRequired"
                      value="true"
                    />
                    <label class="check-field">
                      <input
                        type="checkbox"
                        name="associationRecoveryReviewed"
                        value="true"
                        required
                      />{t('relationshipReviewLabel')}
                    </label>
                  {/if}
                  <fieldset>
                    <legend>
                      {t('outgoingRelationshipsLegend', {
                        count: relationshipDraft.length
                      })}
                    </legend>
                    {#each relationshipDraft as relationship, index (relationship)}
                      <div class="crm-row association-row">
                        <label>
                          {t('relationshipLabel')}<select
                            name="relationshipType"
                            bind:value={relationship.relationType}
                          >
                            <option value="" disabled>
                              {t('chooseRelationship')}
                            </option>{#each data.associations.relationshipTypeOptions ?? [] as type (type.key)}<option
                                value={type.key}
                              >
                                {type.sourceLabel}
                              </option>{/each}
                          </select>
                        </label>
                        <label>
                          {t('activeParty')}<select
                            name="relationshipTargetPartyId"
                            bind:value={relationship.targetPartyId}
                          >
                            <option value="" disabled>
                              {t('chooseParty')}
                            </option>{#each relationshipParties() as party (party.id)}<option
                                value={party.id}
                              >
                                {t('partyWithKind', {
                                  name: party.displayName,
                                  kind: partyKindLabel(party.kind)
                                })}
                              </option>{/each}
                          </select>
                        </label>
                        <div class="row-actions">
                          <button
                            type="button"
                            onclick={() => removeRelationship(index)}
                          >
                            {t('removeRelationship')}
                          </button>
                        </div>
                      </div>
                    {:else}<p class="crm-empty-state">
                        {t('noOutgoingRelationships')}
                      </p>{/each}
                    <button
                      type="button"
                      class="button-secondary"
                      onclick={addRelationship}
                    >
                      {t('addRelationship')}
                    </button>
                  </fieldset>
                  <div class="editor-actions">
                    <button class="button-primary" type="submit">
                      {t('saveRelationships')}
                    </button><span>
                      {relationshipRecoveryRequiresReview
                        ? t('confirmRelationshipReviewOrChange')
                        : relationshipDirty
                          ? t('unsavedRelationshipChanges')
                          : ''}
                    </span>
                  </div>
                </form>
              {/if}
              <div class="crm-incoming">
                <h3>{t('incomingRelationshipsHeading')}</h3>
                <ul>
                  {#each data.associations.incoming ?? [] as link (`${link.relationType}:${link.relatedPartyId}`)}<li>
                      <strong>{link.label}</strong> · {link.relatedDisplayName}
                      <small>({partyKindLabel(link.relatedKind)})</small>
                    </li>{:else}<li class="crm-empty-state">
                      {t('noIncomingRelationships')}
                    </li>{/each}
                </ul>
              </div>
            {:else}
              <p class="crm-read-only" role="note">
                {t('associationsNotConfigured')}
              </p>
            {/if}
          </section>
        {/if}
        <section class="crm-merge" aria-labelledby="crm-merge-heading">
          <header>
            <p class="eyebrow">{t('irreversibleAdministrationEyebrow')}</p>
            <h2 id="crm-merge-heading">{t('mergeHeading')}</h2>
            <p>
              {t(
                data.selected.kind === 'person'
                  ? 'mergeIntroductionPerson'
                  : 'mergeIntroductionOrganisation'
              )}
            </p>
          </header>
          {#if form?.mergeReview}
            {const survivor = $derived(
              mergeParty(form.mergeReview.survivorPartyId)
            )}
            {const loser = $derived(mergeParty(form.mergeReview.loserPartyId))}
            <aside class="warning-summary" role="alert">
              <strong>{t('irreversibleAction')}</strong>
              {t('mergeReviewExpires', {
                date: format.date(form.mergeReview.expiresAt, utcTime)
              })}
            </aside>
            <div class="crm-merge-summary">
              <article>
                <h3>{t('survivingPartyHeading')}</h3>
                <p>
                  <strong>
                    {survivor?.displayName ?? t('activeParty')}
                  </strong><br />{t('kindVersionSummary', {
                    kind: partyKindLabel(survivor?.kind ?? data.selected.kind)
                  })}
                </p>
              </article>
              <article>
                <h3>{t('partyBeingMergedHeading')}</h3>
                <p>
                  <strong>{loser?.displayName ?? t('activeParty')}</strong><br
                  />{t('kindVersionSummary', {
                    kind: partyKindLabel(loser?.kind ?? data.selected.kind)
                  })}
                </p>
              </article>
            </div>
            <dl class="crm-merge-counts">
              <div>
                <dt>{t('namesLabel')}</dt>
                <dd>{format.number(form.mergeReview.counts?.names ?? 0)}</dd>
              </div>
              <div>
                <dt>{t('contactPointsLabel')}</dt>
                <dd>{format.number(form.mergeReview.counts?.contacts ?? 0)}</dd>
              </div>
              <div>
                <dt>{t('addressesLabel')}</dt>
                <dd>
                  {format.number(form.mergeReview.counts?.addresses ?? 0)}
                </dd>
              </div>
              <div>
                <dt>{t('sourcesLabel')}</dt>
                <dd>{format.number(form.mergeReview.counts?.sources ?? 0)}</dd>
              </div>
              <div>
                <dt>{t('tagsLabel')}</dt>
                <dd>{format.number(form.mergeReview.counts?.tags ?? 0)}</dd>
              </div>
              <div>
                <dt>{t('interactionsLabel')}</dt>
                <dd>
                  {format.number(form.mergeReview.counts?.interactions ?? 0)}
                </dd>
              </div>
            </dl>
            <form method="POST" action="?/applyMerge">
              <input
                type="hidden"
                name="selectedPartyId"
                value={data.selected.id}
              />
              <input
                type="hidden"
                name="candidatePartyId"
                value={form.mergeReview.survivorPartyId === data.selected.id
                  ? form.mergeReview.loserPartyId
                  : form.mergeReview.survivorPartyId}
              />
              <input
                type="hidden"
                name="survivorChoice"
                value={form.mergeReview.survivorPartyId === data.selected.id
                  ? 'selected'
                  : 'candidate'}
              />
              <input
                type="hidden"
                name="survivorPartyId"
                value={form.mergeReview.survivorPartyId}
              />
              <input
                type="hidden"
                name="loserPartyId"
                value={form.mergeReview.loserPartyId}
              />
              <input
                type="hidden"
                name="survivorExpectedVersion"
                value={form.mergeReview.survivorExpectedVersion}
              />
              <input
                type="hidden"
                name="loserExpectedVersion"
                value={form.mergeReview.loserExpectedVersion}
              />
              <input
                type="hidden"
                name="planHash"
                value={form.mergeReview.planHash}
              />
              <input
                type="hidden"
                name="reviewToken"
                value={form.mergeReview.reviewToken}
              />
              <input
                type="hidden"
                name="requestId"
                value={form.mergeReview.requestId}
              />
              <label class="check-field">
                <input
                  type="checkbox"
                  name="mergeAcknowledged"
                  value="true"
                  required
                />{t('mergeAcknowledgement')}
              </label>
              <div class="editor-actions">
                <button class="button-danger" type="submit">
                  {t('applyMerge')}
                </button>
              </div>
            </form>
          {:else}
            <form method="POST" action="?/prepareMerge">
              <input
                type="hidden"
                name="selectedPartyId"
                value={data.selected.id}
              />
              <input
                type="hidden"
                name="mergePrepareRequestId"
                value={form?.mergeValues?.prepareRequestId ??
                  data.mergePrepareRequestId}
              />
              <label>
                {t(
                  data.selected.kind === 'person'
                    ? 'mergeWithActivePerson'
                    : 'mergeWithActiveOrganisation'
                )}<select name="candidatePartyId" required>
                  <option
                    value=""
                    selected={!form?.mergeValues?.candidatePartyId}
                  >
                    {t('chooseActiveParty')}
                  </option>{#each data.mergeCandidates ?? [] as candidate (candidate.id)}{#if candidate.id !== data.selected.id}<option
                        value={candidate.id}
                        selected={form?.mergeValues?.candidatePartyId ===
                          candidate.id}
                      >
                        {t('candidateVersionOption', {
                          name: candidate.displayName
                        })}
                      </option>{/if}{/each}
                </select>
              </label>
              <fieldset>
                <legend>{t('survivingRecordLegend')}</legend><label
                  class="check-field"
                >
                  <input
                    type="radio"
                    name="survivorChoice"
                    value="selected"
                    checked={form?.mergeValues?.survivorChoice !== 'candidate'}
                  />{t('selectedPartyName', {
                    name: data.selected.displayName
                  })}
                </label><label class="check-field">
                  <input
                    type="radio"
                    name="survivorChoice"
                    value="candidate"
                    checked={form?.mergeValues?.survivorChoice === 'candidate'}
                  />{t('chosenCandidate')}
                </label>
              </fieldset>
              <div class="editor-actions">
                <button class="button-danger" type="submit">
                  {t('prepareMergeReview')}
                </button>
              </div>
            </form>
          {/if}
        </section>
      {/if}
    {:else}
      <section aria-labelledby="crm-new-heading">
        <header>
          <p class="eyebrow">{t('manualPartyEyebrow')}</p>
          <h2 id="crm-new-heading">{t('newRecordHeading')}</h2>
          <p>
            {t('newRecordIntroduction')}
          </p>
        </header>
        <form
          method="POST"
          action="?/create"
          {@attach enhanceForm(createEnhance)}
          oninput={() => (partyDirty = true)}
        >
          <input
            type="hidden"
            name="createRequestId"
            value={form?.values?.createRequestId ?? data.createRequestId}
          />
          {@render PartyFields(newDraft)}
          <div class="editor-actions">
            <button
              class="button-secondary"
              type="submit"
              formaction="?/findCandidates"
            >
              {t('checkExactDuplicates')}
            </button><button class="button-primary" type="submit">
              {t('createParty')}
            </button>
          </div>
        </form>
        {#if form?.data?.length}<section
            class="crm-candidates"
            aria-labelledby="crm-candidates-heading"
          >
            <h3 id="crm-candidates-heading">{t('possibleExactMatches')}</h3>
            <ul>
              {#each form.data as candidate (candidate.id)}<li>
                  <a
                    href={cmsPath(
                      crmHref({
                        partyId: candidate.id
                      }) as `/${string}`
                    )}
                  >
                    {candidate.displayName}
                  </a>
                  · {candidateReasons(candidate.reasonCodes)}
                </li>{/each}
            </ul>
          </section>{/if}
      </section>
    {/if}
  </main>
</div>

{#snippet PartyFields(draft: Draft)}
  <fieldset class="crm-party-fields">
    <legend>{t('partyLegend')}</legend><label>
      {t('typeLabel')}<select name="kind" bind:value={draft.kind}>
        <option value="person">{t('person')}</option><option
          value="organization"
        >
          {t('organisation')}
        </option>
      </select>
    </label>
  </fieldset>
  <fieldset class="crm-repeat">
    <legend>
      {t('namesLabel')}
    </legend>{#each draft.names as name, index (name)}<div class="crm-row">
        <label>
          {t('displayNameLabel')}<input
            name="nameDisplay"
            bind:value={name.display}
            autocomplete="name"
          />
        </label><label>
          {t('givenNameLabel')}<input
            name="nameGiven"
            bind:value={name.given}
            autocomplete="given-name"
          />
        </label><label>
          {t('familyNameLabel')}<input
            name="nameFamily"
            bind:value={name.family}
            autocomplete="family-name"
          />
        </label><label>
          {t('organisation')}<input
            name="nameOrganization"
            bind:value={name.organization}
            autocomplete="organization"
          />
        </label>
        <div class="row-actions">
          <button
            type="button"
            onclick={() => (draft.names = move(draft.names, index, -1))}
            disabled={index === 0}
          >
            {t('moveUp')}
          </button><button
            type="button"
            onclick={() => (draft.names = move(draft.names, index, 1))}
            disabled={index === draft.names.length - 1}
          >
            {t('moveDown')}
          </button><button
            type="button"
            onclick={() => (draft.names = remove(draft.names, index))}
          >
            {tc('remove')}
          </button>
        </div>
      </div>{/each}<button
      type="button"
      class="button-secondary"
      onclick={() => addName(draft)}
    >
      {t('addName')}
    </button>
  </fieldset>
  <fieldset class="crm-repeat">
    <legend>
      {t('contactPointsLabel')}
    </legend>{#each draft.contactPoints as contact, index (contact)}<div
        class="crm-row"
      >
        <label>
          {t('typeLabel')}<select name="contactKind" bind:value={contact.kind}>
            <option value="email">{t('email')}</option><option value="phone">
              {t('phone')}
            </option>
          </select>
        </label><label>
          {t('valueLabel')}<input
            name="contactValue"
            bind:value={contact.value}
            required
            autocomplete={contact.kind === 'email' ? 'email' : 'tel'}
          />
        </label><label class="check-field">
          <input
            type="checkbox"
            name={`contactVerified-${index}`}
            value="true"
            bind:checked={contact.verified}
          />{t('verifiedLabel')}
        </label>
        <div class="row-actions">
          <button
            type="button"
            onclick={() =>
              (draft.contactPoints = move(draft.contactPoints, index, -1))}
            disabled={index === 0}
          >
            {t('moveUp')}
          </button><button
            type="button"
            onclick={() =>
              (draft.contactPoints = move(draft.contactPoints, index, 1))}
            disabled={index === draft.contactPoints.length - 1}
          >
            {t('moveDown')}
          </button><button
            type="button"
            onclick={() =>
              (draft.contactPoints = remove(draft.contactPoints, index, 0))}
          >
            {tc('remove')}
          </button>
        </div>
      </div>{/each}<button
      type="button"
      class="button-secondary"
      onclick={() => addContact(draft)}
    >
      {t('addContact')}
    </button>
  </fieldset>
  <fieldset class="crm-repeat">
    <legend>
      {t('addressesLabel')}
    </legend>{#each draft.addresses as address, index (address)}<div
        class="crm-row"
      >
        <label>
          {t('streetLabel')}<input
            name="addressStreet"
            bind:value={address.street}
            required
            autocomplete="address-line1"
          />
        </label><label>
          {t('localityLabel')}<input
            name="addressLocality"
            bind:value={address.locality}
            autocomplete="address-level2"
          />
        </label><label>
          {t('regionLabel')}<input
            name="addressRegion"
            bind:value={address.region}
            autocomplete="address-level1"
          />
        </label><label>
          {t('postalCodeLabel')}<input
            name="addressPostalCode"
            bind:value={address.postalCode}
            autocomplete="postal-code"
          />
        </label><label>
          {t('countryCodeLabel')}<input
            name="addressCountryCode"
            bind:value={address.countryCode}
            required
            maxlength="2"
            autocomplete="country"
          />
        </label><label>
          {t('addressLabelField')}<input
            name="addressLabel"
            bind:value={address.label}
          />
        </label>
        <div class="row-actions">
          <button
            type="button"
            onclick={() => (draft.addresses = move(draft.addresses, index, -1))}
            disabled={index === 0}
          >
            {t('moveUp')}
          </button><button
            type="button"
            onclick={() => (draft.addresses = move(draft.addresses, index, 1))}
            disabled={index === draft.addresses.length - 1}
          >
            {t('moveDown')}
          </button><button
            type="button"
            onclick={() =>
              (draft.addresses = remove(draft.addresses, index, 0))}
          >
            {tc('remove')}
          </button>
        </div>
      </div>{/each}<button
      type="button"
      class="button-secondary"
      onclick={() => addAddress(draft)}
    >
      {t('addAddress')}
    </button>
  </fieldset>
{/snippet}

<style>
  .admin-page-heading {
    max-width: 92rem;
  }

  .crm-admin-layout {
    --crm-canvas: var(--cms-admin-canvas, #f5f6f8);
    --crm-panel: var(--cms-admin-panel, var(--admin-panel, #fff));
    --crm-ink: var(--cms-admin-ink, #211f25);
    --crm-muted: var(--cms-admin-muted, var(--admin-muted, #625d69));
    --crm-line: var(--cms-admin-line, var(--admin-border, #d9d4de));
    --crm-link: var(--cms-admin-link, #51406b);
    --crm-selected: var(
      --cms-admin-selected,
      var(--admin-accent-soft, #eef3ee)
    );
    --crm-subtle: var(--cms-admin-subtle, var(--crm-canvas));
    display: grid;
    max-width: 92rem;
    grid-template-columns: minmax(16rem, 0.72fr) minmax(0, 2fr);
    gap: clamp(1.25rem, 2.4vw, 2.5rem);
    align-items: start;
  }

  .crm-directory,
  .crm-editor > section {
    border: 1px solid var(--crm-line);
    border-radius: var(--cms-admin-radius, 0.75rem);
    background: var(--crm-panel);
    box-shadow: 0 0.8rem 2.5rem
      color-mix(in srgb, var(--crm-ink) 6%, transparent);
  }

  .crm-directory {
    position: sticky;
    top: 6rem;
    overflow: hidden;
  }

  .crm-directory-heading,
  .crm-editor > section > header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
  }

  .crm-directory-heading {
    padding: 1.25rem 1.25rem 1rem;
    border-bottom: 1px solid var(--crm-line);
  }

  .crm-directory-heading h2,
  .crm-editor h2,
  .crm-editor h3 {
    margin: 0;
    font-family: var(--cms-admin-heading-font, inherit);
    line-height: 1.1;
  }

  .crm-directory-heading h2 {
    font-size: 1.65rem;
  }

  .crm-directory-heading > span {
    color: var(--crm-muted);
    font-size: 0.72rem;
    font-weight: 750;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .crm-filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.8rem;
    padding: 1rem 1.25rem 1.15rem;
    border-bottom: 1px solid var(--crm-line);
    background: var(--crm-subtle);
  }

  .crm-filters .button-secondary {
    grid-column: 1 / -1;
  }

  .crm-party-list {
    margin: 0;
    padding: 0.45rem;
    list-style: none;
  }

  .crm-party-list a {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.8rem;
    padding: 0.85rem 0.8rem;
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.7);
    color: inherit;
    text-decoration: none;
  }

  .crm-party-list a:hover,
  .crm-party-list a:focus-visible {
    background: var(--crm-subtle);
  }

  .crm-party-list a.current {
    box-shadow: inset 3px 0 0 var(--crm-link);
    background: var(--crm-selected);
  }

  .crm-party-list a > span:first-child {
    display: grid;
    min-width: 0;
    gap: 0.16rem;
  }

  .crm-party-list strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .crm-state {
    padding: 0.23rem 0.42rem;
    border: 1px solid var(--crm-line);
    border-radius: 999px;
    color: var(--crm-muted);
    font-size: 0.63rem;
    font-weight: 780;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .crm-state[data-state='active'] {
    border-color: color-mix(
      in srgb,
      var(--cms-admin-success, #167447) 52%,
      var(--crm-line)
    );
    color: var(--cms-admin-success, #167447);
    background: var(--cms-admin-success-surface, var(--crm-panel));
  }

  .crm-directory > .button-secondary {
    margin: 0 1.25rem 1.25rem;
  }

  .crm-editor {
    display: grid;
    gap: 1.5rem;
  }

  .crm-editor > section {
    padding: clamp(1.25rem, 2.5vw, 2rem);
  }

  .crm-editor > section > header {
    margin-bottom: 1.5rem;
    padding-bottom: 1.25rem;
    border-bottom: 1px solid var(--crm-line);
  }

  .crm-editor > section > header > p:last-child {
    max-width: 34rem;
    margin: 0;
    color: var(--crm-muted);
    text-align: right;
  }

  .crm-editor form {
    display: grid;
    gap: 1.15rem;
  }

  fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 1rem;
    border: 1px solid var(--crm-line);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.85);
    background: color-mix(in srgb, var(--crm-panel) 78%, var(--crm-canvas) 22%);
  }

  legend {
    padding: 0 0.5rem;
    color: var(--crm-ink);
    font-family: var(--cms-admin-heading-font, inherit);
    font-size: 1.05rem;
    font-weight: 700;
  }

  .crm-party-fields label {
    max-width: 18rem;
  }

  .crm-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11.5rem, 1fr));
    gap: 0.85rem;
    margin-bottom: 0.85rem;
    padding: 1rem;
    border: 1px solid var(--crm-line);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.7);
    background: var(--crm-panel);
  }

  label {
    display: grid;
    min-width: 0;
    gap: 0.4rem;
    color: var(--crm-muted);
    font-size: 0.76rem;
    font-weight: 760;
    letter-spacing: 0.025em;
  }

  input:not([type='checkbox'], [type='radio']),
  select,
  textarea {
    width: 100%;
    min-width: 0;
    min-height: 2.8rem;
    padding: 0.68rem 0.75rem;
    border: 1px solid var(--crm-line);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.62);
    color: var(--crm-ink);
    background: var(--crm-canvas);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 540;
    letter-spacing: normal;
  }

  textarea {
    min-height: 8rem;
    resize: vertical;
  }

  input::placeholder,
  textarea::placeholder {
    color: var(--crm-muted);
    opacity: 0.8;
  }

  input:not([type='checkbox'], [type='radio']):hover,
  select:hover,
  textarea:hover {
    border-color: var(--crm-muted);
  }

  input:not([type='checkbox'], [type='radio']):focus,
  select:focus,
  textarea:focus {
    border-color: var(--cms-admin-focus, var(--crm-link));
    outline: 2px solid
      color-mix(
        in srgb,
        var(--cms-admin-focus, var(--crm-link)) 25%,
        transparent
      );
    outline-offset: 1px;
  }

  input:is([type='checkbox'], [type='radio']) {
    width: 1.15rem;
    height: 1.15rem;
    accent-color: var(--cms-admin-accent, var(--crm-link));
  }

  .check-field,
  .tag-option {
    display: flex;
    grid-template-columns: auto 1fr;
    align-items: flex-start;
    gap: 0.55rem;
    color: var(--crm-ink);
    font-size: 0.86rem;
    font-weight: 570;
    letter-spacing: normal;
  }

  small,
  .crm-empty-state,
  .editor-actions > span {
    color: var(--crm-muted);
  }

  .row-actions,
  .editor-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
  }

  .row-actions {
    grid-column: 1 / -1;
    padding-top: 0.15rem;
  }

  .row-actions button {
    min-height: 2.1rem;
    padding: 0.35rem 0.58rem;
    border: 1px solid var(--crm-line);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.55);
    color: var(--crm-muted);
    background: transparent;
    font: inherit;
    font-size: 0.72rem;
    font-weight: 720;
    cursor: pointer;
  }

  .row-actions button:hover:not(:disabled),
  .row-actions button:focus-visible:not(:disabled) {
    border-color: var(--crm-link);
    color: var(--crm-link);
    background: var(--crm-selected);
  }

  .row-actions button:disabled {
    cursor: not-allowed;
    opacity: 0.42;
  }

  .editor-actions {
    justify-content: flex-end;
    margin-top: 0.25rem;
    padding-top: 1rem;
    border-top: 1px solid var(--crm-line);
  }

  .crm-read-only,
  .crm-merged-party {
    margin: 1rem 0;
    padding: 0.9rem 1rem;
    border-inline-start: 4px solid var(--cms-admin-warning, #926200);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.7);
    background: var(--cms-admin-warning-surface, var(--crm-subtle));
  }

  .crm-timeline,
  .crm-associations,
  .crm-merge {
    margin-top: 1.5rem;
  }

  .crm-interaction-list {
    display: grid;
    gap: 0.75rem;
    margin: 1rem 0;
    padding: 0;
    list-style: none;
  }

  .crm-interaction-list li,
  .crm-merge-summary article,
  .crm-merge-counts,
  .crm-incoming {
    padding: 1rem;
    border: 1px solid var(--crm-line);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.7);
    background: var(--crm-subtle);
  }

  .crm-interaction-list header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 1rem;
  }

  .crm-interaction-list p {
    white-space: pre-wrap;
  }

  .association-row {
    align-items: end;
  }

  .crm-incoming {
    margin-top: 1rem;
  }

  .crm-incoming ul {
    padding-inline-start: 1.2rem;
  }

  .crm-merge {
    border-color: color-mix(
      in srgb,
      var(--cms-admin-danger, #a32638) 68%,
      var(--crm-line)
    ) !important;
  }

  .crm-merge-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin: 1rem 0;
  }

  .crm-merge-counts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
    gap: 0.75rem;
    margin: 1rem 0;
  }

  .crm-merge-counts div {
    display: grid;
    gap: 0.15rem;
  }

  .crm-merge-counts dt {
    color: var(--crm-muted);
    font-size: 0.75rem;
  }

  .crm-merge-counts dd {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 780;
  }

  .button-danger {
    min-height: 2.65rem;
    padding: 0.6rem 0.9rem;
    border: 1px solid var(--cms-admin-danger, #a32638);
    border-radius: calc(var(--cms-admin-radius, 0.75rem) * 0.7);
    color: var(--cms-admin-danger, #a32638);
    background: var(--cms-admin-danger-surface, var(--crm-panel));
    font: inherit;
    font-size: 0.82rem;
    font-weight: 750;
    cursor: pointer;
  }

  @media (max-width: 1100px) {
    .crm-admin-layout {
      grid-template-columns: 1fr;
    }

    .crm-directory {
      position: static;
    }
  }

  @media (max-width: 640px) {
    .admin-page-heading,
    .crm-directory-heading,
    .crm-editor > section > header {
      align-items: flex-start;
      flex-direction: column;
    }

    .crm-editor > section > header > p:last-child {
      text-align: left;
    }

    .crm-filters,
    .crm-merge-summary {
      grid-template-columns: 1fr;
    }

    .crm-editor > section {
      padding: 1rem;
    }

    .editor-actions {
      align-items: stretch;
      flex-direction: column;
    }

    .editor-actions :global(.button-primary),
    .editor-actions :global(.button-secondary),
    .editor-actions .button-danger {
      width: 100%;
    }
  }
</style>
