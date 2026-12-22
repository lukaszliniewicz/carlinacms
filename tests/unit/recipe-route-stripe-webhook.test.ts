import { createHash, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID } from '@carlinacms/integration-stripe-checkout/definition';
import {
  STRIPE_API_VERSION,
  STRIPE_WEBHOOK_DURABLE_PROOF_KIND,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  StripeWebhookTransientFailure
} from '@carlinacms/integration-stripe-checkout/server';
import {
  failGuardPortCreation,
  guardAudit,
  guardPortOptions,
  limiterChecks,
  rateLimit,
  resetGuardPorts,
  storedClaims
} from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  outcome,
  postRequest,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  STRIPE_WEBHOOK_SECRET,
  resetRecipeRouteState,
  type RecipeRouteState
} from '../support/recipe-routes/state';

vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/composition',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/selected-contributions',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/site-database',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/operations',
  () => import('../support/recipe-routes/site')
);
vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);

// The real durable verifier needs SQL; the route test controls its answer.
const durable = vi.hoisted(() => ({
  databases: [] as unknown[],
  inputs: [] as unknown[],
  result: true as boolean
}));
// The route lives in the package now, so the substitute goes where the factory
// imports the verifier from, not at the package entry point.
vi.mock(
  '../../packages/integration-stripe-checkout/src/webhook-ingress',
  async (original) => ({
    ...(await original<object>()),
    createStripeWebhookDurableHandoffVerifier: (database: unknown) => {
      durable.databases.push(database);
      return async (input: unknown) => {
        durable.inputs.push(input);
        return durable.result;
      };
    }
  })
);

interface WebhookRoute {
  POST(event: unknown): Promise<Response>;
}

const route = await importProfileModule<WebhookRoute>(
  'src/routes/api/stripe/webhook/+server.ts'
);

const NOW_SECONDS = () => Math.floor(Date.now() / 1000);
const POLICY = {
  windowSeconds: 60,
  maxRequests: 120,
  idempotencyTtlSeconds: 604800,
  maxRetryAfterSeconds: 60
};

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  durable.databases.length = 0;
  durable.inputs.length = 0;
  durable.result = true;
});

function eventPayload(
  eventId = 'evt_route_1',
  sessionId = 'cs_test_route',
  apiVersion: string = STRIPE_API_VERSION
): string {
  return JSON.stringify({
    id: eventId,
    object: 'event',
    api_version: apiVersion,
    type: 'checkout.session.completed',
    created: NOW_SECONDS(),
    livemode: false,
    data: { object: { id: sessionId } }
  });
}

function sign(payload: string, secret = STRIPE_WEBHOOK_SECRET): string {
  return state.stripeServices.client.webhooks.generateTestHeaderString({
    payload,
    secret,
    timestamp: NOW_SECONDS()
  });
}

function webhook(
  payload: string,
  options: {
    signature?: string | null;
    contentType?: string | null;
    headers?: Record<string, string>;
    path?: string;
  } = {}
) {
  const signature =
    options.signature === undefined ? sign(payload) : options.signature;
  return routeEvent(
    postRequest(options.path ?? '/api/stripe/webhook', {
      body: payload,
      contentType:
        options.contentType === undefined
          ? 'application/json'
          : options.contentType,
      origin: null,
      secFetchSite: null,
      headers: {
        ...(signature === null ? {} : { 'stripe-signature': signature }),
        ...options.headers
      }
    })
  );
}

async function respond(request: ReturnType<typeof webhook>) {
  const result = await outcome(() => route.POST(request.event));
  if (result.kind !== 'response')
    throw new Error(`Expected a response, got ${result.kind}.`);
  return result.response;
}

const idempotencyKey = (eventId: string) =>
  `stripe-event-${createHash('sha256')
    .update(JSON.stringify([STRIPE_API_VERSION, eventId]), 'utf8')
    .digest('hex')}`;
const claimKey = (eventId: string) =>
  `${STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID}|stripe:webhook|${idempotencyKey(eventId)}`;

function registerHandler(code = 'received') {
  const proofId = randomUUID();
  const handler = vi.fn(async (_input: unknown, _context: unknown) => ({
    code,
    proof: { kind: STRIPE_WEBHOOK_DURABLE_PROOF_KIND, id: proofId }
  }));
  state.operations.set(STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID, handler);
  return { handler, proofId };
}

function expectGeneric(body: unknown) {
  expect(body).toEqual({
    error: {
      code: 'request_rejected',
      message: 'Request could not be processed.'
    }
  });
}

