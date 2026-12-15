import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const OPENVERSE_API = 'https://api.openverse.org';
const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

export type OpenverseCredentials = {
  clientId?: string;
  clientSecret?: string;
};

export type OpenverseImage = {
  id: string;
  title: string;
  creator: string;
  creatorUrl: string | null;
  licence: string;
  licenceUrl: string | null;
  landingUrl: string;
  width: number | null;
  height: number | null;
  attribution: string;
  thumbnail: string;
  imageUrl: string;
};

type OpenverseApiImage = {
  id?: unknown;
  title?: unknown;
  creator?: unknown;
  creator_url?: unknown;
  license?: unknown;
  license_version?: unknown;
  license_url?: unknown;
  foreign_landing_url?: unknown;
  url?: unknown;
  width?: unknown;
  height?: unknown;
  attribution?: unknown;
};

type ResolvedCredentials = {
  clientId: string;
  clientSecret: string;
  source: 'provided' | 'server';
};

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export class OpenverseApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly allowsAnonymousBrowserFallback = false
  ) {
    super(message);
    this.name = 'OpenverseApiError';
  }
}

const cleanText = (value: unknown, maximum: number) =>
  String(value ?? '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- Intentional control-character normalization; preserve the original byte grammar.
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximum);
const safeHttpsUrl = (value: unknown) => {
  try {
    const url = new URL(String(value ?? ''));
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

export const isOpenverseId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );

export const formatOpenverseLicence = (code: unknown, version: unknown) => {
  const licence = cleanText(code, 32).toLowerCase();
  const suffix = cleanText(version, 12);
  if (licence === 'cc0') return `CC0${suffix ? ` ${suffix}` : ''}`;
  if (licence === 'pdm')
    return `Public Domain Mark${suffix ? ` ${suffix}` : ''}`;
  return `${licence ? `CC ${licence.toUpperCase().replaceAll('-', '–')}` : 'Open licence'}${suffix ? ` ${suffix}` : ''}`;
};

export const buildOpenverseCredit = (image: OpenverseApiImage) => {
  const supplied = cleanText(image.attribution, 500);
  if (supplied) return supplied;
  const title = cleanText(image.title, 180) || 'Untitled image';
  const creator = cleanText(image.creator, 160) || 'Unknown creator';
  return `“${title}” by ${creator} · ${formatOpenverseLicence(image.license, image.license_version)}`.slice(
    0,
    500
  );
};

export const normalizeOpenverseImage = (
  image: OpenverseApiImage
): OpenverseImage | null => {
  const id = cleanText(image.id, 36);
  const landingUrl = safeHttpsUrl(image.foreign_landing_url);
  const imageUrl = safeHttpsUrl(image.url);
  if (!isOpenverseId(id) || !landingUrl || !imageUrl) return null;
  const width = Number(image.width);
  const height = Number(image.height);
  return {
    id,
    title: cleanText(image.title, 180) || 'Untitled image',
    creator: cleanText(image.creator, 160) || 'Unknown creator',
    creatorUrl: safeHttpsUrl(image.creator_url),
    licence: formatOpenverseLicence(image.license, image.license_version),
    licenceUrl: safeHttpsUrl(image.license_url),
    landingUrl,
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : null,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
    attribution: buildOpenverseCredit(image),
    thumbnail: `/api/admin/media/openverse/preview/${id}`,
    imageUrl
  };
};

export const normalizeOpenverseImportCandidate = (
  candidate: Record<string, unknown>
) => {
  const id = cleanText(candidate.id, 36);
  const imageUrl = safeHttpsUrl(candidate.imageUrl);
  const landingUrl = safeHttpsUrl(candidate.landingUrl);
  if (!isOpenverseId(id) || !imageUrl || !landingUrl) return null;
  const title = cleanText(candidate.title, 180) || 'Untitled image';
  const creator = cleanText(candidate.creator, 160) || 'Unknown creator';
  const licence = cleanText(candidate.licence, 80) || 'Open licence';
  const width = Number(candidate.width);
  const height = Number(candidate.height);
  return {
    id,
    title,
    creator,
    creatorUrl: safeHttpsUrl(candidate.creatorUrl),
    licence,
    licenceUrl: safeHttpsUrl(candidate.licenceUrl),
    landingUrl,
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : null,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : null,
    attribution:
      cleanText(candidate.attribution, 500) ||
      `“${title}” by ${creator} · ${licence}`,
    thumbnail:
      safeHttpsUrl(candidate.thumbnail) ??
      `${OPENVERSE_API}/v1/images/${id}/thumb/`,
    imageUrl,
    credentialSource: 'anonymous' as const
  };
};

const resolveCredentials = (
  credentials: OpenverseCredentials = {}
): ResolvedCredentials | null => {
  const providedId = cleanText(credentials.clientId, 300);
  const providedSecret = cleanText(credentials.clientSecret, 500);
  if (providedId || providedSecret) {
    if (!providedId || !providedSecret)
      throw new Error('Enter both the Openverse client ID and client secret.');
    return {
      clientId: providedId,
      clientSecret: providedSecret,
      source: 'provided'
    };
  }
  const serverId = cleanText(process.env.OPENVERSE_CLIENT_ID, 300);
  const serverSecret = cleanText(process.env.OPENVERSE_CLIENT_SECRET, 500);
  if (serverId && serverSecret)
    return { clientId: serverId, clientSecret: serverSecret, source: 'server' };
  return null;
};

const parseApiError = async (response: Response, fallback: string) => {
  const body = (await response.json().catch(() => null)) as {
    detail?: unknown;
    message?: unknown;
    error_description?: unknown;
  } | null;
  return (
    cleanText(body?.detail ?? body?.message ?? body?.error_description, 300) ||
    fallback
  );
};

const getAccessToken = async (credentials: ResolvedCredentials) => {
  const key = `${credentials.clientId}:${createHash('sha256').update(credentials.clientSecret).digest('hex')}`;
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret
  });
  const response = await fetch(`${OPENVERSE_API}/v1/auth_tokens/token/`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded'
    },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    const challenge =
      response.status === 403 &&
      (response.headers.get('cf-mitigated') === 'challenge' ||
        response.headers.get('content-type')?.includes('text/html'));
    throw new OpenverseApiError(
      await parseApiError(
        response,
        'Openverse rejected those API credentials.'
      ),
      response.status,
      challenge
    );
  }
  const data = (await response.json()) as {
    access_token?: unknown;
    expires_in?: unknown;
  };
  const token = cleanText(data.access_token, 2000);
  const expiresIn = Math.max(60, Number(data.expires_in) || 3600);
  if (!token) throw new Error('Openverse did not return an access token.');
  tokenCache.set(key, { token, expiresAt: Date.now() + expiresIn * 1000 });
  return token;
};

