import { error, fail, json, redirect } from '@sveltejs/kit';
import type { ApplicationRuntime } from '@carlinacms/core/application-runtime';
import { isDataBlock } from '@carlinacms/core/data-blocks';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import {
  OperationInvocationError,
  type OperationContext,
  type PageOperationContract,
  type ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import {
  invokePageOperation,
  operationContextFromEditor,
  pagePairOperationInput
} from '@carlinacms/sveltekit/server/operations';
import {
  getAllPages,
  getPage,
  getPageVariants
} from '@carlinacms/sveltekit/server/content/repository';
import {
  getSiteConfiguration,
  getSiteLocale,
  getSiteLocales
} from '@carlinacms/sveltekit/server/locale';
import {
  requireAdmin,
  requireEditor,
  requirePublisher
} from '@carlinacms/sveltekit/server/permissions';
import { db } from '@carlinacms/sveltekit/server/db';
import { pages } from '@carlinacms/sveltekit/server/db/schema/core';
import { eq } from 'drizzle-orm';
import {
  creatablePageKinds,
  moduleOwnedPageKinds
} from '@carlinacms/sveltekit/server/content/page-kinds';
import { readPageSchedule } from '@carlinacms/sveltekit/server/content/page-schedule-service';
import {
  redirectGuardBusyFailure,
  redirectGuardBusyResponse
} from './guard-busy';

type InvokePageOperation = <TId extends keyof PageOperationContract>(
  id: TId,
  input: PageOperationContract[TId]['input'],
  context: OperationContext
) => Promise<PageOperationContract[TId]['result']>;

/**
 * The display code and values an operation result carries, at its top
 * level or inside `details`, for the form result the admin screens read.
 */
export function resultCodeParts(result: unknown): {
  code?: string;
  params?: Readonly<Record<string, string | number>>;
} {
  const record =
    result && typeof result === 'object'
      ? (result as Record<string, unknown>)
      : undefined;
  const details =
    record?.details &&
    typeof record.details === 'object' &&
    !Array.isArray(record.details)
      ? (record.details as Record<string, unknown>)
      : undefined;
  const code =
    typeof record?.code === 'string' && record.code
      ? record.code
      : typeof details?.code === 'string' && details.code
        ? details.code
        : undefined;
  const rawParams = record?.params ?? details?.params;
  const params: Record<string, string | number> = {};
  if (rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)) {
    for (const [key, value] of Object.entries(rawParams)) {
      if (typeof value === 'string') params[key] = value;
      else if (typeof value === 'number' && Number.isFinite(value))
        params[key] = value;
    }
  }
  return {
    ...(code ? { code } : {}),
    ...(Object.keys(params).length ? { params } : {})
  };
}

export function pageOperationInvoker(
  registry: ServerOperationRegistry
): InvokePageOperation {
  return ((id, input, context) =>
    invokePageOperation(id, input, context, registry)) as InvokePageOperation;
}

export async function loadAdminPages(event: { locals: App.Locals }) {
  const access = requireEditor(event.locals);
  const [localizedPages, locales, configuration] = await Promise.all([
    getAllPages(undefined, true),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration()
  ]);
  const targetLocales = locales.filter(
    (locale) => locale.code !== configuration.primaryLocale
  );
  const site = getConfiguredSiteDefinition();
  const moduleContentTypes = new Set(
    getConfiguredCmsRegistry()
      .contentTypes.filter(
        (contentType) =>
          contentType.moduleId !== 'core' && contentType.moduleId !== site.id
      )
      .map((contentType) => contentType.id)
  );
  const regularPages = localizedPages.filter(
    (page) => !moduleContentTypes.has(page.kind)
  );
  const groups = [
    ...regularPages
      .reduce(
        (map, page) => {
          const group = map.get(page.pageGroupId) ?? {
            id: page.pageGroupId,
            pages: {} as Record<string, (typeof localizedPages)[number]>
          };
          group.pages[page.locale] = page;
          map.set(page.pageGroupId, group);
          return map;
        },
        new Map<
          string,
          {
            id: string;
            pages: Record<string, (typeof localizedPages)[number]>;
          }
        >()
      )
      .values()
  ];
  return {
    siteName: site.name,
    pages: localizedPages,
    groups,
    locales,
    primaryLocale: configuration.primaryLocale,
    targetLocales,
    creatablePageKinds: creatablePageKinds(getConfiguredCmsRegistry()),
    isAdmin: access.isAdmin,
    canPublish: access.canPublish
  };
}