describe('Stripe webhook route: body and signature', () => {
  it('answers 413 with no-store and an empty body for an oversized body', async () => {
    const { handler } = registerHandler();
    const payload = 'x'.repeat(STRIPE_WEBHOOK_MAX_BODY_BYTES + 1);
    const response = await respond(webhook(payload, { signature: 't=1,v1=a' }));
    expect(response.status).toBe(413);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
    expect(handler).not.toHaveBeenCalled();
    expect(guardPortOptions).toHaveLength(0);
  });

  it('passes a body of exactly the maximum size on to the signature check', async () => {
    const { handler } = registerHandler();
    const payload = 'x'.repeat(STRIPE_WEBHOOK_MAX_BODY_BYTES);
    // Not JSON, so the signature passes but no event identity exists.
    const response = await respond(webhook(payload));
    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 400 for an empty body', async () => {
    const { handler } = registerHandler();
    const response = await respond(webhook(''));
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 400 when the signature header is missing', async () => {
    const { handler } = registerHandler();
    const response = await respond(
      webhook(eventPayload(), { signature: null })
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
    expect(handler).not.toHaveBeenCalled();
    expect(guardPortOptions).toHaveLength(0);
  });

  it('answers 400 for a malformed signature header', async () => {
    const { handler } = registerHandler();
    const response = await respond(
      webhook(eventPayload(), { signature: 'not-a-signature' })
    );
    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 400 for a signature made with another secret', async () => {
    const { handler } = registerHandler();
    const payload = eventPayload();
    const response = await respond(
      webhook(payload, { signature: sign(payload, 'whsec_someone_else') })
    );
    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 400 when the body was changed after signing', async () => {
    const { handler } = registerHandler();
    const signature = sign(eventPayload('evt_route_1'));
    const response = await respond(
      webhook(eventPayload('evt_route_2'), { signature })
    );
    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 400 for a correctly signed body that is not a supported Stripe event', async () => {
    const { handler } = registerHandler();
    const response = await respond(
      webhook(JSON.stringify({ id: 'evt_x', type: 'ping' }))
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(handler).not.toHaveBeenCalled();
    expect(guardPortOptions).toHaveLength(0);
  });

  it('answers 503 with no-store when the services throw during verification', async () => {
    const { handler } = registerHandler();
    state.servicesFailure = new Error('composition unavailable');
    const response = await respond(webhook(eventPayload()));
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('Stripe webhook route: guarded delivery', () => {
  it('guards a valid event, invokes the handler and answers 200 with the result code', async () => {
    const { handler } = registerHandler('settled');
    const response = await respond(webhook(eventPayload('evt_ok')));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: { code: 'settled' } });
    expect(handler).toHaveBeenCalledOnce();
    expect(guardPortOptions).toHaveLength(1);
    expect(guardPortOptions[0]!.policies).toEqual({
      [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]: POLICY
    });
    expect(guardPortOptions[0]!.canonicalOrigin).toBe(
      state.bookingServices.publicReservation.runtime().configuration
        .publicCanonicalOrigin
    );
    expect(limiterChecks).toEqual([
      {
        protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        partition: 'stripe:webhook'
      }
    ]);
    expect([...storedClaims().keys()]).toEqual([claimKey('evt_ok')]);
    expect(storedClaims().get(claimKey('evt_ok'))!.response).toEqual({
      status: 200,
      body: { result: { code: 'settled' } }
    });
  });

  it('hands the verified event to the handler and the site database to the durable verifier', async () => {
    const { handler, proofId } = registerHandler();
    await respond(webhook(eventPayload('evt_input')));
    const input = handler.mock.calls[0]![0] as {
      verification: {
        ok: boolean;
        secretVersion: string;
        event: { id: string };
      };
    };
    expect(input.verification.ok).toBe(true);
    expect(input.verification.secretVersion).toBe('current');
    expect(input.verification.event.id).toBe('evt_input');
    expect(durable.databases).toEqual([state.database]);
    expect(durable.inputs).toEqual([
      {
        proof: { kind: STRIPE_WEBHOOK_DURABLE_PROOF_KIND, id: proofId },
        protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        correlationId: expect.any(String)
      }
    ]);
  });

  it('writes an audit event and reads no cookies', async () => {
    registerHandler();
    const request = webhook(eventPayload('evt_audit'));
    const cookieGet = vi.spyOn(request.event.cookies, 'get');
    const cookieGetAll = vi.spyOn(request.event.cookies, 'getAll');
    await respond(request);
    expect(cookieGet).not.toHaveBeenCalled();
    expect(cookieGetAll).not.toHaveBeenCalled();
    expect(request.written).toEqual([]);
    expect(guardAudit.length).toBeGreaterThan(0);
  });

  it('is not affected by browser origin headers', async () => {
    registerHandler();
    const payload = eventPayload('evt_origin');
    const hostile = routeEvent(
      postRequest('/api/stripe/webhook', {
        body: payload,
        contentType: 'application/json',
        origin: 'https://evil.example',
        secFetchSite: 'cross-site',
        headers: { 'stripe-signature': sign(payload) }
      })
    );
    const response = await respond(hostile);
    expect(response.status).toBe(200);
  });

  it('replays the stored 200 for the same event and does not invoke the handler again', async () => {
    const { handler } = registerHandler('settled');
    const payload = eventPayload('evt_replay');
    const first = await respond(webhook(payload));
    const second = await respond(webhook(payload));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ result: { code: 'settled' } });
    expect(handler).toHaveBeenCalledOnce();
    expect(durable.inputs).toHaveLength(1);
  });

  it('answers 409 for a different payload under the same event id', async () => {
    const { handler } = registerHandler();
    await respond(webhook(eventPayload('evt_clash', 'cs_test_one')));
    const response = await respond(
      webhook(eventPayload('evt_clash', 'cs_test_two'))
    );
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expectGeneric(await response.json());
    expect(handler).toHaveBeenCalledOnce();
  });

  // While a site moves to a new API version, two endpoints deliver each event,
  // and the copies can share an ID.
  it('refuses the old API version without a claim and accepts the pinned copy of the same event', async () => {
    const { handler } = registerHandler('settled');
    const old = await respond(
      webhook(eventPayload('evt_switch', undefined, '2026-08-26.dahlia'))
    );
    expect(old.status).toBe(400);
    expect(storedClaims().size).toBe(0);
    expect(handler).not.toHaveBeenCalled();

    const pinned = await respond(
      webhook(eventPayload('evt_switch'), {
        path: `/api/stripe/webhook?version=${STRIPE_API_VERSION}`
      })
    );
    expect(pinned.status).toBe(200);
    expect(await pinned.json()).toEqual({ result: { code: 'settled' } });
    expect(handler).toHaveBeenCalledOnce();
    // The claim names the version, so one that an older release left for this
    // event, bound to the other body, does not answer for this copy.
    expect([...storedClaims().keys()]).toEqual([claimKey('evt_switch')]);
  });

  it('answers 503 and releases the claim when the handler throws a transient failure', async () => {
    const { handler } = registerHandler('settled');
    handler.mockRejectedValueOnce(new StripeWebhookTransientFailure());
    const payload = eventPayload('evt_transient');
    const first = await respond(webhook(payload));
    expect(first.status).toBe(503);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(first.headers.get('retry-after')).toBe('1');
    expectGeneric(await first.json());
    expect(storedClaims().get(claimKey('evt_transient'))?.status).toBe(
      'retryable'
    );

    const redelivery = await respond(webhook(payload));
    expect(redelivery.status).toBe(200);
    expect(await redelivery.json()).toEqual({ result: { code: 'settled' } });
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('answers 400 with the generic body when the handler throws anything else', async () => {
    const { handler } = registerHandler();
    handler.mockRejectedValueOnce(new Error('ledger exploded'));
    const response = await respond(webhook(eventPayload('evt_bad')));
    expect(response.status).toBe(400);
    expectGeneric(await response.json());
    expect(storedClaims().get(claimKey('evt_bad'))!.response).toEqual({
      status: 400,
      body: {
        error: {
          code: 'request_rejected',
          message: 'Request could not be processed.'
        }
      }
    });
  });

  it('answers 503 when the durable handoff cannot be proven', async () => {
    registerHandler();
    durable.result = false;
    const response = await respond(webhook(eventPayload('evt_unproven')));
    expect(response.status).toBe(503);
    expectGeneric(await response.json());
  });

  it('answers 429 with the limiter retry-after when rate limited', async () => {
    const { handler } = registerHandler();
    rateLimit(STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID, 23);
    const response = await respond(webhook(eventPayload('evt_limited')));
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('23');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(handler).not.toHaveBeenCalled();
    expect(storedClaims().size).toBe(0);
  });

  it('answers 415 for a signed body with the wrong content type', async () => {
    const { handler } = registerHandler();
    const response = await respond(
      webhook(eventPayload('evt_text'), { contentType: 'text/plain' })
    );
    expect(response.status).toBe(415);
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 503 with no-store when the guard ports cannot be created', async () => {
    const { handler } = registerHandler();
    failGuardPortCreation();
    const response = await respond(webhook(eventPayload('evt_ports')));
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
    expect(handler).not.toHaveBeenCalled();
  });

  it('answers 503 with no-store when the site database cannot be read', async () => {
    const { handler } = registerHandler();
    state.databaseFailure = new Error('database unavailable');
    const response = await respond(webhook(eventPayload('evt_database')));
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(handler).not.toHaveBeenCalled();
  });
});
