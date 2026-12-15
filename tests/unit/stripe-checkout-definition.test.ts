import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import {
  STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
  stripeCheckoutCmsModule
} from '../../packages/integration-stripe-checkout/src/definition';

describe('Stripe Checkout browser-safe module definition', () => {
  it('declares only the signed webhook protocol and depends on Core and Payments', () => {
    expect(stripeCheckoutCmsModule.dependencies).toEqual([
      { id: 'core', version: '^1.0.0' },
      { id: 'payments', version: '^1.0.0' }
    ]);
    expect(stripeCheckoutCmsModule.operations).toEqual([
      expect.objectContaining({
        id: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        policy: expect.objectContaining({
          publicProtocol: expect.objectContaining({
            transport: 'signed-webhook',
            origin: 'signature-verified',
            csrf: 'not-applicable',
            externalEffects: 'durable-required'
          })
        })
      })
    ]);
  });

  it('keeps the definition free of Node, Stripe SDK, and server imports', async () => {
    const source = await readFile(
      'packages/integration-stripe-checkout/src/definition.ts',
      'utf8'
    );
    expect(source).not.toMatch(
      /(?:node:|from ['"]stripe['"]|\/server(?:['"]|\/))/u
    );
    const manifest = JSON.parse(
      await readFile(
        'packages/integration-stripe-checkout/package.json',
        'utf8'
      )
    );
    expect(manifest.exports['./definition']).toEqual({
      types: './src/definition.ts',
      default: './src/definition.ts'
    });
  });
});
