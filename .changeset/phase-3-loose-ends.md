---
'@carlinacms/sveltekit': patch
---

Close small gaps left by data blocks and the page model work.

A redirect can no longer hide a live page. The redirect screen and the
`add_redirect` and `update_redirect` tools refuse an active redirect from the
address of a published page (`/{locale}` for a home page, `/{locale}/{slug}`
otherwise) with `redirects.source_live_page`. The address is compared as the
site handle compares redirect paths, so a variant that differs only in letter
case is refused too. A redirect from that address may still be
saved switched off, and turned on once the page is unpublished or has moved.
Kinds a module routes under its own path are not affected. A redirect that
already leads from a live page's address keeps working; it is refused only
when it is next changed or turned on, and turning it off or removing it is
the fix.

Translation review now checks that a data block translates a data block of
the same kind. A translated block linked to a source data block of another
kind, or a data block linked to an ordinary block, counts as outdated,
whatever status a client saves for it, so it holds back a required review
and asks for acknowledgement under an advisory one. Ordinary blocks are not
compared with each other.

The refusals of `setPrimaryLocale` (`set_primary_locale`) carry `locales.*`
codes, translated in every interface language, like the other language
refusals. The redirect and language MCP tools now report the service's code
as the error code instead of a generic one; the status and retry hint are
unchanged.

The block palette shows a data block's label in the interface language from
the `labels` map `defineDataBlock` already accepts, falling back to `label`
when a language has no label or an empty one.

Migration: None.
