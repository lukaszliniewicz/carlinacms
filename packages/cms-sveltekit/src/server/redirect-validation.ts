export type RedirectEdge = {
  id?: string;
  fromPath: string;
  toPath: string;
  active: boolean;
};

export function internalRedirectPath(
  value: FormDataEntryValue | string | null
) {
  const path = String(value ?? '').trim();
  return path.startsWith('/') &&
    !path.startsWith('//') &&
    !/[\r\n?#]/.test(path) &&
    path.length <= 500
    ? path
    : null;
}

export function createsRedirectLoop(
  existing: RedirectEdge[],
  candidate: { id?: string; fromPath: string; toPath: string; active: boolean }
) {
  if (!candidate.active) return false;
  const edges = new Map(
    existing
      .filter((entry) => entry.active && entry.id !== candidate.id)
      .map((entry) => [entry.fromPath, entry.toPath])
  );
  edges.set(candidate.fromPath, candidate.toPath);
  const seen = new Set<string>();
  let current = candidate.fromPath;
  while (edges.has(current)) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = edges.get(current)!;
  }
  return false;
}

/**
 * The address a redirect source reaches once routing has read it. The site
 * handle compares a request's path as it was sent, escapes and all, with the
 * stored source, while SvelteKit routes the decoded path and, on a site that
 * keeps or ignores trailing slashes, the path with a trailing slash. A
 * source in another spelling of a page's address therefore sends away every
 * visitor who arrives by that spelling (on such a site, every visitor), so
 * it is treated as the page's own address. Escapes are decoded as SvelteKit
 * decodes a path (an escaped `%` stays escaped); a malformed escape is kept,
 * as routing refuses the request.
 */
export function routedRedirectSource(path: string) {
  const trimmed = path.replace(/\/+$/u, '') || '/';
  try {
    return trimmed.split('%25').map(decodeURI).join('%25');
  } catch {
    return trimmed;
  }
}

/**
 * Whether two paths name the same address as the redirect and publication
 * columns compare them: their collation ignores letter case and accents.
 */
export function sameRoutedAddress(left: string, right: string) {
  return left.localeCompare(right, 'en', { sensitivity: 'base' }) === 0;
}