const openverseJson = async <T>(
  path: string,
  suppliedCredentials: OpenverseCredentials = {}
) => {
  const credentials = resolveCredentials(suppliedCredentials);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (credentials)
    headers.authorization = `Bearer ${await getAccessToken(credentials)}`;
  const response = await fetch(`${OPENVERSE_API}${path}`, {
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    const fallback =
      response.status === 429
        ? 'Openverse’s request limit has been reached. Try again shortly or add API credentials.'
        : 'Openverse could not complete the request.';
    const challenge =
      response.status === 403 &&
      (response.headers.get('cf-mitigated') === 'challenge' ||
        response.headers.get('content-type')?.includes('text/html'));
    throw new OpenverseApiError(
      await parseApiError(response, fallback),
      response.status,
      challenge
    );
  }
  return {
    data: (await response.json()) as T,
    credentialSource: credentials?.source ?? ('anonymous' as const)
  };
};

export const searchOpenverseImages = async (
  query: string,
  page: number,
  credentials: OpenverseCredentials = {}
) => {
  const q = cleanText(query, 200);
  if (q.length < 2)
    throw new Error('Enter at least two characters to search Openverse.');
  const requestedPage = Math.max(1, Math.min(50, Math.round(page) || 1));
  const params = new URLSearchParams({
    q,
    page: String(requestedPage),
    page_size: '18',
    extension: 'jpg,png,webp',
    mature: 'false'
  });
  const result = await openverseJson<{
    result_count?: unknown;
    page_count?: unknown;
    page_size?: unknown;
    results?: OpenverseApiImage[];
  }>(`/v1/images/?${params}`, credentials);
  const pageCount = Math.max(
    1,
    Math.min(50, Number(result.data.page_count) || 1)
  );
  return {
    results: (result.data.results ?? [])
      .map(normalizeOpenverseImage)
      .filter((item): item is OpenverseImage => Boolean(item)),
    page: requestedPage,
    pageCount,
    resultCount: Math.max(0, Number(result.data.result_count) || 0),
    credentialSource: result.credentialSource
  };
};

export const getOpenverseImage = async (
  id: string,
  credentials: OpenverseCredentials = {}
) => {
  if (!isOpenverseId(id))
    throw new Error('Invalid Openverse image identifier.');
  const result = await openverseJson<OpenverseApiImage>(
    `/v1/images/${id}/`,
    credentials
  );
  const normalized = normalizeOpenverseImage(result.data);
  if (!normalized)
    throw new Error(
      'This Openverse result does not provide a usable secure image URL.'
    );
  return { ...normalized, credentialSource: result.credentialSource };
};

const isBlockedIpv4 = (address: string) => {
  const parts = address.split('.').map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
};

export const isBlockedNetworkAddress = (address: string) => {
  if (isIP(address) === 4) return isBlockedIpv4(address);
  if (isIP(address) !== 6) return true;
  const normalized = address.toLowerCase();
  if (normalized.startsWith('::ffff:'))
    return isBlockedIpv4(normalized.slice(7));
  return (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    /^fe[89ab]/.test(normalized)
  );
};

const assertPublicHttpsUrl = async (value: string) => {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443')
  )
    throw new Error('The remote image URL is not permitted.');
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) => isBlockedNetworkAddress(address))
  )
    throw new Error('The remote image host is not publicly reachable.');
  return url;
};

