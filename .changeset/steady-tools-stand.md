---
'@carlinacms/sveltekit': minor
'@carlinacms/module-news': minor
'@carlinacms/module-people': minor
'@carlinacms/module-crm': minor
'@carlinacms/module-calendar': minor
'@carlinacms/module-consent': minor
'@carlinacms/module-contact': minor
'@carlinacms/module-documentation': minor
'@carlinacms/module-booking': minor
---

The administration and the frontend editor look the same in every site: black on
white or white on black, in the system font, with no small capital labels above
headings, no pill-shaped labels and no coloured edges. The pages screen is a
table with a column per language, a search field and statuses in words, and
translations into every language can be started from it.

The bar of the frontend editor is one slim row of icons that say what they do
on hover and keyboard focus, with Publish in words. The controls on the page and
the format buttons follow. On a touch screen the words are written out.
Buttons are outlined; one action on each screen is filled.

A site's own CSS no longer restyles the frontend editor. `FrontendEditorAssets`
protects the controls, and a custom panel gets the same protection from a
`data-cms-ui` attribute on its root element. Controls can still be moved with
ordinary rules on their classes.

`resolveAdminThemePresentation` no longer derives colours from the site's theme
or returns `contrastFallbacks`; `ADMIN_THEME_ALIAS_IDS` and
`adminThemeAliasCss` are gone, and `adminColors` holds the palette.
`EditorDialog`, the page editor's `moduleNotice` and the contact notice have no
`eyebrow` any more. The classes `status-pill`, `translation-pill`, `review-dot`
and `language-chip` give way to the `StatusLabel` component and `plain-label`.

Migration: A site that recolours the administration sets the `--cms-admin-*`
variables in its own admin stylesheet. `--cms-admin-accent` is now a pale grey
in the light mode, for fills behind dark text: a site's own admin page that used
it for text, borders or outlines takes `--cms-admin-primary`, `--cms-admin-link`
or `--cms-admin-focus` instead. Rules a site wrote to restyle the
frontend editor's controls no longer apply; delete them, or set the
`--cms-admin-*` and `--cms-editor-*` variables instead.
