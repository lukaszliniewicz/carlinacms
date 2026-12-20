---
'@carlinacms/sveltekit': patch
---

Text edited in place becomes editable once the page has hydrated. The server's
HTML marked it editable, so on a slow device an editor could type into it
before the page took the element over and lose what they typed. Until then it
is read-only and out of the tab order.

Migration: None.