const readLimitedBody = async (response: Response, maximum: number) => {
  if (!response.body)
    throw new Error('The remote image returned no file data.');
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maximum)
    throw new Error('The remote image is larger than the 25 MB media limit.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) {
      await reader.cancel();
      throw new Error('The remote image is larger than the 25 MB media limit.');
    }
    chunks.push(value);
  }
  return Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
    size
  );
};

const fetchPublicImage = async (initialUrl: string, maximum: number) => {
  let url = initialUrl;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    await assertPublicHttpsUrl(url);
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { accept: '*/*' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location)
        throw new Error('The remote image redirect is incomplete.');
      url = new URL(location, url).toString();
      continue;
    }
    if (!response.ok)
      throw new Error(
        `The remote image could not be downloaded (${response.status}).`
      );
    const mimeType =
      response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase() ?? '';
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(
        mimeType
      )
    )
      throw new Error(
        'This Openverse file is not a supported JPEG, PNG, WebP or AVIF image.'
      );
    return { buffer: await readLimitedBody(response, maximum), mimeType };
  }
  throw new Error('The remote image redirected too many times.');
};

const filenameFor = (title: string, mimeType: string) => {
  const extension =
    new Map([
      ['image/jpeg', '.jpg'],
      ['image/png', '.png'],
      ['image/webp', '.webp'],
      ['image/avif', '.avif']
    ]).get(mimeType) ?? '.jpg';
  const basename =
    title
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex -- Intentional control-character normalization; preserve the original byte grammar.
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '')
      .slice(0, 180) || 'openverse-image';
  return `${basename}${extension}`;
};

export const downloadOpenverseImage = async (
  image: Awaited<ReturnType<typeof getOpenverseImage>>
) => {
  const downloaded = await fetchPublicImage(image.imageUrl, MAX_IMPORT_BYTES);
  return new File(
    [downloaded.buffer],
    filenameFor(image.title, downloaded.mimeType),
    { type: downloaded.mimeType }
  );
};

export const downloadOpenversePreview = async (id: string) => {
  if (!isOpenverseId(id))
    throw new Error('Invalid Openverse image identifier.');
  return fetchPublicImage(
    `${OPENVERSE_API}/v1/images/${id}/thumb/`,
    MAX_PREVIEW_BYTES
  );
};
