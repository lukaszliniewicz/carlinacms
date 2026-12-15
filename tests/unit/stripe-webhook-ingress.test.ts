import { describe, expect, it } from 'vitest';

import {
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  readStripeWebhookRawBody
} from '../../packages/integration-stripe-checkout/src/index';

function streamingRequest(
  chunks: readonly Uint8Array[],
  headers: HeadersInit = {}
): Request {
  let index = 0;
  return new Request('https://example.test/api/stripe/webhook', {
    method: 'POST',
    headers,
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks[index++];
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      }
    }),
    duplex: 'half'
  } as RequestInit);
}

describe('Stripe webhook raw ingress body reader', () => {
  it('reads exact streaming bytes without trusting a false Content-Length', async () => {
    const result = await readStripeWebhookRawBody(
      streamingRequest(
        [
          new TextEncoder().encode('{"id":'),
          new TextEncoder().encode('"evt_1"}')
        ],
        { 'content-length': '1' }
      )
    );
    expect(result).toEqual({
      ok: true,
      body: new TextEncoder().encode('{"id":"evt_1"}')
    });
  });

  it('rejects an over-limit stream before it is retained or parsed', async () => {
    const result = await readStripeWebhookRawBody(
      streamingRequest([new Uint8Array(33)]),
      32
    );
    expect(result).toEqual({ ok: false, code: 'oversized' });
    expect(STRIPE_WEBHOOK_MAX_BODY_BYTES).toBe(256 * 1024);
  });
});
