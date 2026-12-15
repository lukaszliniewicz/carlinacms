import { describe, expect, it } from 'vitest';
import {
  isPersistentEditMode,
  shouldLoadEditorSession
} from '@carlinacms/sveltekit/server/edit-mode';

describe('persistent frontend edit mode', () => {
  it('enters from the query parameter and remains active from its cookie', () => {
    expect(isPersistentEditMode('1')).toBe(true);
    expect(isPersistentEditMode(null, '1')).toBe(true);
  });

  it('exits explicitly even when the persistence cookie is present', () => {
    expect(isPersistentEditMode('0', '1')).toBe(false);
  });

  it('does not activate without an entry signal', () => {
    expect(isPersistentEditMode(null)).toBe(false);
  });
});

describe('frontend editor session detection', () => {
  it('recognizes Better Auth cookies in development and secure production forms', () => {
    expect(
      shouldLoadEditorSession('/en', 'northstar.session_token=token', null)
    ).toBe(true);
    expect(
      shouldLoadEditorSession(
        '/en',
        '__Secure-northstar.session_token=token',
        null
      )
    ).toBe(true);
    expect(
      shouldLoadEditorSession(
        '/en',
        '__Host-northstar.session_token=token',
        null
      )
    ).toBe(true);
  });

  it('recognizes editor routes and explicit edit-mode entry signals', () => {
    expect(shouldLoadEditorSession('/admin', '', null)).toBe(true);
    expect(shouldLoadEditorSession('/api/admin/pages', '', null)).toBe(true);
    expect(shouldLoadEditorSession('/en/team', '', '1')).toBe(true);
    expect(
      shouldLoadEditorSession('/en/team', 'northstar_edit_mode=1', null)
    ).toBe(true);
  });

  it('does not resolve a session for an anonymous public request', () => {
    expect(
      shouldLoadEditorSession('/en/team', 'analytics=accepted', null)
    ).toBe(false);
  });
});