export function createAdminPageActions(registry: ServerOperationRegistry) {
  const invoke = pageOperationInvoker(registry);
  return {
    create: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requireEditor(event.locals);
      const data = await event.request.formData();
      const values = {
        h1: String(data.get('h1') ?? '')
          .normalize('NFC')
          .trim(),
        slug: String(data.get('slug') ?? '')
          .trim()
          .toLowerCase(),
        introduction: String(data.get('introduction') ?? '')
          .normalize('NFC')
          .trim(),
        kind: String(data.get('kind') ?? 'standard').trim() || 'standard'
      };
      const primaryLocale = (await getSiteConfiguration()).primaryLocale;
      const result = await invoke(
        'page.create',
        { input: { ...values, locale: primaryLocale } },
        operationContextFromEditor(access, event.getClientAddress())
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...resultCodeParts(result),
          values
        });
      }
      redirect(303, `/${primaryLocale}/${values.slug}?edit=1`);
    },
    createTranslation: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requireEditor(event.locals);
      const data = await event.request.formData();
      const sourcePageId = String(data.get('sourcePageId') ?? '');
      const targetLocale = String(data.get('targetLocale') ?? '');
      const targetSlug = String(data.get('targetSlug') ?? '')
        .trim()
        .toLowerCase();
      const result = await invoke(
        'page.translate',
        {
          pageId: sourcePageId,
          input: { locale: targetLocale, slug: targetSlug }
        },
        operationContextFromEditor(access, event.getClientAddress())
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...resultCodeParts(result)
        });
      }
      redirect(
        303,
        `/admin/edit/${targetLocale}/${targetSlug || '_home'}?translation=1&target=${targetLocale}`
      );
    },
    unpublish: async (event: {
      request: Request;
      locals: App.Locals;
      getClientAddress(): string;
    }) => {
      const access = requirePublisher(event.locals);
      const data = await event.request.formData();
      const pageId = String(data.get('pageId') ?? '').trim();
      const lockVersion = Number(data.get('lockVersion'));
      if (!pageId || !Number.isInteger(lockVersion) || lockVersion < 1) {
        return fail(400, {
          success: false,
          code: 'page.unpublish_context_missing',
          message:
            'A page id and current lock version are required to unpublish a page.'
        });
      }
      try {
        const result = await invoke(
          'page.unpublish',
          { pageId, lockVersion },
          operationContextFromEditor(access, event.getClientAddress())
        );
        if (!result.ok) {
          return fail(result.status, {
            success: false,
            message: result.message,
            ...resultCodeParts(result),
            details: result.details
          });
        }
        return {
          success: true,
          code: 'page.unpublished_draft_retained',
          message:
            'This localized page is now a draft. Its public version was removed and the draft was retained. Navigation was not changed.',
          pageId: result.data.pageId,
          lockVersion: result.data.lockVersion,
          published: false,
          unpublished: true
        };
      } catch (cause) {
        if (cause instanceof OperationInvocationError) {
          return fail(cause.status, {
            success: false,
            message: cause.message
          });
        }
        throw cause;
      }
    }
  };
}

