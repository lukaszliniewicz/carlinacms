# Content files

`content/` holds this site's pages, navigation, settings, redirects and
images as JSON. Every part of the site reads the same files:

- the full tier's seed (`pnpm db:seed`, also run by `pnpm run setup`) writes
  them to the database once, records a first revision for each page it
  publishes, and from then the database is the source of truth that editors
  change in `/admin`;
- development without a database, and the static tier's build, serve them
  directly;
- `pnpm content:verify` checks them in a second, without a build or a
  database. Run it after every edit. An invalid file also fails `pnpm build`.

Changes made in `/admin` are not written back to these files.

| File              | Holds                                                    |
| ----------------- | -------------------------------------------------------- |
| `pages.json`      | Pages, each with its translations                        |
| `navigation.json` | Navigation areas; items point at page keys               |
| `settings.json`   | Site settings per locale                                 |
| `redirects.json`  | Old addresses and where they now lead                    |
| `media.json`      | The images in `content/media/`, with alt text per locale |

Each file except `media.json` names its JSON Schema in `$schema`, so an
editor that understands JSON Schema completes and checks fields as you type.

## Pages

```json
{
  "key": "about",
  "hero": { "media": "harbour", "focalX": 50, "focalY": 40 },
  "translations": {
    "en": {
      "slug": "about",
      "updatedAt": "2026-07-25",
      "title": "About us",
      "introduction": "One or two sentences under the title.",
      "body": "<p>The page body, as the editor's rich-text HTML.</p>",
      "heroAlt": "The harbour at dawn",
      "seo": {
        "description": "Shown in search results.",
        "socialImage": "harbour"
      }
    },
    "pl": { "slug": "o-nas", "…": "…" }
  }
}
```

- `key` is the page's permanent identity: lower-case letters, digits and
  hyphens. Never change it once the site is live; the database rows and
  navigation hang on it. The key `home` is the home page, whose slug is `""`.
- `slug` is the address: `/en/about`. Change it freely, and add a redirect
  from the old address.
- Every locale the site defines needs a translation. A page that is
  deliberately missing in one language lists it: `"untranslated": ["pl"]`.
- The first translation in the primary locale is the source of the others;
  set `"sourceLocale"` to choose another.
- `"draft": true` on a translation keeps it out of the site and the seed's
  publications.
- Bump `updatedAt` when you change a translation: the sitemap's `lastmod`
  comes from it.
- `seo.title` defaults to `<title> | <site name>`, or to the title alone when
  that would pass 255 characters.
- `kind` defaults to `standard`; other kinds must be declared by the site.
- Every active language needs a published `home` translation: `/` and the
  language switcher send visitors to it. List a language in the home page's
  `untranslated` only while that language is a draft.

Ids, page groups, translation sources and navigation addresses are derived
from the keys; do not write them.

## Navigation

```json
{
  "areas": {
    "primary": [
      { "page": "home", "labels": { "en": "Home", "pl": "Start" } },
      {
        "key": "shop",
        "href": "https://shop.example",
        "labels": { "en": "Shop" }
      }
    ]
  }
}
```

An item that names a `page` links to that page's translation in each label's
locale, so it follows slug changes. Any other item has a `key` and an
`href`: an `https:` address of another site, or a path of this site that is
not a page in `pages.json`, such as a module's listing (`/en/news`). One page
may appear in several areas. Order is the order in the file.

## Settings

`{ "locales": { "en": { "siteName": "…", "footerText": "…" } } }`: a free
record per locale that the layout reads.

## Redirects

`{ "redirects": [ { "from": "/en/old-about", "to": "/en/about", "status": 301 } ] }`.
`status` is 301 (permanent, the default) or 302. A redirect may not start at a
live page's address, and redirects may not lead in a circle. Paths are compared
without regard to case, as the site matches them.

## Images

Put the file in `content/media/` and describe it in `media.json`:

```json
{
  "schemaVersion": 1,
  "assets": [
    {
      "key": "harbour",
      "file": "harbour.jpg",
      "sha256": "<sha256sum of the file>",
      "mimeType": "image/jpeg",
      "alt": { "en": "The harbour at dawn", "pl": "Port o świcie" }
    }
  ]
}
```

Pages refer to an image by its `key`: letters, digits, hyphens, underscores
and single dots. Each file is listed once, under one key. `pnpm
content:verify` also checks the file against the rules of the full tier's
media import (accepted types, usages). Heroes and social images are raster
(JPEG, PNG, WebP or AVIF). A hero that is not `"decorative": true` needs alt
text, from the translation's `heroAlt` or from `media.json`.

On the full tier `pnpm run setup` imports these files into the media library
and seeds again, which links them to the pages. To do it by hand:

```sh
pnpm media:manifest --manifest content/media.json --root content/media --apply --actor-id <administrator id>
pnpm db:seed
```

The second seed links media only to pages nobody has edited since the seed,
and changes nothing else about them: a page someone unpublished stays
unpublished.
