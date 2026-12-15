import { getConfiguredSiteDefinition } from '@carlinacms/core/application-context';

export const USER_PROVISIONING_METHODS = [
  'email_link',
  'temporary_password'
] as const;

export type UserProvisioningMethod = (typeof USER_PROVISIONING_METHODS)[number];

export const PASSWORD_CHANGE_PATH = '/admin/change-password';

function persistentEditCookiePattern() {
  const cookie = getConfiguredSiteDefinition().auth.editModeCookie;
  const escaped = cookie.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|;\\s*)${escaped}=1(?:;|$)`);
}

export function isUserProvisioningMethod(
  value: unknown
): value is UserProvisioningMethod {
  return (
    typeof value === 'string' &&
    USER_PROVISIONING_METHODS.includes(value as UserProvisioningMethod)
  );
}

export function configuredUserProvisioningMethod(
  value: unknown
): UserProvisioningMethod {
  return isUserProvisioningMethod(value) ? value : 'email_link';
}

export function passwordChangeRestrictedRequest(
  pathname: string,
  cookieHeader = '',
  editQuery: string | null = null
) {
  if (pathname === PASSWORD_CHANGE_PATH) return false;
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/v1') ||
    pathname.startsWith('/api/mcp')
  )
    return true;
  // The edit-mode cookie restricts page views only. Sign-in, reading the
  // session and signing out must work, or a person who once used edit mode
  // could never reach the password change.
  if (pathname.startsWith('/api/')) return false;
  return editQuery === '1' || persistentEditCookiePattern().test(cookieHeader);
}
