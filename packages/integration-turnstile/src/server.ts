import type {
  PublicProtocolAbuseProofResult,
  PublicProtocolGuardPorts
} from '@carlinacms/sveltekit/server/operations/public-protocol';

export const TURNSTILE_SITEVERIFY_ENDPOINT =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_DEFAULT_RESPONSE_FIELD = 'cf-turnstile-response';

const TOKEN_MAX_LENGTH = 2_048;
const SECRET_MAX_LENGTH = 512;
const SITE_KEY_MAX_LENGTH = 128;
const ACTION_MAX_LENGTH = 32;
const HOSTNAME_MAX_LENGTH = 253;
const DEFAULT_TIMEOUT_MS = 4_000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 16 * 1024;
const ACTION_PATTERN = /^[A-Za-z0-9_-]+$/u;
const FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/u;
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export type TurnstileWidgetTheme = 'auto' | 'light' | 'dark';

export interface TurnstileWidgetConfiguration {
  readonly siteKey: string;
  readonly responseField: string;
  readonly action: string;
  readonly theme?: TurnstileWidgetTheme;
}

export interface TurnstileAbuseProofVerifierOptions {
  readonly secretKey: string;
  /** Exact provider-returned hostnames, without a scheme, port, path, or wildcard. */
  readonly allowedHostnames: readonly string[];
  /** Every mounted public protocol must have one installation-owned Turnstile action. */
  readonly actions: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly fetch?: TurnstileFetch;
}

export type TurnstileFetch = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type TurnstileAbuseProofVerifier = NonNullable<
  PublicProtocolGuardPorts['abuseProof']
>;

interface NormalizedVerifierOptions {
  readonly secretKey: string;
  readonly allowedHostnames: ReadonlySet<string>;
  readonly actions: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly fetch: TurnstileFetch;
}

interface TurnstileSiteverifyResponse {
  readonly success: boolean;
  readonly hostname?: string;
  readonly action?: string;
  readonly errorCodes: readonly string[];
}

function boundedText(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function canonicalHostname(value: unknown): string {
  if (!boundedText(value, HOSTNAME_MAX_LENGTH) || value.includes('*')) {
    throw new TypeError(
      'allowedHostnames must contain exact bounded hostnames.'
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(`https://${value}`);
  } catch {
    throw new TypeError('allowedHostnames must contain valid hostnames.');
  }
  if (
    parsed.hostname !== value.toLowerCase() ||
    parsed.port ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new TypeError(
      'allowedHostnames must not contain schemes, ports, paths, credentials, or wildcards.'
    );
  }
  return parsed.hostname;
}

function canonicalAction(value: unknown, field: string): string {
  if (!boundedText(value, ACTION_MAX_LENGTH) || !ACTION_PATTERN.test(value)) {
    throw new TypeError(
      `${field} must contain only letters, numbers, underscores, or hyphens.`
    );
  }
  return value;
}

function normalizeActions(value: unknown): Readonly<Record<string, string>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('actions must be a protocol-to-action record.');
  }
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const [protocolId, action] of Object.entries(value)) {
    if (!FIELD_PATTERN.test(protocolId)) {
      throw new TypeError('actions contains an invalid protocol ID.');
    }
    result[protocolId] = canonicalAction(action, `actions.${protocolId}`);
  }
  if (Object.keys(result).length === 0)
    throw new TypeError('actions must not be empty.');
  return Object.freeze(result);
}

function normalizeOptions(
  options: TurnstileAbuseProofVerifierOptions
): NormalizedVerifierOptions {
  if (!options || typeof options !== 'object') {
    throw new TypeError('Turnstile verifier options are required.');
  }
  if (!boundedText(options.secretKey, SECRET_MAX_LENGTH)) {
    throw new TypeError('secretKey must be a bounded nonblank secret.');
  }
  if (
    !Array.isArray(options.allowedHostnames) ||
    options.allowedHostnames.length === 0
  ) {
    throw new TypeError('allowedHostnames must not be empty.');
  }
  const hostnames = new Set(options.allowedHostnames.map(canonicalHostname));
  if (hostnames.size !== options.allowedHostnames.length) {
    throw new TypeError('allowedHostnames must not contain duplicates.');
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < MIN_TIMEOUT_MS ||
    timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new TypeError(
      `timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`
    );
  }
  const fetchImplementation = options.fetch ?? globalThis.fetch;
  if (typeof fetchImplementation !== 'function')
    throw new TypeError('fetch must be a function.');
  return Object.freeze({
    secretKey: options.secretKey,
    allowedHostnames: hostnames,
    actions: normalizeActions(options.actions),
    timeoutMs,
    fetch: fetchImplementation
  });
}

