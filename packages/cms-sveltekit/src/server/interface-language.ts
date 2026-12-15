import type { Cookies } from '@sveltejs/kit';
import {
  interfaceLanguageCookie,
  isInterfaceLanguage,
  negotiateInterfaceLanguage,
  type InterfaceLanguage
} from '@carlinacms/sveltekit/i18n/interface-languages';

/** One year, in seconds. */
const interfaceLanguageMaxAge = 60 * 60 * 24 * 365;

export function resolveInterfaceLanguage(event: {
  cookies: Cookies;
  request: Request;
}): InterfaceLanguage {
  return negotiateInterfaceLanguage(
    event.cookies?.get(interfaceLanguageCookie),
    event.request.headers.get('accept-language')
  );
}

function invalidInterfaceLanguage(): Response {
  return Response.json(
    {
      error: {
        code: 'invalid_interface_language',
        message: 'Choose English, Polish or German.'
      }
    },
    { status: 400 }
  );
}

/**
 * A same-origin path starting with a single `/`. Protocol-relative and
 * backslash forms such as `//host`, `/\host` and full URLs are refused, as
 * is anything that could be read as one. A browser sends the path already
 * percent-encoded, so anything outside printable ASCII is refused too.
 */
function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/admin';
  if (!value.startsWith('/')) return '/admin';
  if (value[1] === '/' || value[1] === '\\') return '/admin';
  if (value.includes('\\')) return '/admin';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x20 || code >= 0x7f) return '/admin';
  }
  return value;
}

interface InterfaceLanguageChoice {
  readonly language: unknown;
  readonly returnTo: unknown;
  readonly isForm: boolean;
}

async function readChoice(request: Request): Promise<InterfaceLanguageChoice> {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData();
    return {
      language: form.get('language'),
      returnTo: form.get('return'),
      isForm: true
    };
  }
  const text = await request.text();
  if (contentType.includes('application/json')) {
    try {
      const parsed: unknown = JSON.parse(text.trim() || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        return {
          language: record.language,
          returnTo: record.return,
          isForm: false
        };
      }
    } catch {
      // Fall through: a malformed body carries no usable choice.
    }
    return { language: undefined, returnTo: undefined, isForm: false };
  }
  const form = new URLSearchParams(text);
  return {
    language: form.get('language') ?? undefined,
    returnTo: form.get('return') ?? undefined,
    isForm: true
  };
}

/**
 * Save a person's interface-language choice in a cookie. No authentication:
 * it is a preference cookie, and the sign-in page may offer the choice.
 * JSON requests answer 204; form posts answer 303 to a safe `return` path,
 * or to `/admin`.
 */
export async function handleSetInterfaceLanguage(event: {
  cookies: Cookies;
  request: Request;
  url?: URL;
}): Promise<Response> {
  let choice: InterfaceLanguageChoice;
  try {
    choice = await readChoice(event.request);
  } catch {
    return invalidInterfaceLanguage();
  }
  if (!isInterfaceLanguage(choice.language)) {
    return invalidInterfaceLanguage();
  }
  const protocol = event.url?.protocol ?? new URL(event.request.url).protocol;
  event.cookies.set(interfaceLanguageCookie, choice.language, {
    path: '/',
    maxAge: interfaceLanguageMaxAge,
    sameSite: 'lax',
    httpOnly: true,
    secure: protocol === 'https:'
  });
  if (!choice.isForm) return new Response(null, { status: 204 });
  return new Response(null, {
    status: 303,
    headers: { Location: safeReturnPath(choice.returnTo) }
  });
}