export async function loadAdminPageEditor(
  event: {
    params: { locale: string; slug: string };
    locals: App.Locals;
    url: URL;
  },
  runtime: ApplicationRuntime
) {
  const access = requireEditor(event.locals);
  const [localeDefinition, locales, configuration] = await Promise.all([
    getSiteLocale(event.params.locale, { includeDrafts: true }),
    getSiteLocales({ includeDrafts: true }),
    getSiteConfiguration()
  ]);
  if (!localeDefinition) error(404, 'Language not found.');
  const locale = localeDefinition.code;
  const slug = event.params.slug === '_home' ? '' : event.params.slug;
  const loadedPage = await getPage(locale, { slug }, true);
  if (!loadedPage) error(404, 'Page not found.');
  const page = await runtime.decoratePage(loadedPage);
  const variants = await runtime.decoratePages(
    await getPageVariants(page.pageGroupId, true)
  );
  const primaryPage = variants.find(
    (variant) => variant.locale === configuration.primaryLocale
  );
  const requestedTarget = event.url.searchParams.get('target');
  const selectedTarget =
    variants.find(
      (variant) =>
        variant.locale === requestedTarget &&
        variant.locale !== configuration.primaryLocale
    ) ??
    variants.find((variant) => variant.locale !== configuration.primaryLocale);
  const translationTarget = page.sourcePageId
    ? page
    : selectedTarget?.sourcePageId === page.id
      ? selectedTarget
      : undefined;
  if (
    event.url.searchParams.get('translation') === '1' &&
    translationTarget &&
    translationTarget.id !== page.id
  ) {
    redirect(
      303,
      `/admin/edit/${translationTarget.locale}/${translationTarget.slug || '_home'}?translation=1&target=${translationTarget.locale}`
    );
  }
  const source = page.sourcePageId ? primaryPage : undefined;
  const modules = await runtime.resolvePageModules({
    page,
    editMode: true,
    primaryLocale: configuration.primaryLocale
  });
  const editableSurfaces = getConfiguredCmsRegistry().getEditableSurfacesFor(
    'page',
    page.kind
  );
  const editorProfile = getConfiguredCmsRegistry().getPageEditorProfile(
    'page',
    page.kind
  );
  const dataBlocks = getConfiguredCmsRegistry().blocks.filter(isDataBlock);
  return {
    siteName: getConfiguredSiteDefinition().name,
    page,
    source,
    variants,
    locales,
    primaryLocale: configuration.primaryLocale,
    translationReviewPolicy: configuration.translationReviewPolicy,
    translationTarget:
      translationTarget?.id === page.id ? undefined : translationTarget,
    editableSurfaces,
    editorProfile,
    dataBlocks,
    modules,
    publication: await pagePublicationState(page),
    moved: event.url.searchParams.get('moved'),
    isAdmin: access.isAdmin,
    canPublish: access.canPublish
  };
}

/**
 * What the editor's address and schedule panels show. Module content types
 * and the home page manage these elsewhere or not at all.
 */
async function pagePublicationState(page: {
  id: string;
  kind: string;
  slug: string;
}) {
  const moduleOwned = moduleOwnedPageKinds(getConfiguredCmsRegistry()).has(
    page.kind
  );
  const { pending, scheduleVersion } = moduleOwned
    ? { pending: null, scheduleVersion: 0 }
    : await readPageSchedule(page.id);
  return {
    addressEditable: !moduleOwned && page.kind !== 'home' && page.slug !== '',
    schedulable: !moduleOwned,
    schedule: pending,
    scheduleVersion
  };
}

type PageEditorEvent = {
  request: Request;
  locals: App.Locals;
  params: { locale: string; slug: string };
  getClientAddress(): string;
};

type PublishingAction = 'changeSlug' | 'schedule' | 'cancelSchedule';

/**
 * Reads the page an address or schedule form was posted for, refusing a
 * stale or mismatched form before an operation runs.
 */
