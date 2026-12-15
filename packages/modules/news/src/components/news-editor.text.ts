import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** Words for the News frontend editor: creating an original article. */
export const newsEditorText = defineInterfaceText({
  en: {
    newsEditing: 'News editing',
    draftsVisible: 'Draft articles are visible in this view.',
    newArticle: 'New article',
    createOriginalArticle: 'Create an original article',
    originalDraftHelp:
      'This creates a private draft: {language}. The page then opens so you can edit its hero image and content.',
    headline: 'Headline',
    address: 'Address',
    authorship: 'Authorship',
    nameOnly: 'Name only',
    noAuthorAttribution: 'No author attribution',
    authorByline: 'Author byline',
    introduction: 'Introduction',
    featureThisArticle: 'Feature this article',
    creating: 'Creating…',
    createAndEditArticle: 'Create and edit article',
    editArticle: 'Edit article',
    couldNotCreateArticle: 'Could not create the article.',
    publishHelpAdmin:
      'When the page is ready, use Publish in the editing toolbar.',
    publishHelpDraft:
      'Save the article as a draft; someone who may publish can do so from the editing toolbar.'
  },
  pl: {
    newsEditing: 'Edycja aktualności',
    draftsVisible: 'Wersje robocze artykułów są widoczne w tym widoku.',
    newArticle: 'Nowy artykuł',
    createOriginalArticle: 'Utwórz artykuł w oryginale',
    originalDraftHelp:
      'Tworzy to prywatną wersję roboczą: {language}. Następnie strona otwiera się, aby edytować jej obraz główny i treść.',
    headline: 'Nagłówek',
    address: 'Adres',
    authorship: 'Autorstwo',
    nameOnly: 'Tylko nazwa',
    noAuthorAttribution: 'Bez przypisania autora',
    authorByline: 'Podpis autora',
    introduction: 'Wstęp',
    featureThisArticle: 'Wyróżnij ten artykuł',
    creating: 'Tworzenie…',
    createAndEditArticle: 'Utwórz artykuł i edytuj go',
    editArticle: 'Edytuj artykuł',
    couldNotCreateArticle: 'Nie można utworzyć artykułu.',
    publishHelpAdmin:
      'Gdy strona będzie gotowa, użyj przycisku „Opublikuj” na pasku edycji.',
    publishHelpDraft:
      'Zapisz artykuł jako wersję roboczą; osoba z uprawnieniami do publikowania opublikuje go na pasku edycji.'
  },
  de: {
    newsEditing: 'Aktuelles bearbeiten',
    draftsVisible: 'Artikelentwürfe sind in dieser Ansicht sichtbar.',
    newArticle: 'Neuer Artikel',
    createOriginalArticle: 'Einen Artikel im Original erstellen',
    originalDraftHelp:
      'Dies erstellt einen privaten Entwurf: {language}. Anschließend öffnet sich die Seite, damit Sie das Titelbild und den Inhalt bearbeiten können.',
    headline: 'Überschrift',
    address: 'Adresse',
    authorship: 'Autorenschaft',
    nameOnly: 'Nur Name',
    noAuthorAttribution: 'Keine Autorenzuordnung',
    authorByline: 'Autorenzeile',
    introduction: 'Einleitung',
    featureThisArticle: 'Diesen Artikel hervorheben',
    creating: 'Wird erstellt …',
    createAndEditArticle: 'Artikel erstellen und bearbeiten',
    editArticle: 'Artikel bearbeiten',
    couldNotCreateArticle: 'Der Artikel konnte nicht erstellt werden.',
    publishHelpAdmin:
      'Wenn die Seite bereit ist, verwenden Sie „Veröffentlichen“ in der Bearbeitungsleiste.',
    publishHelpDraft:
      'Speichern Sie den Artikel als Entwurf; wer veröffentlichen darf, kann ihn in der Bearbeitungsleiste veröffentlichen.'
  }
});
