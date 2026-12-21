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

/**
 * Progressive enhancement for a form as an attachment:
 * `<form method="POST" {@attach enhanceForm(submit)}>`.
 */
export function enhanceForm<
  Success extends FormResult = Record<string, any>,
  Failure extends FormResult = Record<string, any>
>(submit?: EnhanceSubmit<Success, Failure>): Attachment<HTMLFormElement> {
  return (form) => {
    const enhanced = enhance(form, submit);
    return () => enhanced.destroy();
  };
}
