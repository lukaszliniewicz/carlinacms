import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** The shared editor dialog. Its title and text come from the caller. */
export const editorDialogText = defineInterfaceText({
  en: {
    closeDialog: 'Close dialog'
  },
  pl: {
    closeDialog: 'Zamknij okno dialogowe'
  },
  de: {
    closeDialog: 'Dialog schließen'
  }
});
