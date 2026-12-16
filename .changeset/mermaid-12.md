---
'@carlinacms/sveltekit': patch
---

Mermaid diagrams render with Mermaid 12.4.1 (from 11.16.0), and DOMPurify
moves to 3.5.1 (from 3.4.12). Mermaid 12 requires DOMPurify 3.4.17 or later,
so the two move together: a site then resolves a single DOMPurify copy, which
the jsdom shim behind server-side diagram validation needs.

Migration: None.
