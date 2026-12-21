// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const destroy = vi.fn();
const enhance = vi.fn(() => ({ destroy }));
vi.mock('$app/forms', () => ({ enhance }));

const { enhanceForm } = await import('../../packages/cms-sveltekit/src/forms');

describe('enhanceForm', () => {
  it('enhances the form with the submit callback and removes it on cleanup', () => {
    const form = document.createElement('form');
    const submit = vi.fn();

    const cleanup = enhanceForm(submit)(form);

    expect(enhance).toHaveBeenCalledWith(form, submit);
    expect(destroy).not.toHaveBeenCalled();
    expect(typeof cleanup).toBe('function');
    (cleanup as () => void)();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('enhances without a callback', () => {
    const form = document.createElement('form');
    enhanceForm()(form);
    expect(enhance).toHaveBeenLastCalledWith(form, undefined);
  });
});