async function postedEditorPage(
  event: PageEditorEvent,
  form: FormData,
  publishing: PublishingAction
) {
  const refuse = (
    status: number,
    code: string,
    message: string
  ): { refused: ReturnType<typeof fail> } => ({
    refused: fail(status, { publishing, success: false, code, message })
  });
  const lockVersion = Number(form.get('lockVersion'));
  if (!Number.isInteger(lockVersion) || lockVersion < 1)
    return refuse(
      400,
      'page.lock_version_required',
      'A current lock version is required.'
    );
  if (!(await getSiteLocale(event.params.locale, { includeDrafts: true })))
    return refuse(404, 'page.language_not_found', 'Language not found.');
  const slug = event.params.slug === '_home' ? '' : event.params.slug;
  const current = await getPage(event.params.locale, { slug }, true);
  if (!current) return refuse(404, 'page.not_found', 'Page not found.');
  if (String(form.get('pageId') ?? '').trim() !== current.id)
    return refuse(
      400,
      'page.page_mismatch',
      'The submitted page id does not match the page being edited.'
    );
  return { current, lockVersion };
}

function publishingFailure(
  publishing: PublishingAction,
  result: { status: number; message: string } & Record<string, unknown>
) {
  const details =
    result.details && typeof result.details === 'object'
      ? (result.details as Record<string, unknown>)
      : {};
  return fail(result.status, {
    publishing,
    success: false,
    message: result.message,
    ...resultCodeParts(result),
    ...(result.status === 409 && typeof details.currentLockVersion === 'number'
      ? { conflict: true }
      : {})
  });
}

