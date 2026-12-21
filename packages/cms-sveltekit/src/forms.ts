import { enhance } from '$app/forms';
import type { Attachment } from 'svelte/attachments';

type FormResult = Record<string, unknown> | undefined;

/**
 * The submit callback `enhance` accepts. It is read from `enhance` itself so
 * that it does not depend on where SvelteKit exports its own type.
 */
export type EnhanceSubmit<
  Success extends FormResult = Record<string, any>,
  Failure extends FormResult = Record<string, any>
> = NonNullable<Parameters<typeof enhance<Success, Failure>>[1]>;

/** The callback an `EnhanceSubmit` may return, after the promise resolves. */
type SubmitResponse<
  Success extends FormResult,
  Failure extends FormResult
> = Exclude<Awaited<ReturnType<EnhanceSubmit<Success, Failure>>>, void>;

type SubmitResult<
  Success extends FormResult,
  Failure extends FormResult
> = Parameters<SubmitResponse<Success, Failure>>[0];

/**
 * Progressive enhancement for a form as an attachment:
 * `<form method="POST" {@attach enhanceForm(submit)}>`.
 *
 * Every result is applied to the page the form was submitted from. SvelteKit 3
 * otherwise navigates to the action result's own location for a non-redirect
 * result, which drops a query string that an editor panel or a language view
 * is keyed by; SvelteKit 2 applies the result in place and ignores the option.
 */
export function enhanceForm<
  Success extends FormResult = Record<string, any>,
  Failure extends FormResult = Record<string, any>
>(submit?: EnhanceSubmit<Success, Failure>): Attachment<HTMLFormElement> {
  return (form) => {
    const enhanced = enhance<Success, Failure>(form, async (input) => {
      const response = submit ? await submit(input) : undefined;
      return (result: SubmitResult<Success, Failure>) => {
        const update = ((options: Record<string, unknown> = {}) =>
          result.update({
            ...options,
            navigate: false
          } as Parameters<typeof result.update>[0])) as typeof result.update;
        return response
          ? response({
              ...result,
              update
            })
          : update();
      };
    });
    return () => enhanced.destroy();
  };
}
