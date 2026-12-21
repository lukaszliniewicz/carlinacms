<script lang="ts">
  import { enhanceForm } from '../../forms';
  import { Images, RotateCcw, Save } from '@lucide/svelte';
  import { untrack } from 'svelte';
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
  import MediaPicker, { type MediaPickerAsset } from './MediaPicker.svelte';
  import { brandText } from './brand.text';
  import { mediaPickerText } from './media-picker.text';

  const t = useInterfaceText(brandText);
  const serverText = useServerText();
  const defaultLabel = useDefaultLabel();
  const roleLabel = (role: any) =>
    defaultLabel(
      `brand.role.${String(role.id).replaceAll('-', '_')}`,
      role.label
    );
  const roleDescription = (role: any) =>
    defaultLabel(
      `brand.role.${String(role.id).replaceAll('-', '_')}_description`,
      role.description
    );
  // A role id, or a role label that still equals the engine default,
  // becomes the default label in the interface language; a label the
  // site wrote itself is shown as it is.
  const displayParams = (issue: any, params: any) => {
    if (!params || typeof params !== 'object') return params;
    if (typeof params.label !== 'string') return params;
    const roleId = String(issue?.path ?? '').split('.')[1];
    if (!roleId) return params;
    const code = `brand.role.${roleId.replaceAll('-', '_')}`;
    const english = serverTextCatalogue.en[code];
    const next = { ...params };
    next.label =
      typeof english === 'string' &&
      (params.label === english || params.label === roleId)
        ? defaultLabel(code, english)
        : defaultLabel(code, params.label);
    return next;
  };
  const issueText = (issue: any) =>
    serverText({
      message: issue.message,
      code: serverCode('brand', issue.code),
      params: displayParams(issue, serverTextParts(issue).params)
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
  const tm = useInterfaceText(mediaPickerText);
  const format = useInterfaceFormat();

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
        data.brand?.payload ?? {
          schemaVersion: 1,
          organization: {
            name: '',
            countryCode: '',
            contactType: ''
          },
          media: {}
        }
      )
    )
  );
  let loadedLockVersion = $state(untrack(() => data.brand?.lockVersion ?? -1));
  $effect(() => {
    const nextLockVersion = data.brand?.lockVersion ?? -1;
    if (nextLockVersion !== loadedLockVersion && data.brand?.payload) {
      loadedLockVersion = nextLockVersion;
      payload = structuredClone(data.brand.payload);
    }
  });
  let choosingRole = $state<string | null>(null);
  const definition = $derived(data.brand?.definition);
  const payloadJson = $derived(JSON.stringify(payload));
  const mimeLabels: Record<string, InterfaceTextKey<typeof mediaPickerText>> = {
    'image/jpeg': 'mimeJpeg',
    'image/png': 'mimePng',
    'image/webp': 'mimeWebp',
    'image/avif': 'mimeAvif',
    'image/svg+xml': 'mimeSvg'
  };
  const mimeLabel = (mimeType: string) => {
    const label = mimeLabels[mimeType];
    return label ? tm(label) : mimeType;
  };
  const roleHelp = (role: any) =>
    [
      format.list(role.acceptedMimeTypes.map(mimeLabel), 'disjunction'),
      ...(role.minimumWidth || role.minimumHeight
        ? [
            t('rasterMinimum', {
              width: role.minimumWidth ?? 1,
              height: role.minimumHeight ?? 1
            })
          ]
        : []),
      ...(role.acceptedMimeTypes.includes('image/svg+xml')
        ? [t('svgScales')]
        : [])
    ].join(' · ');
  const selectedFor = (role: string) =>
    payload.media[role]?.mediaId ? [payload.media[role].mediaId] : [];
  const choose = (role: any, asset: MediaPickerAsset) => {
    payload.media[role.id] = {
      mediaId: asset.id,
      decorative:
        role.decorativeAllowed &&
        role.id !== 'organization-logo' &&
        role.id !== 'default-social-image',
      alt: Object.fromEntries(
        data.locales.map((locale: any) => [
          locale.code,
          asset.localizations?.[locale.code] ?? ''
        ])
      )
    };
    choosingRole = null;
  };
  const clear = (role: string) => {
    delete payload.media[role];
    payload.media = { ...payload.media };
  };
</script>

<svelte:head>
  <title>{t('pageTitle', { site: data.siteName })}</title>
</svelte:head>

