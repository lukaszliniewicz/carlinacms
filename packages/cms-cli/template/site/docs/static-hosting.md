# The static tier

A site created with `carlinacms create --tier static` has
`"carlinacms": { "tier": "static" }` in `package.json`. `pnpm build` then
writes plain files to `build/`: every published page in every active
language, the sitemap, `robots.txt`, the images and their derivatives, and
the `_headers` and `_redirects` files the hosts read. Nothing runs on a
server and there is no database.

Content lives in `content/` (`docs/content.md`). A change is a commit, a
build and a deploy:

```sh
pnpm content:verify
pnpm build
pnpm test:public   # serves build/ as the hosts do and checks it
```

## What the tier leaves out

Core pages only: no `/admin`, sign-in, in-place editing, REST API, MCP,
OAuth, `/healthz`, uploads, workers, scheduled publication, forms or
optional modules. The routes for them stay in the repository, so the move to
the full tier needs no new files, but the build does not include them.

## The build

`pnpm build` runs `scripts/build.mjs`, which on this tier:

1. runs `pnpm media:derive`: the images in `content/media.json`, in the
   widths and formats the media recipes plan, plus a 1200 px `social.jpg`,
   under `static/media/<key>/`. An unchanged image is skipped. The folder is
   generated and git-ignored;
2. prerenders the site with no database. The authentication secret the
   server code requires is random and exists only for this build;
3. runs `scripts/static-output.ts`, which writes `build/_headers` and
   `build/_redirects` and fails the build if a published page is missing, a
   page is built that is not published, the sitemap lists a page that was not
   built, server code or a server route is present, or a file contains the
   build's secret.

`PUBLIC_SITE_URL` sets the public address used in canonical URLs, `hreflang`
and the sitemap; without it the build uses the address in
`scripts/build.mjs`. Set `STAGING_NOINDEX=true` for a preview deployment:
every response then carries `X-Robots-Tag: noindex, nofollow` and
`robots.txt` disallows crawling.

## Hosts

Cloudflare Pages and Netlify are supported. Both read the same `_headers`
and `_redirects` files, serve `/en` from `en.html`, and answer unknown paths
with `404.html` and a 404 status. The build writes `404.html` from
`src/routes/not-found`: it offers the home page of each language.

| Setting | Value |
| --- | --- |
| Build command | `pnpm install --frozen-lockfile && pnpm build` |
| Output directory | `build` |
| Node.js | 22 or 24 |
| Environment | `PUBLIC_SITE_URL=https://www.example.com`; `STAGING_NOINDEX=true` on previews |

`_headers` sends on every path the same security headers the full tier's
server sends: the Content-Security-Policy, `X-Content-Type-Options`,
`Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`.
SvelteKit's hashed files under `/_app/immutable/` are cached for a year.
HTTPS and `Strict-Transport-Security` are the host's settings, as they are the
reverse proxy's on the full tier. After the first deployment, check one page
and one file under `/_app/immutable/` with `curl -I`.

`_redirects` holds `content/redirects.json`, one `from to status` line each.
Both hosts accept 301 and 302; write the status, because their defaults
differ.

Links and canonical URLs have no trailing slash (`/en/about`), which is the
form both hosts serve without a redirect. Leave Netlify's legacy "Pretty URLs"
asset optimisation off: it would add the slash. Pages load their scripts and
styles from absolute addresses, so a page reached at another form of its
address still works.

Cloudflare Pages adds `Access-Control-Allow-Origin: *` to every response. The
site holds only public pages, so this exposes nothing, but the full tier does
not send it.

A link in a page to an address `redirects.json` redirects is fine. Any other
link to an address the build cannot render, such as a module's page that a
static site does not have, stops `pnpm build` with the address and the page
that links to it.

### GitHub Pages is not supported

GitHub Pages cannot send response headers, so the site would go out without
its Content-Security-Policy, `nosniff`, referrer and permissions policies or
`X-Robots-Tag`. A `<meta>` policy is not a substitute: browsers ignore
`frame-ancestors` in it.

### nginx

nginx is not a supported host, but this server block serves the build the
same way. Keep the headers in step with `build/_headers`, and repeat them in
every `location` that adds a header of its own, because nginx then stops
inheriting the server's.

```nginx
server {
    listen 443 ssl;
    server_name www.example.com;
    root /srv/example/build;

    error_page 404 /404.html;

    add_header Content-Security-Policy "<the value from build/_headers>" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header Cross-Origin-Opener-Policy "same-origin" always;

    location = /_headers { return 404; }
    location = /_redirects { return 404; }

    location ^~ /_app/immutable/ {
        add_header Content-Security-Policy "<the value from build/_headers>" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # One address per page, as the supported hosts keep it.
    rewrite ^/(.+)/$ /$1 permanent;
    rewrite ^/(.+)\.html$ /$1 permanent;

    location = / {
        try_files /index.html =404;
    }

    location / {
        try_files $uri $uri.html =404;
    }
}
```

Redirects from `content/redirects.json` become `location = /old { return
301 /new; }` blocks.

## The language at `/`

`/` lists the site's languages. A small script (`static/choose-language.js`)
sends the visitor on at once: to the language chosen before with the
language switcher (a cookie), else to the first of the browser's languages
the site has, else to the default. Without scripts, a refresh goes to the
default language.

## Moving to the full tier

1. Remove `"tier": "static"` from `carlinacms` in `package.json`.
2. Run `pnpm run setup --email you@example.com`. It starts a local database,
   generates and applies the migrations, seeds the pages, navigation,
   settings and redirects from `content/`, creates the administrator, imports
   the images and links them to their pages.
3. Deploy as a Node service (`.env.production.example`).

From then the database is the source of truth and editors work in `/admin`.
`content/` remains the seed and the development fallback; the seed never
overwrites a record edited since it was seeded, and admin edits do not flow
back to the files. There is no way back to the static tier that keeps those
edits.
