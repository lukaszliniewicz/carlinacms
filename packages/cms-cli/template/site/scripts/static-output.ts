// The static tier's last build step: writes `_headers` and `_redirects`,
// which Cloudflare Pages and Netlify both read, and checks that `build/`
// holds exactly the public site: every published page, no server code, no
// administration or API route, and not the build's authentication secret.
import { existsSync } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  staticHostHeaders,
  staticHostRedirects
} from '@carlinacms/sveltekit/server/security-headers';
import { sitePagePath } from '@carlinacms/sveltekit/server/content/site-content';
import { siteContent } from '../src/lib/site/content';
import { siteDefinition } from '../src/lib/site/definition';
import { staticPageEntries } from '../src/lib/site/server/static-entries';

const root = path.resolve('build');

async function files(directory: string, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...(await files(path.join(directory, entry.name), relative)));
    } else {
      found.push(relative);
    }
  }
  return found;
}

const problems: string[] = [];
const emitted = await files(root);

// No server: the Node adapter's entry and handler are absent.
for (const serverFile of ['index.js', 'handler.js', 'server/index.js']) {
  if (emitted.includes(serverFile)) {
    problems.push(`build/${serverFile} is server code.`);
  }
}
// Routes that only a server can answer were not prerendered.
for (const file of emitted) {
  if (/^(?:admin|api|healthz|\.well-known)(?:[/.]|$)/u.test(file)) {
    problems.push(`build/${file} belongs to a server route.`);
  }
}

// The not-found route becomes the host's 404 page.
const notFoundPage = 'not-found.html';

// Every published page is a file, and every page file is a published page.
const expected = new Set([
  '/',
  ...staticPageEntries().map((entry) => sitePagePath(entry))
]);
const pageFiles = emitted.filter(
  (file) => file.endsWith('.html') && file !== notFoundPage
);
const pagePaths = new Set(
  pageFiles.map((file) =>
    file === 'index.html' ? '/' : `/${file.slice(0, -'.html'.length)}`
  )
);
for (const pagePath of expected) {
  if (!pagePaths.has(pagePath)) problems.push(`${pagePath} was not built.`);
}
for (const pagePath of pagePaths) {
  if (!expected.has(pagePath)) {
    problems.push(`${pagePath} was built but is not a published page.`);
  }
}
if (!emitted.includes(notFoundPage)) {
  problems.push(`build/${notFoundPage} (the 404 page) is missing.`);
}

// The sitemap lists only built pages.
const sitemap = existsSync(path.join(root, 'sitemap.xml'))
  ? await readFile(path.join(root, 'sitemap.xml'), 'utf8')
  : '';
if (!sitemap) problems.push('build/sitemap.xml is missing.');
for (const [, location] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/gu)) {
  const pagePath = new URL(location).pathname;
  if (!pagePaths.has(pagePath)) {
    problems.push(`The sitemap lists ${pagePath}, which was not built.`);
  }
}

// A static host answers only built pages and redirects, so navigation and
// redirects must lead to one of them.
const redirectSources = new Set(
  siteContent.redirects.map((redirect) => redirect.from.toLowerCase())
);
const reachable = (address: string) =>
  pagePaths.has(address) || redirectSources.has(address.toLowerCase());
// Navigation of a draft language is not built, so it is not checked.
const activeLocales = new Set(
  siteDefinition.localization.locales
    .filter((locale) => locale.status === 'active')
    .map((locale): string => locale.code)
);
for (const item of siteContent.navigation) {
  if (!activeLocales.has(item.locale)) continue;
  if (!item.external && !reachable(item.href)) {
    problems.push(
      `The "${item.label}" navigation link leads to ${item.href}, which was not built.`
    );
  }
}
for (const redirect of siteContent.redirects) {
  if (!reachable(redirect.to)) {
    problems.push(
      `The redirect from ${redirect.from} leads to ${redirect.to}, which was not built.`
    );
  }
}

// The build's one-off authentication secret appears in no file.
const secret = process.env.BETTER_AUTH_SECRET ?? '';
if (secret.length >= 32) {
  for (const file of emitted) {
    if ((await readFile(path.join(root, file))).includes(secret)) {
      problems.push(`build/${file} contains the build's secret.`);
    }
  }
}

if (problems.length) {
  console.error(
    `The static build has ${problems.length} problem${problems.length === 1 ? '' : 's'}:`
  );
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

await rename(path.join(root, notFoundPage), path.join(root, '404.html'));
await rm(path.join(root, 'not-found'), { recursive: true, force: true });
// The derivative manifest is for the page loader, not for visitors.
await rm(path.join(root, 'media', 'derived.json'), { force: true });
await writeFile(
  path.join(root, '_headers'),
  staticHostHeaders({ stagingNoindex: process.env.STAGING_NOINDEX === 'true' }),
  'utf8'
);
await writeFile(
  path.join(root, '_redirects'),
  staticHostRedirects(siteContent.redirects),
  'utf8'
);
console.log(
  `Static site: ${pagePaths.size} pages, ${siteContent.redirects.length} redirects, _headers and _redirects written to build/.`
);