<header class="admin-page-heading">
  <div>
    <p class="eyebrow">{t('eyebrow')}</p>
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
    <input type="hidden" name="lockVersion" value={data.brand.lockVersion} />
    <input type="hidden" name="payload" value={payloadJson} />

    <section class="editor-panel">
      <h2>{t('organization')}</h2>
      <div class="three-column-fields">
        <div class="field">
          <label for="brand-name">{t('name')}</label>
          <input
            id="brand-name"
            bind:value={payload.organization.name}
            disabled={!definition.editableOrganizationFields.includes('name')}
          />
        </div>
        <div class="field">
          <label for="brand-country">{t('countryCode')}</label>
          <input
            id="brand-country"
            bind:value={payload.organization.countryCode}
            maxlength="2"
            disabled={!definition.editableOrganizationFields.includes(
              'countryCode'
            )}
          />
        </div>
        <div class="field">
          <label for="brand-contact">{t('contactType')}</label>
          <input
            id="brand-contact"
            bind:value={payload.organization.contactType}
            disabled={!definition.editableOrganizationFields.includes(
              'contactType'
            )}
          />
        </div>
      </div>
    </section>

    <section class="admin-section">
      <div class="section-title"><h2>{t('brandMedia')}</h2></div>
      <div class="brand-role-grid">
        {#each definition.roles as role (role.id)}
          {const value = $derived(payload.media[role.id])}
          {const resolved = $derived(data.brand.resolved?.media?.[role.id])}
          <article class="editor-panel brand-role-card">
            <header>
              <div>
                <h3>{roleLabel(role)}</h3>
                <p>{roleDescription(role)}</p>
              </div>
              {#if value}
                <button
                  class="text-button"
                  type="button"
                  onclick={() => clear(role.id)}
                >
                  <RotateCcw aria-hidden="true" />{t('useSiteImage')}
                </button>
              {/if}
            </header>

            {#if resolved}
              <div class="brand-media-preview">
                <img
                  src={resolved.path}
                  alt={resolved.decorative ? '' : resolved.alt}
                />
                <span>
                  {value ? t('fromMediaLibrary') : t('fixedSiteImage')}
                </span>
              </div>
            {/if}

            <button
              class="button-secondary"
              type="button"
              onclick={() =>
                (choosingRole = choosingRole === role.id ? null : role.id)}
            >
              <Images aria-hidden="true" />
              {value ? t('chooseAnotherImage') : t('chooseFromMedia')}
            </button>
            <p class="field-help">{roleHelp(role)}</p>

            {#if choosingRole === role.id}
              <MediaPicker
                compact
                selectedIds={selectedFor(role.id)}
                sourceLocale={data.primaryLocale}
                targetLocale={data.primaryLocale}
                locales={data.locales}
                acceptedMimeTypes={role.acceptedMimeTypes}
                onchoose={(asset) => choose(role, asset)}
              />
            {/if}

            {#if value}
              {#if role.decorativeAllowed}
                <label class="check-row">
                  <input type="checkbox" bind:checked={value.decorative} />
                  {t('decorativeImage')}
                </label>
              {/if}
              {#if role.localizedAlt && !value.decorative}
                <div class="localized-fields">
                  {#each data.locales as locale (locale.code)}
                    <div class="field">
                      <label for={`brand-${role.id}-${locale.code}`}>
                        {t('imageDescription', {
                          language: format.languageName(locale.code)
                        })}
                      </label>
                      <input
                        id={`brand-${role.id}-${locale.code}`}
                        bind:value={value.alt[locale.code]}
                        maxlength="500"
                        required={!value.decorative}
                      />
                    </div>
                  {/each}
                </div>
              {/if}
            {/if}
          </article>
        {/each}
      </div>
    </section>

    {#if data.brand.issues?.length}
      <section class="warning-summary">
        <h2>{t('brandChecks')}</h2>
        <ul>
          {#each data.brand.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if form?.details?.issues?.length}
      <section class="warning-summary">
        <h2>{t('brandChecks')}</h2>
        <ul>
          {#each form.details.issues as issue, index (index)}
            <li>{issueText(issue)}</li>
          {/each}
        </ul>
      </section>
    {/if}

    <div class="sticky-form-actions">
      <button class="button-primary" type="submit">
        <Save aria-hidden="true" />{t('saveBrand')}
      </button>
      <p class="form-status" aria-live="polite">
        {form?.message
          ? serverText({
              message: form.message,
              code: form.code,
              params: form.params
            })
          : ''}
      </p>
    </div>
  </form>
{/if}