function normalizeSiteverifyResponse(
  value: unknown
): TurnstileSiteverifyResponse | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const response = value as Record<string, unknown>;
  if (typeof response.success !== 'boolean') return null;
  const rawCodes = response['error-codes'];
  if (
    rawCodes !== undefined &&
    (!Array.isArray(rawCodes) ||
      rawCodes.length > 16 ||
      rawCodes.some((code) => !boundedText(code, 80)))
  )
    return null;
  if (
    response.hostname !== undefined &&
    !boundedText(response.hostname, HOSTNAME_MAX_LENGTH)
  )
    return null;
  if (
    response.action !== undefined &&
    !boundedText(response.action, ACTION_MAX_LENGTH)
  )
    return null;
  return Object.freeze({
    success: response.success,
    ...(response.hostname !== undefined ? { hostname: response.hostname } : {}),
    ...(response.action !== undefined ? { action: response.action } : {}),
    errorCodes: Object.freeze([...((rawCodes as string[] | undefined) ?? [])])
  });
}

async function boundedJson(response: Response): Promise<unknown> {
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null) {
    const length = Number(declaredLength);
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > MAX_RESPONSE_BYTES
    ) {
      throw new Error('Turnstile response exceeds its bound.');
    }
  }
  const body = await response.text();
  if (new TextEncoder().encode(body).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error('Turnstile response exceeds its bound.');
  }
  return JSON.parse(body) as unknown;
}

function rejectedOrUnavailable(
  response: TurnstileSiteverifyResponse
): PublicProtocolAbuseProofResult {
  return response.errorCodes.includes('internal-error')
    ? { outcome: 'unavailable' }
    : { outcome: 'rejected' };
}

export function createTurnstileAbuseProofVerifier(
  options: TurnstileAbuseProofVerifierOptions
): TurnstileAbuseProofVerifier {
  const normalized = normalizeOptions(options);
  return Object.freeze({
    async verify(input): Promise<PublicProtocolAbuseProofResult> {
      const expectedAction = normalized.actions[input.protocolId];
      if (!expectedAction)
        throw new Error(
          'No Turnstile action is configured for this public protocol.'
        );
      if (!boundedText(input.token, TOKEN_MAX_LENGTH))
        return { outcome: 'rejected' };

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        normalized.timeoutMs
      );
      try {
        const form = new URLSearchParams({
          secret: normalized.secretKey,
          response: input.token,
          ...(UUID_V4_PATTERN.test(input.correlationId)
            ? { idempotency_key: input.correlationId }
            : {})
        });
        const response = await normalized.fetch(TURNSTILE_SITEVERIFY_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: form,
          signal: controller.signal,
          redirect: 'error'
        });
        if (!response.ok) return { outcome: 'unavailable' };
        const result = normalizeSiteverifyResponse(await boundedJson(response));
        if (!result) return { outcome: 'unavailable' };
        if (!result.success) return rejectedOrUnavailable(result);
        if (
          !result.hostname ||
          !normalized.allowedHostnames.has(result.hostname.toLowerCase()) ||
          result.action !== expectedAction
        )
          return { outcome: 'rejected' };
        return { outcome: 'accepted' };
      } catch {
        return { outcome: 'unavailable' };
      } finally {
        clearTimeout(timeout);
      }
    }
  });
}

export function normalizeTurnstileWidgetConfiguration(
  input: TurnstileWidgetConfiguration
): Readonly<Required<TurnstileWidgetConfiguration>> {
  if (!input || typeof input !== 'object')
    throw new TypeError('Turnstile widget configuration is required.');
  if (!boundedText(input.siteKey, SITE_KEY_MAX_LENGTH))
    throw new TypeError('siteKey must be a bounded nonblank value.');
  if (!FIELD_PATTERN.test(input.responseField))
    throw new TypeError('responseField must be a valid public-protocol field.');
  const theme = input.theme ?? 'auto';
  if (!['auto', 'light', 'dark'].includes(theme))
    throw new TypeError('theme must be auto, light, or dark.');
  return Object.freeze({
    siteKey: input.siteKey,
    responseField: input.responseField,
    action: canonicalAction(input.action, 'action'),
    theme
  });
}
