---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/cli': patch
---

The interface messages gain the public chrome labels a site needs in every
language: `skipToContent`, `footerNavigation`, and `themeUseLight`,
`themeUseDark` and `themeUseSystem` for the theme toggle, with English and
German text. `themeToggleLabels(messages)` from
`@carlinacms/sveltekit/i18n/messages` gives `ThemeToggle` its labels, and the
engine's `SiteHeader` uses it. `ThemeToggle` titles its button with the label
when no titles are given, so a translated label no longer carries an English
suffix.

`setContentRendererMessages(() => data.messages)` from
`@carlinacms/sveltekit/content/content-renderer-labels` gives every
`ContentRenderer` below it the media viewer, code block and diagram labels of
the page's language, so a body rendered through `EditableRichText` now
follows it too. A label passed to `ContentRenderer` replaces only its own
field; the others keep the page's language.

Sites created from the CLI template label their header, skip link and theme
toggle from the page's messages, and their locale layout calls
`setContentRendererMessages`.

A stored message catalogue that lacks a key the engine added later takes the
built-in text for that key instead of failing the page, as module messages
already did. A key with no text anywhere still refuses.

Site work: pass `messages` to the site's header and footer and use these keys
for the landmarks, the skip link and the theme toggle; call
`setContentRendererMessages` in the locale layout; run `pnpm db:seed` so the
new labels appear among the language's messages in the admin. The upgrade
guide shows each step.

Migration: None.
