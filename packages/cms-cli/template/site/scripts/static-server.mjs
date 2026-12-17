// Serves a static build the way Cloudflare Pages and Netlify do: `/en`
// from en.html (with `/en/` and `/en.html` sent on to `/en`), the `_headers`
// and `_redirects` files, and 404.html with a 404 status. For local checks and `pnpm test:public` only, never for
// production. Usage: node scripts/static-server.mjs [port]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('build');
const port = Number(process.argv[2] ?? process.env.PORT ?? 4180);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2'
};

async function readOptional(file) {
  return readFile(path.join(root, file), 'utf8').catch(() => '');
}

/** `_headers`: a path pattern line, then indented `Name: value` lines. */
const headerRules = [];
for (const line of (await readOptional('_headers')).split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  if (!/^\s/u.test(line)) {
    headerRules.push({ pattern: line.trim(), headers: [] });
    continue;
  }
  const separator = line.indexOf(':');
  headerRules
    .at(-1)
    ?.headers.push([
      line.slice(0, separator).trim(),
      line.slice(separator + 1).trim()
    ]);
}
const redirects = new Map(
  (await readOptional('_redirects'))
    .split('\n')
    .map((line) => line.trim().split(/\s+/u))
    .filter((parts) => parts.length >= 2 && !parts[0].startsWith('#'))
    .map(([from, to, status]) => [from, { to, status: Number(status ?? 301) }])
);

const matches = (pattern, pathname) =>
  pattern.endsWith('*')
    ? pathname.startsWith(pattern.slice(0, -1))
    : pattern === pathname;

async function isFile(file) {
  return stat(file).then(
    (entry) => entry.isFile(),
    () => false
  );
}

async function resolveFile(pathname) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/u, '');
  const base = path.resolve(root, relative);
  if (base !== root && !base.startsWith(root + path.sep)) return undefined;
  for (const candidate of [
    base,
    `${base}.html`,
    path.join(base, 'index.html')
  ]) {
    if (await isFile(candidate)) return candidate;
  }
  return undefined;
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const redirect = redirects.get(url.pathname);
  for (const rule of headerRules) {
    if (!matches(rule.pattern, url.pathname)) continue;
    for (const [name, value] of rule.headers) response.setHeader(name, value);
  }
  if (redirect) {
    response.writeHead(redirect.status, { location: redirect.to }).end();
    return;
  }
  // One address per page: the hosts send the slashed and .html forms on.
  const canonical =
    url.pathname.length > 1 && url.pathname.endsWith('/')
      ? url.pathname.replace(/\/+$/u, '')
      : url.pathname.endsWith('.html') && url.pathname !== '/404.html'
        ? url.pathname.slice(0, -'.html'.length).replace(/\/index$/u, '') || '/'
        : undefined;
  if (canonical !== undefined && canonical !== url.pathname) {
    response
      .writeHead(308, { location: `${canonical || '/'}${url.search}` })
      .end();
    return;
  }
  const hidden = /^\/_(?:headers|redirects)$/u.test(url.pathname);
  const file = hidden ? undefined : await resolveFile(url.pathname);
  const target = file ?? path.join(root, '404.html');
  const body = await readFile(target).catch(() => Buffer.from('Not found'));
  response.writeHead(file ? 200 : 404, {
    'content-type': types[path.extname(target)] ?? 'application/octet-stream'
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving build/ on http://127.0.0.1:${port}`);
});