export function createAdminPageEditorActions(
  registry: ServerOperationRegistry
) {
  const invoke = pageOperationInvoker(registry);
  // SvelteKit refuses every submission to a route that mixes a default action
  // with named ones, so saving is named like unpublishing.
  return {
    save: async (event: {
      request: Request;
      locals: App.Locals;
      params: { locale: string; slug: string };
      getClientAddress(): string;
    }) => {
      const access = requireEditor(event.locals);
      const form = await event.request.formData();
      // A media field absent from the form keeps the current image, an empty
      // field removes it, and any other value is the chosen media id. The
      // page writer validates that the id exists and is an image.
      const mediaIdField = (name: string) =>
        !form.has(name)
          ? undefined
          : form.get(name)
            ? String(form.get(name))
            : null;
      const raw = {
        h1: form.get('h1'),
        introduction: form.get('introduction'),
        bodyHtml: form.get('bodyHtml'),
        structuredContent: form.get('structuredContent') ?? undefined,
        heroVariant: form.get('heroVariant') ?? 'split',
        heroMediaId: mediaIdField('heroMediaId'),
        heroAlt: form.get('heroAlt') ?? '',
        heroDecorative: form.has('heroDecorative'),
        heroFocalX: form.get('heroFocalX') ?? 50,
        heroFocalY: form.get('heroFocalY') ?? 50,
        seoTitle: form.get('seoTitle') ?? '',
        metaDescription: form.get('metaDescription') ?? '',
        socialTitle: form.get('socialTitle') ?? '',
        socialDescription: form.get('socialDescription') ?? '',
        socialMediaId: mediaIdField('socialMediaId'),
        socialImageAlt: form.get('socialImageAlt') ?? '',
        excludeFromSearch: form.has('excludeFromSearch'),
        translationBlockState: form.get('translationBlockState') ?? undefined,
        translationFieldState: form.get('translationFieldState') ?? undefined,
        reviewDecision:
          form.get('reviewDecision') === 'publish_anyway'
            ? ('publish_anyway' as const)
            : undefined,
        acknowledgeRemovedMarkup:
          form.get('acknowledgeRemovedMarkup') === 'true',
        lockVersion: form.get('lockVersion')
      };
      const slug = event.params.slug === '_home' ? '' : event.params.slug;
      if (
        !(await getSiteLocale(event.params.locale, { includeDrafts: true }))
      ) {
        return fail(404, {
          success: false,
          code: 'page.language_not_found',
          message: 'Language not found.'
        });
      }
      const current = await getPage(event.params.locale, { slug }, true);
      if (!current) {
        return fail(404, {
          success: false,
          code: 'page.not_found',
          message: 'Page not found.'
        });
      }
      const intent = String(form.get('intent') ?? 'save');
      const operationId = intent === 'publish' ? 'page.publish' : 'page.update';
      try {
        const result = await invoke(
          operationId,
          {
            pageId: current.id,
            input: raw,
            lockVersion: raw.lockVersion
          },
          operationContextFromEditor(access, event.getClientAddress())
        );
        return result.ok
          ? result.body
          : fail(result.status, { ...result.body, values: raw });
      } catch (cause) {
        const busy = redirectGuardBusyFailure(cause, { values: raw });
        if (busy) return busy;
        if (cause instanceof OperationInvocationError) {
          return fail(cause.status, {
            success: false,
            message: cause.message,
            values: raw
          });
        }
        throw cause;
      }
    },
    changeSlug: async (event: PageEditorEvent) => {
      const access = requirePublisher(event.locals);
      const form = await event.request.formData();
      const posted = await postedEditorPage(event, form, 'changeSlug');
      if ('refused' in posted) return posted.refused;
      let result;
      try {
        result = await invoke(
          'page.change-slug',
          {
            pageId: posted.current.id,
            slug: String(form.get('slug') ?? ''),
            lockVersion: posted.lockVersion
          },
          operationContextFromEditor(access, event.getClientAddress())
        );
      } catch (cause) {
        const busy = redirectGuardBusyFailure(cause, {
          publishing: 'changeSlug'
        });
        if (busy) return busy;
        throw cause;
      }
      if (!result.ok) return publishingFailure('changeSlug', result);
      const query = posted.current.sourcePageId ? '?translation=1' : '';
      redirect(
        303,
        `/admin/edit/${result.data.locale}/${result.data.slug}${query}${query ? '&' : '?'}moved=${result.data.redirect ? 'redirected' : 'draft'}`
      );
    },
    schedule: async (event: PageEditorEvent) => {
      const access = requirePublisher(event.locals);
      const form = await event.request.formData();
      const posted = await postedEditorPage(event, form, 'schedule');
      if ('refused' in posted) return posted.refused;
      const publishAt = String(
        form.get('publishAtIso') || form.get('publishAt') || ''
      );
      const result = await invoke(
        'page.schedule',
        {
          pageId: posted.current.id,
          publishAt,
          lockVersion: posted.lockVersion,
          scheduleVersion: Number(form.get('scheduleVersion')),
          ...(form.get('reviewDecision') === 'publish_anyway'
            ? { reviewDecision: 'publish_anyway' as const }
            : {})
        },
        operationContextFromEditor(access, event.getClientAddress())
      );
      if (!result.ok) return publishingFailure('schedule', result);
      return {
        publishing: 'schedule',
        success: true,
        code: 'page.scheduled',
        message: 'The saved draft is scheduled for publication.'
      };
    },
    cancelSchedule: async (event: PageEditorEvent) => {
      const access = requirePublisher(event.locals);
      const form = await event.request.formData();
      const posted = await postedEditorPage(event, form, 'cancelSchedule');
      if ('refused' in posted) return posted.refused;
      const result = await invoke(
        'page.cancel-schedule',
        {
          pageId: posted.current.id,
          lockVersion: posted.lockVersion,
          scheduleVersion: Number(form.get('scheduleVersion'))
        },
        operationContextFromEditor(access, event.getClientAddress())
      );
      if (!result.ok) return publishingFailure('cancelSchedule', result);
      return {
        publishing: 'cancelSchedule',
        success: true,
        code: 'page.schedule_cancelled',
        message: 'The scheduled publication was cancelled.'
      };
    },
    unpublish: async (event: {
      request: Request;
      locals: App.Locals;
      params: { locale: string; slug: string };
      getClientAddress(): string;
    }) => {
      const access = requirePublisher(event.locals);
      const form = await event.request.formData();
      const postedPageId = String(form.get('pageId') ?? '').trim();
      const lockVersion = Number(form.get('lockVersion'));
      if (!Number.isInteger(lockVersion) || lockVersion < 1) {
        return fail(400, {
          success: false,
          code: 'page.unpublish_context_missing',
          message: 'A current lock version is required to unpublish a page.'
        });
      }
      if (
        !(await getSiteLocale(event.params.locale, { includeDrafts: true }))
      ) {
        return fail(404, {
          success: false,
          code: 'page.language_not_found',
          message: 'Language not found.'
        });
      }
      const slug = event.params.slug === '_home' ? '' : event.params.slug;
      const current = await getPage(event.params.locale, { slug }, true);
      if (!current) {
        return fail(404, {
          success: false,
          code: 'page.not_found',
          message: 'Page not found.'
        });
      }
      if (postedPageId !== current.id) {
        return fail(400, {
          success: false,
          code: 'page.page_mismatch',
          message: 'The submitted page id does not match the page being edited.'
        });
      }
      try {
        const result = await invoke(
          'page.unpublish',
          { pageId: current.id, lockVersion },
          operationContextFromEditor(access, event.getClientAddress())
        );
        if (!result.ok) {
          return fail(result.status, {
            success: false,
            message: result.message,
            ...resultCodeParts(result),
            details: result.details,
            ...(result.status === 409
              ? {
                  conflict: true,
                  lockVersion: result.details?.currentLockVersion
                }
              : {})
          });
        }
        return {
          success: true,
          code: 'page.unpublished_draft_retained',
          message:
            'This localized page is now a draft. Its public version was removed and the draft was retained. Navigation was not changed.',
          pageId: result.data.pageId,
          lockVersion: result.data.lockVersion,
          published: false,
          unpublished: true
        };
      } catch (cause) {
        if (cause instanceof OperationInvocationError) {
          return fail(cause.status, {
            success: false,
            message: cause.message
          });
        }
        throw cause;
      }
    }
  };
}

