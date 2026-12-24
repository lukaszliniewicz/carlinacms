---
'@carlinacms/core': minor
'@carlinacms/sveltekit': minor
'@carlinacms/cli': patch
---

The Theme screen sets a whole palette with one slider. It starts at the hue of
the site's main colour, changes the editable base colours in light and dark, and
puts the old ones back on request. Success, warning and danger colours stay as
they are. The preview now shows the accent colour too.

`@carlinacms/core/theme-palette` adds `huePaletteValues`, the palette for a
theme's editable colours, and `colorHue`, the hue of a colour.

In the administration, sliders no longer sit in a text field's box, colour
swatches keep their size, and the language menu matches the buttons beside it.
The starter's skip link uses the site's font on every page.

Migration: None. A theme with a fixed brand palette can lock `color.primary`,
which leaves the slider out.
