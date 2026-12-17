import { fail } from '@sveltejs/kit';
import {
  getConfiguredCmsRegistry,
  getConfiguredSiteDefinition
} from '@carlinacms/core/application-context';
import {
  createLocale,
  getLocaleMessages,
  listLocaleAdministration,
  updateLocale,
  updateLocaleMessages
} from '@carlinacms/sveltekit/server/locale-admin-service';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';

type AdminEvent = {
  request: Request;
  locals: App.Locals;
  getClientAddress(): string;
};

const actorFor = (event: AdminEvent) => {
  const access = requireAdmin(event.locals);
  return {
    userId: access.user.id,
    isAdmin: true,
    ipAddress: event.getClientAddress(),
    surface: 'admin' as const
  };
};

const refused = (
  action: string,
  result: { status: number; message: string; code?: string },
  extra: Record<string, unknown> = {}
) =>
  fail(result.status, {
    action,
    success: false,
    message: result.message,
    ...(result.code ? { code: result.code } : {}),
    ...extra
  });

const text = (value: FormDataEntryValue | null) =>
  value === null ? undefined : String(value);

/**
 * The interface messages of one language beside the primary language's,
 * grouped by the module namespace that declares them.
 */
async function messageEditor(code: string, primaryLocale: string) {
  const [target, primary] = await Promise.all([
    getLocaleMessages(code),
    code === primaryLocale ? undefined : getLocaleMessages(primaryLocale)
  ]);
  if (!target.ok) return null;
  const registry = getConfiguredCmsRegistry();
  const stored = target.data.messages as Record<string, string | undefined>;
  const reference = (primary?.ok ? primary.data.messages : stored) as Record<
    string,
    string | undefined
  >;
  const seen = new Set<string>();
  const groups = registry.messageNamespaces
    .map((namespace) => {
      // Wording a module ships for this very language is offered for a
      // message the site has not filled in; no other language stands in.
      const suggested = namespace.defaultMessages?.[code] ?? {};
      return {
        id: namespace.id,
        messages: namespace.keys
          .filter((key) => !seen.has(key) && (seen.add(key), true))
          .map((key) => ({
            key,
            reference: reference[key] ?? '',
            value: stored[key] ?? '',
            suggestion: stored[key]?.trim() ? '' : (suggested[key] ?? '')
          }))
      };
    })
    .filter((group) => group.messages.length);
  return {
    locale: code,
    lockVersion: Number(target.data.lockVersion),
    groups
  };
}

export async function loadAdminLanguages(event: {
  locals: App.Locals;
  url: URL;
}) {
  requireAdmin(event.locals);
  const result = await listLocaleAdministration();
  const administration = result.ok
    ? (result.data as {
        configuration: { primaryLocale: string; lockVersion: number };
        locales: { code: string }[];
        readiness: { code: string }[];
      })
    : null;
  const requested = event.url.searchParams.get('messages');
  const editing =
    administration && requested
      ? administration.locales.find((locale) => locale.code === requested)
      : undefined;
  return {
    siteName: getConfiguredSiteDefinition().name,
    administration,
    messages: editing
      ? await messageEditor(
          editing.code,
          administration!.configuration.primaryLocale
        )
      : null
  };
}

export const adminLanguageActions = {
  create: async (event: AdminEvent) => {
    const actor = actorFor(event);
    const data = await event.request.formData();
    const values = {
      code: String(data.get('code') ?? '').trim(),
      englishName: String(data.get('englishName') ?? ''),
      nativeName: String(data.get('nativeName') ?? ''),
      direction: data.get('direction') === 'rtl' ? 'rtl' : 'ltr',
      ogLocale: String(data.get('ogLocale') ?? '').trim()
    };
    const result = await createLocale(
      {
        ...values,
        configurationLockVersion: Number(data.get('configurationLockVersion'))
      },
      actor
    );
    if (!result.ok) return refused('create', result, { values });
    return {
      action: 'create',
      success: true,
      code: 'locales.created',
      message: 'Language added as a draft.'
    };
  },
  update: async (event: AdminEvent) => {
    const actor = actorFor(event);
    const data = await event.request.formData();
    // The service treats a missing status as a draft, so the form always
    // sends the status the language should have after saving.
    const status = data.get('status') === 'active' ? 'active' : 'draft';
    const result = await updateLocale(
      String(data.get('code') ?? ''),
      {
        englishName: text(data.get('englishName')),
        nativeName: text(data.get('nativeName')),
        direction: text(data.get('direction')),
        ogLocale: text(data.get('ogLocale')),
        status,
        lockVersion: Number(data.get('lockVersion'))
      },
      actor
    );
    if (!result.ok) return refused('update', result);
    const intent = String(data.get('intent') ?? 'save');
    return {
      action: 'update',
      success: true,
      ...(intent === 'activate'
        ? { code: 'locales.activated', message: 'The language is live.' }
        : intent === 'deactivate'
          ? {
              code: 'locales.deactivated',
              message: 'The language is a draft again.'
            }
          : { code: 'locales.updated', message: 'Language saved.' })
    };
  },
  messages: async (event: AdminEvent) => {
    const actor = actorFor(event);
    const data = await event.request.formData();
    const messages: Record<string, string> = {};
    for (const [key, value] of data.entries()) {
      if (key.startsWith('message:'))
        messages[key.slice('message:'.length)] = String(value);
    }
    const result = await updateLocaleMessages(
      String(data.get('locale') ?? ''),
      { messages, lockVersion: Number(data.get('lockVersion')) },
      actor
    );
    if (!result.ok) return refused('messages', result);
    return {
      action: 'messages',
      success: true,
      code: 'locales.messages_saved',
      message: 'Interface messages saved.'
    };
  }
};
