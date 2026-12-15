import { error, redirect } from '@sveltejs/kit';

export function requireEditor(locals: App.Locals) {
  if (!locals.user || !locals.session) redirect(303, '/admin/login');
  const roles = String(locals.user.role ?? 'editor').split(',');
  const isAdmin = roles.includes('admin');
  const canPublish = isAdmin || roles.includes('publisher');
  if (
    !roles.some(
      (role) => role === 'admin' || role === 'publisher' || role === 'editor'
    )
  )
    error(403, 'Editor access required.');
  return {
    user: locals.user,
    session: locals.session,
    isAdmin,
    canPublish
  };
}

export function requirePublisher(locals: App.Locals) {
  const access = requireEditor(locals);
  if (!access.canPublish) error(403, 'Publisher access required.');
  return access;
}

export function requireAdmin(locals: App.Locals) {
  const access = requireEditor(locals);
  if (!access.isAdmin) error(403, 'Administrator access required.');
  return access;
}
