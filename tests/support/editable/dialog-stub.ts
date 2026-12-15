import { onTestFinished } from 'vitest';

/** jsdom has no modal dialogs: opening and closing only set `open`. */
export function stubModalDialogs() {
  for (const name of ['showModal', 'close'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLDialogElement.prototype,
      name
    );
    Object.defineProperty(HTMLDialogElement.prototype, name, {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = name === 'showModal';
      }
    });
    onTestFinished(() => {
      if (descriptor)
        Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    });
  }
}
