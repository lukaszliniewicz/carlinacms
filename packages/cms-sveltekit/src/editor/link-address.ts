import {
  linkScheme,
  type LinkScheme
} from '@carlinacms/core/editable-surfaces';
import {
  createInterfaceFormat,
  translateInterfaceText,
  type InterfaceTextKey,
  type TextParams
} from '@carlinacms/sveltekit/i18n/interface-text';
import { currentInterfaceLanguage } from '@carlinacms/sveltekit/i18n/use-interface-text.svelte';
import { linkAddressText } from './link-address.text';

const describedSchemes: Record<
  LinkScheme,
  InterfaceTextKey<typeof linkAddressText>
> = {
  internal: 'pageOnThisSite',
  https: 'webAddress',
  http: 'webAddress',
  mailto: 'emailAddress',
  tel: 'phoneNumber'
};

const text = (
  key: InterfaceTextKey<typeof linkAddressText>,
  params?: TextParams
): string =>
  translateInterfaceText(
    linkAddressText,
    currentInterfaceLanguage(),
    key,
    params
  );

/**
 * The address a link stores for what an editor typed: a bare email address,
 * phone number or domain gains its scheme, anything else stays as typed.
 */
export function normaliseLinkAddress(input: string): string {
  const value = input.trim();
  if (!value || linkScheme(value)) return value;
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/u.test(value)) return `mailto:${value}`;
  // A phone number, but not a dotted date: dots only after a country code.
  const phone = /^\+[\d\s().-]+$/.test(value) || /^[\d\s()-]+$/.test(value);
  if (phone && value.replace(/\D/g, '').length >= 6)
    return `tel:${value
      // `+44 (0)20` dials without the trunk zero.
      .replace(/^(\+\d{1,3})\s*\(0\)/, '$1')
      .replace(/[^\d+]/g, '')}`;
  if (
    /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?:[/?#:]|$)/iu.test(value)
  )
    return `https://${value}`;
  return value;
}

/** The longest address a page stores. */
export const maximumLinkAddressLength = 1000;

/** Why a link cannot store this address, or undefined when it can. */
export function linkAddressProblem(
  href: string,
  allowedSchemes?: readonly LinkScheme[]
): string | undefined {
  if (!href) return text('typeAddress');
  if (href.length > maximumLinkAddressLength)
    return text('addressTooLong', { count: maximumLinkAddressLength });
  const scheme = linkScheme(href);
  if (!scheme) return text('invalidAddress');
  if (allowedSchemes?.length && !allowedSchemes.includes(scheme)) {
    const language = currentInterfaceLanguage();
    const allowed = createInterfaceFormat(language).list(
      [
        ...new Set(
          allowedSchemes.map((item) =>
            translateInterfaceText(
              linkAddressText,
              language,
              describedSchemes[item]
            )
          )
        )
      ],
      'disjunction'
    );
    return text('notAllowed', { allowed });
  }
  return undefined;
}