export function createAdminPageDraftHandler(registry: ServerOperationRegistry) {
  const invoke = pageOperationInvoker(registry);
  return async (event: {
    params: { id: string };
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireEditor(event.locals);
    const input = await event.request.json().catch(() => null);
    if (!input || typeof input !== 'object') {
      return json(
        {
          success: false,
          code: 'page.page_draft_required',
          message: 'A JSON page draft is required.'
        },
        { status: 400 }
      );
    }
    const intent =
      (input as Record<string, unknown>).intent === 'publish'
        ? 'publish'
        : 'save';
    const operationId = intent === 'publish' ? 'page.publish' : 'page.update';
    try {
      const result = await invoke(
        operationId,
        {
          pageId: event.params.id,
          input: input as Record<string, unknown>,
          lockVersion: (input as Record<string, unknown>).lockVersion
        },
        operationContextFromEditor(access, event.getClientAddress(), 'frontend')
      );
      return json(result.body, { status: result.status });
    } catch (cause) {
      const busy = redirectGuardBusyResponse(cause);
      if (busy) return busy;
      if (cause instanceof OperationInvocationError) {
        return json(
          { success: false, message: cause.message },
          { status: cause.status }
        );
      }
      throw cause;
    }
  };
}

export function createAdminPagePairHandler(registry: ServerOperationRegistry) {
  const invoke = pageOperationInvoker(registry);
  const intents = new Set([
    'save',
    'publish-source',
    'publish-target',
    'publish-both'
  ]);
  return async (event: {
    params: { pageGroupId: string };
    request: Request;
    locals: App.Locals;
    getClientAddress(): string;
  }) => {
    const access = requireEditor(event.locals);
    const input = (await event.request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const source = input?.source;
    const target = input?.target;
    if (
      !source ||
      typeof source !== 'object' ||
      !target ||
      typeof target !== 'object'
    ) {
      return json(
        {
          success: false,
          code: 'page.pair_drafts_required',
          message: 'Source and target page drafts are required.'
        },
        { status: 400 }
      );
    }
    const rawIntent = String(input?.intent ?? 'save');
    const intent = intents.has(rawIntent) ? rawIntent : 'save';
    const sourceInput = source as Record<string, unknown>;
    const targetInput = target as Record<string, unknown>;
    const reviewDecision =
      input?.reviewDecision === 'publish_anyway'
        ? ('publish_anyway' as const)
        : undefined;
    const acknowledgeRemovedMarkup = input?.acknowledgeRemovedMarkup === true;
    try {
      const context = operationContextFromEditor(
        access,
        event.getClientAddress(),
        'frontend'
      );
      const result =
        intent === 'save'
          ? await invoke(
              'page.update-pair',
              pagePairOperationInput({
                pageGroupId: event.params.pageGroupId,
                source: sourceInput,
                target: targetInput,
                intent: 'save',
                reviewDecision,
                acknowledgeRemovedMarkup
              }),
              context
            )
          : await invoke(
              'page.publish-pair',
              pagePairOperationInput({
                pageGroupId: event.params.pageGroupId,
                source: sourceInput,
                target: targetInput,
                intent: intent as
                  'publish-source' | 'publish-target' | 'publish-both',
                reviewDecision,
                acknowledgeRemovedMarkup
              }),
              context
            );
      return json(result.body, { status: result.status });
    } catch (cause) {
      const busy = redirectGuardBusyResponse(cause);
      if (busy) return busy;
      if (cause instanceof OperationInvocationError) {
        return json(
          { success: false, message: cause.message },
          { status: cause.status }
        );
      }
      throw cause;
    }
  };
}

export async function loadAdminRevisions(
  event: {
    locals: App.Locals;
    params: { pageId: string };
    getClientAddress(): string;
  },
  registry: ServerOperationRegistry
) {
  const access = requireEditor(event.locals);
  if (!db) error(503, 'The database is not configured.');
  const [page] = await db
    .select()
    .from(pages)
    .where(eq(pages.id, event.params.pageId))
    .limit(1);
  if (!page) error(404, 'Page not found.');
  const result = await pageOperationInvoker(registry)(
    'page.list-revisions',
    { pageId: page.id },
    operationContextFromEditor(access, event.getClientAddress())
  );
  if (!result.ok) error(result.status, result.message);
  return {
    siteName: getConfiguredSiteDefinition().name,
    canRestore: access.isAdmin,
    page: {
      id: page.id,
      h1: page.h1,
      locale: page.locale,
      slug: page.slug,
      lockVersion: page.lockVersion
    },
    revisions: result.data.map((item) => ({
      id: String(item.id),
      number: Number(item.revisionNumber),
      createdAt: new Date(String(item.createdAt)).toISOString(),
      heading: String(item.heading),
      createdByName:
        typeof item.createdByName === 'string' ? item.createdByName : null,
      changes: Array.isArray(item.changes)
        ? (item.changes as { key: string; label: string }[])
        : []
    }))
  };
}

export function createAdminRevisionActions(registry: ServerOperationRegistry) {
  const invoke = pageOperationInvoker(registry);
  return {
    restore: async (event: {
      request: Request;
      locals: App.Locals;
      params: { pageId: string };
      getClientAddress(): string;
    }) => {
      const access = requireAdmin(event.locals);
      const form = await event.request.formData();
      const result = await invoke(
        'page.restore-revision',
        {
          pageId: event.params.pageId,
          revisionId: String(form.get('revisionId') ?? ''),
          lockVersion: Number(form.get('lockVersion'))
        },
        operationContextFromEditor(access, event.getClientAddress())
      );
      if (!result.ok) {
        return fail(result.status, {
          success: false,
          message: result.message,
          ...resultCodeParts(result),
          details: result.details
        });
      }
      if (result.data.removedMarkup)
        return {
          success: true,
          message: String(result.data.message),
          ...resultCodeParts(result.data)
        };
      const version = Number(result.data.revisionNumber);
      return {
        success: true,
        code: 'page.version_restored_as_draft',
        ...(Number.isFinite(version) ? { params: { version } } : {}),
        message: `Version ${result.data.revisionNumber} is now the draft. The published page did not change.`
      };
    }
  };
}
