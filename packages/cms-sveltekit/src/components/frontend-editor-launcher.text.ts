import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * The launcher signed-in editors see on public pages. Anonymous visitors load
 * it too, so it reads these entries directly instead of through the
 * translation helpers.
 */
export const frontendEditorLauncherText = defineInterfaceText({
  en: {
    websiteEditing: 'Website editing',
    editThisPage: 'Edit this page',
    openEditor: 'Open editor'
  },
  pl: {
    websiteEditing: 'Edycja witryny',
    editThisPage: 'Edytuj tę stronę',
    openEditor: 'Otwórz edytor'
  },
  de: {
    websiteEditing: 'Website bearbeiten',
    editThisPage: 'Diese Seite bearbeiten',
    openEditor: 'Editor öffnen'
  }
});
