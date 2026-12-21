// @vitest-environment jsdom
import { flushSync } from 'svelte';
import type { BeforeNavigate } from '@carlinacms/sveltekit/kit-compat';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectRoot } from '../helpers/effect-root.svelte';
import {
  createDraftSession,
  installDraftLeaveGuard
} from '../../packages/cms-sveltekit/src/editor/draft-session.svelte';
import type { DraftOutcome } from '../../packages/cms-sveltekit/src/editor/draft-transport';

const session = () =>
  createDraftSession<{ h1: string }, never>({
    transport: {
      save: () => new Promise<DraftOutcome>(() => undefined)
    },
    lockVersion: 1,
    autosaveDelay: 0,
    payload: () => ({ h1: 'A' })
  });

let destroy: (() => void) | undefined;

const mount = (
  draft: ReturnType<typeof session>,
  options: {
    beforeNavigate: Parameters<
      typeof installDraftLeaveGuard
    >[1]['beforeNavigate'];
    confirm: (text: string) => boolean;
  }
) => {
  destroy = effectRoot(() => {
    installDraftLeaveGuard(draft, {
      beforeNavigate: options.beforeNavigate,
      message: 'Leave and discard unsaved changes?',
      confirm: options.confirm
    });
  });
  flushSync();
};

afterEach(() => {
  destroy?.();
  destroy = undefined;
  document.body.innerHTML = '';
});

describe('draft session leave guard', () => {
  it('cancels navigation when the confirmation is declined', () => {
    const draft = session();
    draft.markChanged();
    const cancel = vi.fn();
    const confirm = vi.fn(() => false);
    let registered: ((navigation: BeforeNavigate) => void) | undefined;

    mount(draft, {
      beforeNavigate: (callback) => {
        registered = callback;
      },
      confirm
    });
    expect(registered).toBeDefined();
    registered?.({ type: 'link', cancel } as unknown as BeforeNavigate);

    expect(confirm).toHaveBeenCalledWith('Leave and discard unsaved changes?');
    expect(cancel).toHaveBeenCalledTimes(1);
    draft.dispose();
  });

  it('allows navigation when the confirmation is accepted', () => {
    const draft = session();
    draft.markChanged();
    const cancel = vi.fn();
    const confirm = vi.fn(() => true);

    mount(draft, {
      beforeNavigate: (callback) => {
        callback({ type: 'link', cancel } as unknown as BeforeNavigate);
      },
      confirm
    });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    draft.dispose();
  });

  it('does not prompt again on unload after a confirmed reloading navigation', () => {
    const draft = session();
    draft.markChanged();
    const confirm = vi.fn(() => true);
    let registered: ((navigation: BeforeNavigate) => void) | undefined;
    mount(draft, {
      beforeNavigate: (callback) => {
        registered = callback;
      },
      confirm
    });

    registered?.({
      type: 'link',
      willUnload: true,
      cancel: vi.fn()
    } as unknown as BeforeNavigate);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(unload.defaultPrevented).toBe(false);

    // The page stayed (a download, an empty response, Stop): the next
    // unload asks again.
    const later = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(true);
    draft.dispose();
  });

  it('lets the reload of a newer version through without a second prompt', () => {
    let prevented: boolean | undefined;
    const draft = createDraftSession<{ h1: string }, never>({
      transport: { save: () => new Promise<DraftOutcome>(() => undefined) },
      lockVersion: 1,
      autosaveDelay: 0,
      payload: () => ({ h1: 'A' }),
      // A browser fires beforeunload synchronously inside location.reload().
      reload: () => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        prevented = event.defaultPrevented;
      }
    });
    mount(draft, { beforeNavigate: () => undefined, confirm: () => true });
    draft.markChanged();
    flushSync();

    draft.loadNewer();
    expect(prevented).toBe(false);
    // Had the page stayed, leaving would still ask.
    expect(draft.leaveRequiresConfirmation()).toBe(true);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    draft.dispose();
  });

  it('does nothing for a page leave or when there is nothing to lose', () => {
    const dirty = session();
    dirty.markChanged();
    const cancel = vi.fn();
    const confirm = vi.fn(() => false);

    mount(dirty, {
      beforeNavigate: (callback) => {
        callback({ type: 'leave', cancel } as unknown as BeforeNavigate);
      },
      confirm
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    dirty.dispose();
    destroy?.();
    destroy = undefined;

    const clean = session();
    const cleanCancel = vi.fn();
    const cleanConfirm = vi.fn(() => false);
    mount(clean, {
      beforeNavigate: (callback) => {
        callback({
          type: 'goto',
          cancel: cleanCancel
        } as unknown as BeforeNavigate);
      },
      confirm: cleanConfirm
    });
    expect(cleanConfirm).not.toHaveBeenCalled();
    expect(cleanCancel).not.toHaveBeenCalled();
    clean.dispose();
  });

  it('prompts before unload only while changes are unsaved', () => {
    const draft = session();

    mount(draft, {
      beforeNavigate: () => undefined,
      confirm: () => false
    });
    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    draft.markChanged();
    flushSync();
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    // A plain Event keeps returnValue as a boolean; record the legacy string
    // assignment the listener makes, as a BeforeUnloadEvent would.
    const assignments: unknown[] = [];
    Object.defineProperty(dirtyEvent, 'returnValue', {
      configurable: true,
      get: () => '',
      set: (value: unknown) => {
        assignments.push(value);
      }
    });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
    expect(assignments).toEqual(['']);

    draft.dispose();
  });

  it('listens for unload only while edits are unsaved', () => {
    const draft = session();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const unloadCalls = (spy: typeof add) =>
      spy.mock.calls.filter(([type]) => String(type) === 'beforeunload').length;

    mount(draft, { beforeNavigate: () => undefined, confirm: () => false });
    expect(unloadCalls(add)).toBe(0);

    draft.markChanged();
    flushSync();
    expect(unloadCalls(add)).toBe(1);

    draft.dispose();
    flushSync();
    expect(unloadCalls(remove)).toBe(1);
    add.mockRestore();
    remove.mockRestore();
  });

  it('removes the unload listener on destroy', () => {
    const draft = session();
    draft.markChanged();

    mount(draft, {
      beforeNavigate: () => undefined,
      confirm: () => false
    });
    destroy?.();
    destroy = undefined;

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    draft.dispose();
  });
});
