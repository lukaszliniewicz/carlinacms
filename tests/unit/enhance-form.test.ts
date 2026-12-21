// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { EnhanceSubmit } from '../../packages/cms-sveltekit/src/forms';

const destroy = vi.fn();
const enhance = vi.fn((form: HTMLFormElement, submit?: unknown) => {
  void form;
  void submit;
  return { destroy };
});
vi.mock('$app/forms', () => ({ enhance }));

const { enhanceForm } = await import('../../packages/cms-sveltekit/src/forms');

type WrappedSubmit = (input: unknown) => Promise<(result: unknown) => unknown>;

type UpdateOptions = { reset?: boolean; refreshAll?: boolean };

function response(update: (options?: UpdateOptions) => Promise<void>) {
  const form = document.createElement('form');
  return {
    action: new URL('http://localhost/admin/languages?messages=fr'),
    formData: new FormData(),
    formElement: form,
    result: { type: 'success', status: 200, location: '/admin/languages' },
    update
  };
}

/** The submit wrapper `enhanceForm` handed to `enhance` in the last call. */
function lastWrapper(): WrappedSubmit {
  const call = enhance.mock.calls.at(-1);
  if (!call) throw new Error('enhanceForm did not call enhance');
  return call[1] as WrappedSubmit;
}

describe('enhanceForm', () => {
  it('enhances the form with a submit wrapper and removes it on cleanup', () => {
    const form = document.createElement('form');
    const submit = vi.fn();

    const cleanup = enhanceForm(submit as unknown as EnhanceSubmit)(form);

    expect(enhance).toHaveBeenCalledOnce();
    expect(enhance.mock.calls[0][0]).toBe(form);
    expect(typeof enhance.mock.calls[0][1]).toBe('function');
    expect(destroy).not.toHaveBeenCalled();
    expect(typeof cleanup).toBe('function');
    (cleanup as () => void)();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('applies the callback result in place, keeping the page address', async () => {
    const submit: EnhanceSubmit =
      () =>
      ({ update }) =>
        update({ reset: false });
    enhanceForm(submit)(document.createElement('form'));

    const respond = await lastWrapper()({});
    const update = vi.fn(async () => {});
    await respond(response(update));

    expect(update).toHaveBeenCalledWith({ reset: false, navigate: false });
  });

  it('applies the default result in place without a callback', async () => {
    enhanceForm()(document.createElement('form'));

    const respond = await lastWrapper()({});
    const update = vi.fn(async () => {});
    await respond(response(update));

    expect(update).toHaveBeenCalledWith({ navigate: false });
  });
});
