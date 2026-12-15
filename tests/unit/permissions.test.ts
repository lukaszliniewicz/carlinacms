import { describe, expect, it } from 'vitest';
import {
  requireAdmin,
  requireEditor,
  requirePublisher
} from '@carlinacms/sveltekit/server/permissions';

function thrownMessage(run: () => unknown): string {
  try {
    run();
  } catch (cause) {
    const body = (cause as { body?: { message?: unknown } }).body;
    return String(body?.message ?? cause);
  }
  throw new Error('Expected the call to throw.');
}

function locals(role: string) {
  return {
    user: { id: 'user-1', role, twoFactorEnabled: false },
    session: { id: 'session-1' }
  } as App.Locals;
}

describe('administrator permissions', () => {
  it('allows an administrator to work without enabling TOTP', () => {
    const access = requireAdmin(locals('admin'));

    expect(access.isAdmin).toBe(true);
    expect(access.canPublish).toBe(true);
    expect(access.user.twoFactorEnabled).toBe(false);
  });

  it('treats a publisher as an editor who may publish, not an administrator', () => {
    const editorAccess = requireEditor(locals('publisher'));
    expect(editorAccess.isAdmin).toBe(false);
    expect(editorAccess.canPublish).toBe(true);

    const publisherAccess = requirePublisher(locals('publisher'));
    expect(publisherAccess.canPublish).toBe(true);

    expect(thrownMessage(() => requireAdmin(locals('publisher')))).toBe(
      'Administrator access required.'
    );
  });

  it('keeps an editor below publishing and administration', () => {
    const editorAccess = requireEditor(locals('editor'));
    expect(editorAccess.isAdmin).toBe(false);
    expect(editorAccess.canPublish).toBe(false);

    expect(thrownMessage(() => requirePublisher(locals('editor')))).toBe(
      'Publisher access required.'
    );
    expect(thrownMessage(() => requireAdmin(locals('editor')))).toBe(
      'Administrator access required.'
    );
  });

  it('reads comma-separated roles', () => {
    const access = requireEditor(locals('editor,publisher'));
    expect(access.isAdmin).toBe(false);
    expect(access.canPublish).toBe(true);
  });
});
