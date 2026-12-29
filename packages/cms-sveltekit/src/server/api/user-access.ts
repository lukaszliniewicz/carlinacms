/** What an account's stored role and suspension allow it at this moment. */
export function effectiveUserAccess(
  role: string | null,
  banned: boolean | null,
  banExpires: Date | null,
  now: Date
) {
  const roles = String(role ?? 'editor')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const isAdmin = roles.includes('admin');
  const canPublish = isAdmin || roles.includes('publisher');
  const isEditor =
    isAdmin || roles.includes('publisher') || roles.includes('editor');
  const activelyBanned = Boolean(banned && (!banExpires || banExpires > now));
  return { roles, isAdmin, canPublish, allowed: isEditor && !activelyBanned };
}
