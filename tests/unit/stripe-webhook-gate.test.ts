import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStripeWebhookRoute } from '@carlinacms/integration-stripe-checkout/server';
import * as site from '../support/recipe-routes/site';
import { resetRecipeRouteState } from '../support/recipe-routes/state';

beforeEach(() => {
  resetRecipeRouteState();
});

function route(gate?: () => boolean | Promise<boolean>) {
  const services = vi.fn((contribution: unknown) =>
    site.siteComposition.services(contribution)
  );
  const protocol = vi.fn(() => {
    throw new Error('protocol settings are not read before verification');
  });
  const POST = createStripeWebhookRoute({
    composition: { services } as never,
    contribution: site.stripeCheckout as never,
    protocol,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    ...(gate ? { gate } : {})
  });
  return { POST, protocol, services };
}

function request(body = '{}', signature?: string) {
  return new Request('https://booking.example/api/stripe/webhook', {
    method: 'POST',
    body,
    headers: signature ? { 'stripe-signature': signature } : {}
  });
}

describe('Stripe webhook route gate', () => {
  it.each([
    ['is closed', () => false],
    ['is closed asynchronously', async () => false],
    [
      'throws',
      () => {
        throw new Error('configuration unreadable');
      }
    ],
    ['rejects', () => Promise.reject(new Error('unreadable'))]
  ])(
    'answers no-store 503 before the body is read when it %s',
    async (_name, gate) => {
      const { POST, services } = route(gate);
      const incoming = request('private-provider-payload');
      const response = await POST({ request: incoming });
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(incoming.bodyUsed).toBe(false);
      expect(services).not.toHaveBeenCalled();
    }
  );

  it('lets a request through an open gate to the signature check', async () => {
    const gate = vi.fn(() => true);
    const { POST } = route(gate);
    const response = await POST({ request: request('{}', 'invalid') });
    expect(gate).toHaveBeenCalledOnce();
    expect(response.status).toBe(400);
  });

  it('has no gate unless the site gives one', async () => {
    const { POST } = route();
    const response = await POST({ request: request('{}', 'invalid') });
    expect(response.status).toBe(400);
  });
});
