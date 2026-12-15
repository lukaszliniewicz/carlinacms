/** Read-only acceptance of a running production build. Budgets count decoded
 * bytes in SSR-declared, same-origin assets, not browser waterfall totals.
 * @param {any} configuration Installation-owned route/budget policy.
 * @param {{origin: string, fetch?: typeof globalThis.fetch}} options
 */
export async function verifyPublicSite(
  configuration,
  { origin, fetch: request = fetch }
) {
  const base = new URL(origin);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password
  ) {
    throw new Error('A credential-free HTTP origin is required.');
  }
  if (
    configuration.schemaVersion !== 1 ||
    !Array.isArray(configuration.routes) ||
    configuration.routes.length < 1 ||
    configuration.routes.length > 100
  ) {
    throw new Error('Invalid public acceptance configuration.');
  }
  const receipts = [];
  const titles = new Set();
  const descriptions = new Set();
  const cache = new Map();
  async function read(path) {
    const url = new URL(path, base);
    if (url.origin !== base.origin)
      throw new Error('Acceptance cannot fetch another origin.');
    if (!cache.has(url.href)) {
      cache.set(
        url.href,
        (async () => {
          const response = await request(url, {
            signal: AbortSignal.timeout(15_000),
            redirect: 'error'
          });
          if (!response.ok)
            throw new Error(`${url.pathname}: HTTP ${response.status}`);
          const buffer = await response.arrayBuffer();
          if (buffer.byteLength > 8 * 1024 * 1024)
            throw new Error(`${url.pathname}: response exceeds 8 MiB`);
          return {
            text: new TextDecoder().decode(buffer),
            bytes: buffer.byteLength,
            headers: response.headers
          };
        })()
      );
    }
    return cache.get(url.href);
  }
  for (const route of configuration.routes) {
    if (
      typeof route.path !== 'string' ||
      !route.path.startsWith('/') ||
      route.path.startsWith('//') ||
      /[?#\\]/.test(route.path) ||
      typeof route.lang !== 'string'
    )
      throw new Error('Invalid acceptance route.');
    for (const key of ['maxDataBytes', 'maxScriptBytes', 'maxStyleBytes']) {
      if (!Number.isSafeInteger(route[key]) || route[key] <= 0)
        throw new Error(`Invalid ${key} budget.`);
    }
    const { text: html, headers } = await read(route.path);
    if (!headers.get('content-type')?.includes('text/html'))
      throw new Error(`${route.path}: expected HTML`);
    if (
      !new RegExp(`<html\\b[^>]*\\blang=["']${route.lang}["']`, 'i').test(html)
    )
      throw new Error(`${route.path}: wrong document language`);
    if ((html.match(/<h1\b/gi) ?? []).length !== 1)
      throw new Error(`${route.path}: expected one server-rendered h1`);
    const title = html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
    const tags = [...html.matchAll(/<(?:meta|link)\b[^>]*>/gi)].map(([tag]) =>
      attributes(tag)
    );
    const description = tags
      .find((tag) => tag.name === 'description')
      ?.content?.trim();
    if (!title || titles.has(title))
      throw new Error(`${route.path}: missing or duplicate title`);
    if (!description || descriptions.has(description))
      throw new Error(`${route.path}: missing or duplicate description`);
    titles.add(title);
    descriptions.add(description);
    const canonical = tags.find((tag) => tag.rel === 'canonical')?.href;
    if (!canonical || new URL(canonical, base).pathname !== route.path)
      throw new Error(`${route.path}: wrong canonical path`);
    if (
      configuration.indexable !== false &&
      (tags.some(
        (tag) => tag.name === 'robots' && /noindex/i.test(tag.content ?? '')
      ) ||
        /noindex/i.test(headers.get('x-robots-tag') ?? ''))
    )
      throw new Error(`${route.path}: unexpectedly noindex`);
    for (const locale of configuration.locales ?? []) {
      if (
        !tags.some(
          (tag) =>
            tag.rel === 'alternate' && tag.hreflang === locale && tag.href
        )
      )
        throw new Error(`${route.path}: missing ${locale} alternate`);
    }
    for (const marker of configuration.forbiddenHtml ?? []) {
      if (html.includes(marker))
        throw new Error(`${route.path}: edit-only HTML marker ${marker}`);
    }
    const scriptElements = [
      ...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)
    ];
    const scripts = new Set(
      scriptElements.map(([, tag]) => attributes(tag).src).filter(Boolean)
    );
    const styles = new Set(
      tags
        .filter((tag) => tag.rel === 'stylesheet')
        .map((tag) => tag.href)
        .filter(Boolean)
    );
    for (const tag of tags)
      if (tag.rel === 'modulepreload' && tag.href) scripts.add(tag.href);
    // SvelteKit's SSR bootstrap declares entry modules using literal imports,
    // rather than script src/modulepreload tags. Count those declared assets too.
    for (const [, tag, body] of scriptElements) {
      const type = attributes(tag).type;
      if (
        type &&
        !['module', 'text/javascript', 'application/javascript'].includes(type)
      )
        continue;
      for (const [, , path] of body.matchAll(
        /\bimport\s*\(\s*(["'])([^"']+)\1\s*\)/g
      )) {
        if (/^(?:\.{1,2}\/|\/|https?:\/\/)/.test(path)) scripts.add(path);
      }
    }
    let scriptBytes = 0;
    let styleBytes = 0;
    for (const [files, kind] of [
      [scripts, 'script'],
      [styles, 'style']
    ]) {
      const urls = new Set(
        [...files].map((file) => new URL(file, new URL(route.path, base)).href)
      );
      for (const file of urls) {
        const asset = await read(file);
        for (const marker of configuration.forbiddenAssetText ?? []) {
          if (asset.text.includes(marker))
            throw new Error(`${route.path}: edit-only asset marker ${marker}`);
        }
        if (kind === 'script') scriptBytes += asset.bytes;
        else styleBytes += asset.bytes;
      }
    }
    const dataPath = `${route.path.replace(/\/$/, '')}/__data.json`;
    const data = await read(dataPath);
    JSON.parse(data.text);
    for (const key of configuration.privateKeys ?? []) {
      if (
        data.text.includes(JSON.stringify(key) + ':') ||
        data.text.includes(JSON.stringify(key) + ',')
      )
        throw new Error(`${dataPath}: private field ${key}`);
    }
    if (
      data.bytes > route.maxDataBytes ||
      scriptBytes > route.maxScriptBytes ||
      styleBytes > route.maxStyleBytes
    )
      throw new Error(
        `${route.path}: exceeded a decoded-byte budget (data ${data.bytes}, script ${scriptBytes}, style ${styleBytes})`
      );
    receipts.push({
      path: route.path,
      dataBytes: data.bytes,
      scriptBytes,
      styleBytes
    });
  }
  return receipts;
}

function attributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
      ([, key, double, single]) => [
        key.toLowerCase(),
        (double ?? single).replaceAll('&amp;', '&')
      ]
    )
  );
}
