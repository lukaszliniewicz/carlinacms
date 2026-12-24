---
'@carlinacms/sveltekit': patch
'@carlinacms/cli': patch
'@carlinacms/module-news': patch
---

Dark themes stay legible where styles used fixed colours. The News list, its
byline and its administration screen take their colours from the site's theme
and the admin theme instead of fixed light ones, and keep `--cms-accent` and
`--font-heading` where a site defines them. Links in the administration that
had the browser's default blue use the admin link colour, and the theme
screen's example button stays readable when a theme declares a primary colour
without the text colour that goes on it.

A new starter site declares its muted text, border and danger colours, so its
footer, borders and contact form can be read in the dark theme, and no longer
ships styles for sign-in and consent screens it does not have.

`admin-profile.css` and `editor-profile.css` import one file per part of the
interface. Their paths and rules are unchanged.

Migration: None. Existing sites keep their own `app.css`; a site on the
News module whose theme declares a surface colour sees it behind the News list
in place of a fixed pale grey.
