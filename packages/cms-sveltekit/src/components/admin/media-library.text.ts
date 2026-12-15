import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the media library screen itself; choosing and describing media
 * (upload, image description, credit and licence, crop and the point that
 * stays in view, sizes and file types) lives in media-picker.text.ts. */
export const mediaLibraryText = defineInterfaceText({
  en: {
    pageTitle: 'Media library | {site} editor',
    filesEyebrow: 'Files',
    introduction:
      'Upload images, videos or documents, then edit the descriptions in the original and in the translation and set the point that stays in view.',
    translationLanguage: 'Translation language',
    switchLanguageDiscard: 'Switch language and discard unsaved changes?',
    addMediaEyebrow: 'Add media',
    addFilesHeading: 'Bring files into the library',
    addIntro:
      'Upload your own file or import an openly licensed image with its attribution attached.',
    uploadFileHeading: 'Upload a file',
    uploadFileHelp:
      'Add an image, browser-compatible video, WebVTT captions, or a document from your computer.',
    chooseFile: 'Choose a file',
    uploadSelectedFile: 'Upload selected file',
    orDivider: 'or',
    findOpenImageHeading: 'Find an open image',
    findOpenImageHelp:
      'Review its creator and licence, then import the original.',
    libraryHeading: 'Library',
    filesOnPage: {
      one: '{count} file on this page',
      other: '{count} files on this page'
    },
    matchingFilesOnPage: {
      one: '{count} matching file on this page',
      other: '{count} matching files on this page'
    },
    deletePermanentlyConfirm: 'Delete permanently: {filename}?',
    deletePermanentlyLabel: 'Delete permanently: {filename}',
    variantCount: {
      one: '{count} variant',
      other: '{count} variants'
    },
    pdfDocument: 'PDF document',
    file: 'File',
    editDescriptions: 'Edit descriptions',
    editDescriptionsAsset: 'Edit descriptions: {filename}',
    openImageSearchEyebrow: 'Open image search',
    openverseImportHelp: 'Review attribution before importing an original.',
    closeOpenverseSearch: 'Close Openverse search'
  },
  pl: {
    pageTitle: 'Biblioteka mediów | Edytor witryny {site}',
    filesEyebrow: 'Pliki',
    introduction:
      'Prześlij obrazy, wideo lub dokumenty, a następnie edytuj opisy w oryginale i w tłumaczeniu oraz ustaw punkt, który pozostaje w polu widzenia.',
    translationLanguage: 'Język tłumaczenia',
    switchLanguageDiscard: 'Zmienić język i odrzucić niezapisane zmiany?',
    addMediaEyebrow: 'Dodaj media',
    addFilesHeading: 'Dodaj pliki do biblioteki',
    addIntro:
      'Prześlij własny plik lub zaimportuj obraz na otwartej licencji wraz z przypisaniem autorstwa.',
    uploadFileHeading: 'Prześlij plik',
    uploadFileHelp:
      'Dodaj obraz, wideo odtwarzane w przeglądarce, napisy WebVTT lub dokument z komputera.',
    chooseFile: 'Wybierz plik',
    uploadSelectedFile: 'Prześlij wybrany plik',
    orDivider: 'lub',
    findOpenImageHeading: 'Znajdź obraz na otwartej licencji',
    findOpenImageHelp:
      'Sprawdź autora i licencję, a następnie zaimportuj oryginał.',
    libraryHeading: 'Biblioteka',
    filesOnPage: {
      one: '{count} plik na tej stronie',
      few: '{count} pliki na tej stronie',
      many: '{count} plików na tej stronie',
      other: '{count} pliku na tej stronie'
    },
    matchingFilesOnPage: {
      one: '{count} pasujący plik na tej stronie',
      few: '{count} pasujące pliki na tej stronie',
      many: '{count} pasujących plików na tej stronie',
      other: '{count} pasującego pliku na tej stronie'
    },
    deletePermanentlyConfirm: 'Usunąć na stałe: {filename}?',
    deletePermanentlyLabel: 'Usuń na stałe: {filename}',
    variantCount: {
      one: '{count} wariant',
      few: '{count} warianty',
      many: '{count} wariantów',
      other: '{count} wariantu'
    },
    pdfDocument: 'Dokument PDF',
    file: 'Plik',
    editDescriptions: 'Edytuj opisy',
    editDescriptionsAsset: 'Edytuj opisy: {filename}',
    openImageSearchEyebrow: 'Wyszukiwanie obrazów o otwartej licencji',
    openverseImportHelp:
      'Sprawdź przypisanie autorstwa przed zaimportowaniem oryginału.',
    closeOpenverseSearch: 'Zamknij wyszukiwanie w Openverse'
  },
  de: {
    pageTitle: 'Mediathek | Editor für {site}',
    filesEyebrow: 'Dateien',
    introduction:
      'Laden Sie Bilder, Videos oder Dokumente hoch und bearbeiten Sie dann die Beschreibungen im Original und in der Übersetzung und legen Sie den Punkt fest, der im Bild bleibt.',
    translationLanguage: 'Sprache der Übersetzung',
    switchLanguageDiscard:
      'Sprache wechseln und ungespeicherte Änderungen verwerfen?',
    addMediaEyebrow: 'Medien hinzufügen',
    addFilesHeading: 'Dateien in die Mediathek bringen',
    addIntro:
      'Laden Sie Ihre eigene Datei hoch oder importieren Sie ein Bild mit offener Lizenz samt Urheberangabe.',
    uploadFileHeading: 'Datei hochladen',
    uploadFileHelp:
      'Fügen Sie ein Bild, ein Video, das im Browser abgespielt werden kann, WebVTT-Untertitel oder ein Dokument von Ihrem Computer hinzu.',
    chooseFile: 'Datei auswählen',
    uploadSelectedFile: 'Ausgewählte Datei hochladen',
    orDivider: 'oder',
    findOpenImageHeading: 'Bild mit offener Lizenz finden',
    findOpenImageHelp:
      'Prüfen Sie Urheber und Lizenz und importieren Sie dann das Original.',
    libraryHeading: 'Mediathek',
    filesOnPage: {
      one: '{count} Datei auf dieser Seite',
      other: '{count} Dateien auf dieser Seite'
    },
    matchingFilesOnPage: {
      one: '{count} übereinstimmende Datei auf dieser Seite',
      other: '{count} übereinstimmende Dateien auf dieser Seite'
    },
    deletePermanentlyConfirm: 'Endgültig löschen: {filename}?',
    deletePermanentlyLabel: 'Endgültig löschen: {filename}',
    variantCount: {
      one: '{count} Variante',
      other: '{count} Varianten'
    },
    pdfDocument: 'PDF-Dokument',
    file: 'Datei',
    editDescriptions: 'Beschreibungen bearbeiten',
    editDescriptionsAsset: 'Beschreibungen bearbeiten: {filename}',
    openImageSearchEyebrow: 'Suche nach Bildern mit offener Lizenz',
    openverseImportHelp:
      'Prüfen Sie die Urheberangabe, bevor Sie das Original importieren.',
    closeOpenverseSearch: 'Openverse-Suche schließen'
  }
});
