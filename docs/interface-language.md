# Interface language

The editing and administration interface ships in English, Polish and
German, independently of the languages a site publishes in: a site in English
and German can be edited in Polish. This guide says how interface text is
stored, how the language is chosen, and how to write and translate it.

## How it works

- **Catalogues.** Interface text lives in catalogues next to the components
  that use it, in files named `<area>.text.ts`. Each declares every message in
  all three languages:

  ```ts
  import { defineInterfaceText } from '@carlinacms/sveltekit/i18n/interface-text';

  export const historyText = defineInterfaceText({
    en: { title: 'History', restore: 'Restore this version' },
    pl: { title: 'Historia', restore: 'Przywróć tę wersję' },
    de: { title: 'Verlauf', restore: 'Diese Version wiederherstellen' }
  });
  ```

  English defines the keys. Polish and German must have exactly the same keys,
  which the type checker enforces.
- **Components** read messages through
  `useInterfaceText(historyText)` and dates, numbers, lists and language
  names through `useInterfaceFormat()`, both from
  `@carlinacms/sveltekit/i18n/use-interface-text.svelte`. Words used across
  the interface (Save, Cancel, Close) are in `commonText` in
  `@carlinacms/sveltekit/i18n/common.text`.
- **Plural forms.** A message whose wording depends on a number is an object
  of plural forms selected by `{count}`:
  `{ one: '{count} change', other: '{count} changes' }`. Polish needs `one`,
  `few`, `many` and `other`; German `one` and `other`.
- **Choosing the language.** A person's saved choice (the
  `carlinacms_interface_language` cookie, set from the language menu), then
  the first language their browser accepts that the interface ships in, then
  English. `createSiteHandle` puts it in `locals.interfaceLanguage`. Admin
  pages receive it from the engine's admin layout load and set the document's
  `lang` to it. The frontend edit view receives it from the site's own public
  page loader, which passes it for signed-in people only, as the starter's
  `src/lib/site/server/load-public-page.ts` does. A loader that leaves it out
  gets the frontend editor in English.
- **Mixed languages on one page.** In the frontend editor the page is in its
  content language and the editing controls are in the interface language, so
  the controls' outermost element carries `lang` with the interface language.
- **Server text.** Operations, REST and MCP keep answering in English for
  agents and logs. The interface shows a translated message chosen by the
  response's `code`, with the server's English as the fallback.
- **Site words.** Labels a site declares for its own sections and fields are
  the site's words, written in the language its editors use. The platform does
  not translate them.
- **Modules** ship their own catalogues on the same pattern.
- **Checks.** `tests/unit/interface-text-catalogues.test.ts` reads every
  `*.text.ts` in the packages and fails on different keys, different
  placeholders, missing plural forms, empty text, straight quotation marks in
  Polish or German, and the developer words listed below.
- **Accessibility.** `aria-label`, `title`, `placeholder` and confirmation
  text are messages like any other.

## Writing English

1. **Use the glossary's words.** The interface never shows developer
   vocabulary: slug, locale, BCP 47, schema, payload, lock version,
   implementation, surface, source page, target, JSON, UUID, raw IDs, H1, MCP
   or OAuth (the last two only on the screens that set up agent access).
2. **Sentence case** for everything, including buttons and headings. British
   spelling: catalogue, colour, organise.
3. **Buttons** start with a verb and name what they act on when that is not
   obvious: "Publish page", "Restore this version".
4. **Messages** say what happened and what to do next, without blame and
   without exclamation marks: "The page was changed elsewhere. Reload it to see
   the newest version."
5. **No fragments.** One message is a whole sentence or a whole label. Never
   build a sentence from pieces, never lower-case a value, and never put "a" or
   "an" before one.
6. **Values inside messages** (a site's field label, a language, a file name)
   go where no grammar depends on them, typically after a colon:
   "Remove: {label}", "Language: {language}". Polish and German change a
   noun's ending with its role in the sentence, and a value cannot.
7. **Numbers that change the wording** use plural forms. Dates, lists and
   language names come from `useInterfaceFormat()`, never assembled by hand.
8. **No markup in messages.** Split a message around a link or emphasis.
9. **Keys** name the meaning, not the wording: `publishBlocked`, not
   `pleaseFixErrors`.

## Polish

- Address the reader in the second person singular in a way that shows no
  gender: "Nie zapisano zmian", "Masz niezapisane zmiany", not "Zapomniałeś".
  Avoid pronouns; where one is needed, write Twój and Ty with a capital.
- Buttons are imperatives: Zapisz, Opublikuj stronę, Anuluj.
- Errors use the impersonal present: "Nie można zapisać strony."
- Labels are in the nominative. A value goes after a colon: "Język: {language}".
- Quotation marks „…”, a spaced en dash ( – ), numbers and dates from the
  formatter. Language names are lower-case (angielski); the formatter does it.

## German

- Address the reader as Sie. Buttons and commands are infinitives: Speichern,
  Seite veröffentlichen, Abbrechen.
- Error messages are complete sentences ending with a full stop, never an
  exclamation mark.
- No article or adjective agrees with a value: "Entfernen: {label}".
- People are named neutrally (Redaktion, Administration) or in pair forms; no
  gender sign.
- Quotation marks „…“, a spaced en dash ( – ), multi-word loans hyphenated
  (Social-Media-Bild). Standard German as used in Germany.
- German runs about a third longer than English: check the screen and shorten
  by rewording, never with an ellipsis.

## Glossary

| English | Polish | German | Replaces |
| --- | --- | --- | --- |
| page | strona | Seite | |
| original (the page its translations follow) | oryginał | Original | source page, primary page |
| translation | tłumaczenie | Übersetzung | target, variant |
| language | język | Sprache | locale, language code, BCP 47 |
| draft | wersja robocza | Entwurf | draft version, lock version |
| published | opublikowana | veröffentlicht | live |
| publish | opublikuj | veröffentlichen | |
| unpublish | wycofaj z publikacji | Veröffentlichung zurückziehen | |
| version (of a published page) | wersja | Version | revision |
| history | historia | Verlauf | revisions |
| preview | podgląd | Vorschau | |
| address (of a page) | adres | Adresse | slug, path |
| section (a structured part of a page) | sekcja | Abschnitt | surface, implementation content, schema |
| field | pole | Feld | field path |
| block (in page text) | blok | Block | node |
| image | obraz | Bild | media item, for images |
| image description | opis obrazu | Bildbeschreibung | alt text |
| file | plik | Datei | asset |
| media library | biblioteka mediów | Mediathek | |
| menu (site navigation) | menu | Menü | navigation |
| item (in a list) | element | Eintrag | collection item, record |
| reviewed (translation) | sprawdzone | geprüft | approved |
| out of date (translation) | nieaktualne | veraltet | outdated, stale |
| changed elsewhere | zmieniono w innym miejscu | an anderer Stelle geändert | conflict, stale lock |
| side by side | obok siebie | nebeneinander | paired workspace |
| undo | cofnij | rückgängig machen (button: Rückgängig) | |
| discard changes | odrzuć zmiany | Änderungen verwerfen | |
| sign in | zaloguj się | anmelden | log in |
| search results | wyniki wyszukiwania | Suchergebnisse | SEO |
| sharing | udostępnianie | Teilen | social, Open Graph |
