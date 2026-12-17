/**
 * The visitor's language choice. The language switcher writes it; `/` reads
 * it, on the server on the full tier and in the browser on the static tier.
 */
export const localeCookieName = '__SITE_ID___locale';

export function rememberLocale(locale: string) {
  document.cookie =
    `${localeCookieName}=${encodeURIComponent(locale)}; Path=/; ` +
    `Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
}
