import type { InterfaceLanguage } from './interface-languages';
import {
  textPlaceholders,
  translateInterfaceText,
  type InterfaceText,
  type TextParams
} from './interface-text';
import { agentServerText } from './server/agent.text';
import { authServerText } from './server/auth.text';
import { brandServerText } from './server/brand.text';
import { collectionsServerText } from './server/collections.text';
import { contentServerText } from './server/content.text';
import { labelServerText } from './server/labels.text';
import { localesServerText } from './server/locales.text';
import { mediaServerText } from './server/media.text';
import { menusServerText } from './server/menus.text';
import { pageServerText } from './server/page.text';
import { redirectsServerText } from './server/redirects.text';
import { seoServerText } from './server/seo.text';
import { themeServerText } from './server/theme.text';
import { usersServerText } from './server/users.text';

/**
 * Server text on display. Operations, REST and MCP keep answering in
 * English for agents and logs; the interface shows a translated message
 * chosen by the response's stable `code`, with the server's English as
 * the fallback whenever the code is missing, unknown, or a value the
 * wording needs was not supplied with it.
 */
export interface ServerText {
  /** A stable machine code such as `content.required_field_missing`. */
  readonly code?: string;
  /** The server's English message, shown whenever nothing translates. */
  readonly message: string;
  /** Values for the catalogue wording's `{name}` placeholders. */
  readonly params?: TextParams;
}

const catalogues = [
  contentServerText,
  pageServerText,
  brandServerText,
  themeServerText,
  seoServerText,
  authServerText,
  labelServerText,
  usersServerText,
  menusServerText,
  localesServerText,
  redirectsServerText,
  mediaServerText,
  agentServerText,
  collectionsServerText
] as readonly InterfaceText<string>[];

/** Every server-message catalogue merged into one, keyed by code. */
export const serverTextCatalogue: InterfaceText<string> = Object.freeze({
  en: Object.freeze(
    Object.assign({}, ...catalogues.map((catalogue) => catalogue.en))
  ),
  pl: Object.freeze(
    Object.assign({}, ...catalogues.map((catalogue) => catalogue.pl))
  ),
  de: Object.freeze(
    Object.assign({}, ...catalogues.map((catalogue) => catalogue.de))
  )
});

/**
 * Qualifies a producer's bare code with its domain and normalises it to
 * the lower-case snake form the catalogues use, so a library code such
 * as Better Auth's `INVALID_EMAIL_OR_PASSWORD` is found as
 * `auth.invalid_email_or_password`. A code that already carries the
 * domain is kept as it is, apart from the lower-casing.
 */
export function serverCode(
  domain: string,
  code: string | undefined | null
): string | undefined {
  if (!code) return undefined;
  const bare = code.startsWith(`${domain}.`)
    ? code.slice(domain.length + 1)
    : code;
  return bare ? `${domain}.${bare.toLowerCase()}` : undefined;
}

function readTextParams(value: unknown): TextParams | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  const params: Record<string, string | number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') params[key] = entry;
    else if (typeof entry === 'number' && Number.isFinite(entry))
      params[key] = entry;
  }
  return Object.keys(params).length ? params : undefined;
}

/**
 * The `code` and `params` a response body carries alongside its
 * message, at the top level or under an `error` object. Anything the
 * body does not carry stays absent, so the message shows unchanged.
 */
export function serverTextParts(body: unknown): {
  readonly code?: string;
  readonly params?: TextParams;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
  const record = body as Record<string, unknown>;
  const error =
    record.error &&
    typeof record.error === 'object' &&
    !Array.isArray(record.error)
      ? (record.error as Record<string, unknown>)
      : undefined;
  const code =
    (typeof record.code === 'string' && record.code.trim()
      ? record.code
      : undefined) ??
    (typeof error?.code === 'string' && error.code.trim()
      ? error.code
      : typeof error?.code === 'number'
        ? String(error.code)
        : undefined);
  const params = readTextParams(record.params) ?? readTextParams(error?.params);
  return {
    ...(code ? { code } : {}),
    ...(params ? { params } : {})
  };
}

/**
 * One server message in one interface language: the catalogue text for
 * its code with the supplied values filled in, or its own English
 * message when the code is missing or unknown, or when the catalogue
 * wording needs a value the response did not supply.
 */
export function translateServerText(
  text: ServerText,
  language: InterfaceLanguage
): string {
  const code = text.code?.trim();
  if (!code) return text.message;
  const entry = serverTextCatalogue.en[code];
  if (entry === undefined) return text.message;
  const missing = textPlaceholders(entry).some(
    (name) => text.params?.[name] === undefined
  );
  if (missing) return text.message;
  return translateInterfaceText(
    serverTextCatalogue,
    language,
    code,
    text.params
  );
}

/**
 * An engine-default label in the interface language, chosen by the id
 * of the thing it labels. The label is translated only while it still
 * equals the engine default for that id; a label a site overrode is
 * returned exactly as the site wrote it.
 */
export function translateDefaultLabel(
  code: string,
  label: string,
  language: InterfaceLanguage
): string {
  if (serverTextCatalogue.en[code] !== label) return label;
  return translateInterfaceText(serverTextCatalogue, language, code);
}
