---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
---

The deprecated compatibility names are gone. `@carlinacms/core/content-types` no
longer exports the `Locale` alias (use `LocaleCode`) or the
`TranslationFieldKey` alias (use `TranslationFieldPath`);
`@carlinacms/core/media-localization` no longer exports the
`LegacyMediaAltFields` type, though the `altEn` and `altDe` columns it described
keep being read and mirrored; `isLocalImageSource` is gone from
`@carlinacms/sveltekit/server/content/sanitize` (use `isLocalMediaSource`); and
`RegularPage` no longer accepts the `structuredEditor` snippet, nor does
`@carlinacms/sveltekit/editor/structured-surfaces` export
`StructuredEditorContext`. `RegularPage` always renders its own structured
editor, and a site that built in-place editing through the snippet uses the edit
primitives instead.

Site work: rename `Locale` to `LocaleCode` and `TranslationFieldKey` to
`TranslationFieldPath` in the site's source (`import { LocaleCode as Locale }`
keeps a file unchanged), and move any `structuredEditor` snippet to the edit
primitives. `carlinacms upgrade` does not rewrite these.

Migration: None.
