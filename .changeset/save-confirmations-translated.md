---
'@carlinacms/sveltekit': patch
---

The confirmation after saving or publishing a page ("Draft saved.", "Page
published.", and the translation view's "Both drafts saved." and its two
publishing variants) now carries a stable code, so the in-place editor, the
page editor and the translation view show it in the interface language. It was
English in every interface. REST and MCP answers keep the English `message`
and gain the `code`.

Site work: none required.

Migration: None.
