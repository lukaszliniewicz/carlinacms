import { page } from '$app/state';
import {
  defaultInterfaceLanguage,
  isInterfaceLanguage,
  type InterfaceLanguage
} from './interface-languages';
import {
  createInterfaceFormat,
  translateInterfaceText,
  type InterfaceFormat,
  type InterfaceText,
  type Translate
} from './interface-text';
import {
  translateDefaultLabel,
  translateServerText,
  type ServerText
} from './server-text';

/**
 * The interface language of the current page. Admin pages and edit views
 * return `interfaceLanguage` from their loads; anything else is English.
 * Editor code only: public components must not import this module.
 */
export function currentInterfaceLanguage(): InterfaceLanguage {
  const value = (page.data as { interfaceLanguage?: unknown } | undefined)
    ?.interfaceLanguage;
  return isInterfaceLanguage(value) ? value : defaultInterfaceLanguage;
}

/**
 * Messages from a catalogue in the current interface language. The function
 * reads the language on every call, so markup that calls it follows a change
 * of language without a reload.
 */
export function useInterfaceText<Key extends string>(
  text: InterfaceText<Key>
): Translate<Key> {
  return (key, params) =>
    translateInterfaceText(text, currentInterfaceLanguage(), key, params);
}

/**
 * A server message in the current interface language, chosen by its
 * stable code. The server's English shows whenever the code is missing
 * or unknown, so callers can pass what a response carried as it came.
 */
export function useServerText(): (text: ServerText) => string {
  return (text) => translateServerText(text, currentInterfaceLanguage());
}

/**
 * An engine-default label in the current interface language, chosen by
 * the id of the thing it labels. A label a site overrode is returned
 * exactly as the site wrote it.
 */
export function useDefaultLabel(): (code: string, label: string) => string {
  return (code, label) =>
    translateDefaultLabel(code, label, currentInterfaceLanguage());
}

/** Dates, numbers, lists and language names in the interface language. */
export function useInterfaceFormat(): InterfaceFormat {
  return {
    get language() {
      return currentInterfaceLanguage();
    },
    date: (value, options) =>
      createInterfaceFormat(currentInterfaceLanguage()).date(value, options),
    number: (value, options) =>
      createInterfaceFormat(currentInterfaceLanguage()).number(value, options),
    list: (items, type) =>
      createInterfaceFormat(currentInterfaceLanguage()).list(items, type),
    languageName: (code, use) =>
      createInterfaceFormat(currentInterfaceLanguage()).languageName(code, use)
  };
}
