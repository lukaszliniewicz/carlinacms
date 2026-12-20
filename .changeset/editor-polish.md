---
'@carlinacms/sveltekit': patch
---

Editor polish for collections and lists:

- Collection screens call their entries items, and the messages the server
  sends about collections and their items (validation, titles, slugs, tags,
  save conflicts and refusals such as a missing item or language) now carry a
  code and appear in the editor's language, in English, Polish and German.
  Every refusal from the localized record store has a `record.*` code, so the
  People module's API answers carry one too; its own wording is unchanged.
- A list item's move buttons follow the list's layout: left and right when the
  items sit side by side, up and down when they stack. Their labels name the
  item and are translated.
- In More fields, a list item's heading adds its first text, for example
  "Feature 2: Fast setup".
- The list controls, the draft conflict notice and the editor issue summary
  carry their styles with their script. A site that loads its edit view on
  demand no longer links those stylesheets on every public page, and the public
  bundle gate now fails when the edit view would add one.
- The admin header's theme button is labelled in the editor's language.

Site work: none required.

Migration: None.
