import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

/** A draft that changed elsewhere: what happened and the two ways forward. */
export const draftConflictText = defineInterfaceText({
  en: {
    heading: 'Someone else saved this page while you were editing',
    stillPublished:
      'The page is still published. Load the newer version, then unpublish it again if you still want to.',
    changesKept:
      'Your changes are still here but have not been saved. Automatic saving is paused until you choose what to keep.',
    loadNewer: 'Load the newer version',
    overwriteMine: 'Overwrite with mine'
  },
  pl: {
    heading: 'Ktoś inny zapisał tę stronę podczas Twojej edycji',
    stillPublished:
      'Strona jest nadal opublikowana. Wczytaj nowszą wersję, a następnie ponownie wycofaj stronę z publikacji, jeśli nadal tego chcesz.',
    changesKept:
      'Twoje zmiany nadal tu są, ale nie zostały zapisane. Automatyczne zapisywanie jest wstrzymane, dopóki nie wybierzesz, co zachować.',
    loadNewer: 'Wczytaj nowszą wersję',
    overwriteMine: 'Nadpisz moimi zmianami'
  },
  de: {
    heading:
      'Jemand anderes hat diese Seite gespeichert, während Sie sie bearbeitet haben',
    stillPublished:
      'Die Seite ist weiterhin veröffentlicht. Laden Sie die neuere Version, und ziehen Sie die Veröffentlichung dann erneut zurück, wenn Sie dies weiterhin möchten.',
    changesKept:
      'Ihre Änderungen sind weiterhin vorhanden, wurden aber nicht gespeichert. Das automatische Speichern ist angehalten, bis Sie wählen, was Sie behalten möchten.',
    loadNewer: 'Neuere Version laden',
    overwriteMine: 'Mit meinen Änderungen überschreiben'
  }
});
