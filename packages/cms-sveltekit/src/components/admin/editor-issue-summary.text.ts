import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** The issue summary. The heading and issue messages come from the caller. */
export const editorIssueSummaryText = defineInterfaceText({
  en: {
    suggestions: 'Suggestions'
  },
  pl: {
    suggestions: 'Sugestie'
  },
  de: {
    suggestions: 'Vorschläge'
  }
});
