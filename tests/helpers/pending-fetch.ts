import { stringify } from 'devalue';
import { flushSync } from 'svelte';
import { vi } from 'vitest';

export type PendingRequest = {
  readonly url: URL;
  readonly method: string;
  readonly form: FormData | undefined;
  readonly json: Record<string, unknown> | undefined;
  /** Answers the request, then lets the editor handle the answer. */
  respond(response: Response): Promise<void>;
  /** Rejects the request as a lost connection would. */
  fail(): Promise<void>;
};

/** Runs queued promise callbacks, then pending Svelte updates. */
async function settle(): Promise<void> {
  for (let index = 0; index < 25; index += 1) await Promise.resolve();
  flushSync();
}

/**
 * Replaces `fetch` with a stub whose requests wait until the test answers
 * them. Undo with `vi.unstubAllGlobals()`.
 */
export function pendingFetch(): PendingRequest[] {
  const requests: PendingRequest[] = [];
  const fetch = vi.fn(
    (input: RequestInfo | URL, init: RequestInit = {}) =>
      new Promise<Response>((resolve, reject) => {
        const body = init.body;
        requests.push({
          url: new URL(String(input), window.location.href),
          method: init.method ?? 'GET',
          form: body instanceof FormData ? body : undefined,
          json:
            typeof body === 'string'
              ? (JSON.parse(body) as Record<string, unknown>)
              : undefined,
          async respond(response) {
            resolve(response);
            await settle();
          },
          async fail() {
            reject(new TypeError('Failed to fetch'));
            await settle();
          }
        });
      })
  );
  vi.stubGlobal('fetch', fetch);
  return requests;
}

const reply = (status: number, text: string): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    redirected: false,
    url: '',
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => text,
    json: async () => JSON.parse(text) as unknown
  }) as Response;

/** A form action's answer to an enhanced submission, as SvelteKit sends it. */
export const actionReply = (status: number, data: Record<string, unknown>) =>
  reply(
    200,
    JSON.stringify({
      type: status < 300 ? 'success' : 'failure',
      status,
      data: stringify(data)
    })
  );

/** A JSON endpoint's answer. */
export const jsonReply = (status: number, body: Record<string, unknown>) =>
  reply(status, JSON.stringify(body));
