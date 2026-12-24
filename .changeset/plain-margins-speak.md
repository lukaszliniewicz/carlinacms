---
'@carlinacms/core': minor
'@carlinacms/cli': minor
---

New sites start from a lighter default design: a white page, headings in the
margin beside their text, one colour for links and square corners, set in Source
Sans 3. A page with a picture has its heading on it. The page keeps this layout
while it is edited. The starter offers only
theme settings its styles use, now including text size, line height, heading
weight, type scale and border width. Its error page is styled, its footer shows
the footer menu, and its header links to every active language by name.

`createHuePalette` from `@carlinacms/core/theme-palette` makes a light and dark
palette from one hue, with text that stays readable at every hue.
`createBaseThemeDefinition` uses it, with blue, for colours a site does not set,
and its default corners are smaller and headings lighter.

Migration: None. A site that sets its own `defaults` keeps its look. One that
relied on the old default colours, corner radii, heading weight or line height
can write those values into its theme definition.
