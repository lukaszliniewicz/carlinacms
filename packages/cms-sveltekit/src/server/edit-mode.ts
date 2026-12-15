import type { Cookies } from '@sveltejs/kit';
import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';

function editModeConfiguration() {
  const { cookiePrefix, editModeCookie } = getConfiguredSiteDefinition().auth;
  const escapedCookiePrefix = cookiePrefix.replace(
    /[.*+?^${}()|[\]\\]/g,
    '\\$&'
  );
  const escapedEditModeCookie = editModeCookie.replace(
    /[.*+?^${}()|[\]\\]/g,
    '\\$&'
  );
  return {
    editModeCookie,
    editorAuthCookiePattern: new RegExp(
      `(?:^|;\\s*)(?:__Secure-|__Host-)?${escapedCookiePrefix}\\.`
    ),
    persistentEditCookiePattern: new RegExp(
      `(?:^|;\\s*)${escapedEditModeCookie}=1(?:;|$)`
    )
  };
}

export function shouldLoadEditorSession(
  pathname: string,
  cookieHeader: string,
  editQuery: string | null
) {
  const { editorAuthCookiePattern, persistentEditCookiePattern } =
    editModeConfiguration();
  return (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api/admin') ||
    editorAuthCookiePattern.test(cookieHeader) ||
    persistentEditCookiePattern.test(cookieHeader) ||
    editQuery === '1'
  );
}

export function hasEditorAuthCookie(cookieHeader: string) {
  return editModeConfiguration().editorAuthCookiePattern.test(cookieHeader);
}

export function editorSessionFailureAffectsRequest(
  pathname: string,
  cookieHeader: string,
  editQuery: string | null
) {
  if (!hasEditorAuthCookie(cookieHeader)) return false;
  const { persistentEditCookiePattern } = editModeConfiguration();
  return (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/v1') ||
    pathname.startsWith('/api/mcp') ||
    pathname === '/api/auth/get-session' ||
    persistentEditCookiePattern.test(cookieHeader) ||
    editQuery === '1'
  );
}

export function isPersistentEditMode(
  queryValue: string | null,
  cookieValue?: string
) {
  if (queryValue === '0') return false;
  return queryValue === '1' || cookieValue === '1';
}

export function resolveEditMode(user: unknown, url: URL, cookies: Cookies) {
  if (!user) return false;

  const { editModeCookie } = editModeConfiguration();
  const queryValue = url.searchParams.get('edit');
  if (queryValue === '1') {
    cookies.set(editModeCookie, '1', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      maxAge: 60 * 60 * 24 * 30
    });
  } else if (queryValue === '0') {
    cookies.delete(editModeCookie, { path: '/' });
  }

  return isPersistentEditMode(queryValue, cookies.get(editModeCookie));
}
