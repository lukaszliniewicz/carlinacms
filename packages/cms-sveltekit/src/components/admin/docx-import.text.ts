import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/**
 * The Word import dialog. Conversion errors raised by the importer itself
 * live in editor/editor.text.ts and are reused, not duplicated here.
 */
export const docxImportText = defineInterfaceText({
  en: {
    eyebrow: 'Document import',
    title: 'Import a Word document',
    description:
      'Word structure becomes editable blocks on the page. Visual formatting that does not carry meaning is intentionally left out.',
    closeLabel: 'Close Word import',
    chooseDocxError: 'Choose a Word document (.docx).',
    fileHint:
      'Word documents (.docx) only · up to 15 MB · converted in your browser before images are uploaded',
    chooseFileLabel: 'Choose a Word document',
    imageUploadFailed: 'Image {number} could not be uploaded.',
    unsupportedImageFormat:
      'Image {number} is in a format the editor cannot use ({format}) and was left out.',
    imageUploadOmitted:
      'Image {number} could not be uploaded and was left out.',
    noSupportedContent:
      'The document did not contain any supported page content.',
    imagesNeedAltText:
      'Imported images need a description in the page’s language before publishing.',
    insertFailed: 'The converted content could not be inserted.',
    structuralPreview: 'Structural preview',
    statsBlocks: {
      one: '{count} block',
      other: '{count} blocks'
    },
    statsTables: {
      one: '{count} table',
      other: '{count} tables'
    },
    statsImages: {
      one: '{count} image',
      other: '{count} images'
    },
    mammothNotes: {
      one: '{count} note from the conversion',
      other: '{count} notes from the conversion'
    },
    importing: 'Importing…',
    importBlocks: {
      one: 'Import {count} block',
      other: 'Import {count} blocks'
    }
  },
  pl: {
    eyebrow: 'Import dokumentu',
    title: 'Importuj dokument Word',
    description:
      'Struktura Word staje się edytowalnymi blokami na stronie. Formatowanie wizualne, które nie niesie znaczenia, jest celowo pomijane.',
    closeLabel: 'Zamknij import Word',
    chooseDocxError: 'Wybierz dokument Word (.docx).',
    fileHint:
      'Tylko dokumenty Word (.docx) · do 15 MB · konwersja w Twojej przeglądarce przed przesłaniem obrazów',
    chooseFileLabel: 'Wybierz dokument Word',
    imageUploadFailed: 'Nie można przesłać obrazu {number}.',
    unsupportedImageFormat:
      'Obraz {number} jest w formacie, którego edytor nie może użyć ({format}), i został pominięty.',
    imageUploadOmitted:
      'Nie można przesłać obrazu {number}, więc został pominięty.',
    noSupportedContent:
      'Dokument nie zawierał żadnej obsługiwanej treści strony.',
    imagesNeedAltText:
      'Zaimportowane obrazy wymagają opisu w języku strony przed publikacją.',
    insertFailed: 'Nie można wstawić przekonwertowanej treści.',
    structuralPreview: 'Podgląd struktury',
    statsBlocks: {
      one: '{count} blok',
      few: '{count} bloki',
      many: '{count} bloków',
      other: '{count} bloku'
    },
    statsTables: {
      one: '{count} tabela',
      few: '{count} tabele',
      many: '{count} tabel',
      other: '{count} tabeli'
    },
    statsImages: {
      one: '{count} obraz',
      few: '{count} obrazy',
      many: '{count} obrazów',
      other: '{count} obrazu'
    },
    mammothNotes: {
      one: '{count} uwaga z konwersji',
      few: '{count} uwagi z konwersji',
      many: '{count} uwag z konwersji',
      other: '{count} uwagi z konwersji'
    },
    importing: 'Importowanie…',
    importBlocks: {
      one: 'Importuj {count} blok',
      few: 'Importuj {count} bloki',
      many: 'Importuj {count} bloków',
      other: 'Importuj {count} bloku'
    }
  },
  de: {
    eyebrow: 'Dokumentimport',
    title: 'Word-Dokument importieren',
    description:
      'Die Word-Struktur wird zu bearbeitbaren Blöcken auf der Seite. Visuelle Formatierung ohne Bedeutung wird absichtlich weggelassen.',
    closeLabel: 'Word-Import schließen',
    chooseDocxError: 'Wählen Sie ein Word-Dokument (.docx).',
    fileHint:
      'Nur Word-Dokumente (.docx) · bis zu 15 MB · in Ihrem Browser konvertiert, bevor Bilder hochgeladen werden',
    chooseFileLabel: 'Word-Dokument auswählen',
    imageUploadFailed: 'Bild {number} konnte nicht hochgeladen werden.',
    unsupportedImageFormat:
      'Bild {number} liegt in einem Format vor, das der Editor nicht verwenden kann ({format}), und wurde weggelassen.',
    imageUploadOmitted:
      'Bild {number} konnte nicht hochgeladen werden und wurde weggelassen.',
    noSupportedContent:
      'Das Dokument enthielt keine unterstützten Seiteninhalte.',
    imagesNeedAltText:
      'Importierte Bilder benötigen vor der Veröffentlichung eine Beschreibung in der Sprache der Seite.',
    insertFailed: 'Die konvertierten Inhalte konnten nicht eingefügt werden.',
    structuralPreview: 'Strukturelle Vorschau',
    statsBlocks: {
      one: '{count} Block',
      other: '{count} Blöcke'
    },
    statsTables: {
      one: '{count} Tabelle',
      other: '{count} Tabellen'
    },
    statsImages: {
      one: '{count} Bild',
      other: '{count} Bilder'
    },
    mammothNotes: {
      one: '{count} Hinweis aus der Konvertierung',
      other: '{count} Hinweise aus der Konvertierung'
    },
    importing: 'Wird importiert …',
    importBlocks: {
      one: '{count} Block importieren',
      other: '{count} Blöcke importieren'
    }
  }
});
