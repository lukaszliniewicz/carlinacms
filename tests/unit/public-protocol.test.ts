import { describe, expect, it } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  createServerOperationRegistry,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  isPublicProtocolTransientFailure,
  parsePublicProtocolFormBody,
  parsePublicProtocolJsonBody,
  publicProtocolBrowserRetryKey,
  publicProtocolReplayCorrelationId,
  publicProtocolRequestIsInProgress,
  PUBLIC_PROTOCOL_MAX_BODY_BYTES,
  retryPublicProtocolRequest,
  type PublicProtocolAbuseProofResult,
  type PublicProtocolAuditEvent,
  type PublicProtocolGuardPorts,
  type PublicProtocolIdempotencyClaim,
  type PublicProtocolStoredResponse
} from '@carlinacms/sveltekit/server/operations';
import { operationCapabilityCatalog } from '@carlinacms/agent/capabilities';
import { northstarSiteDefinition } from '$lib/site/definition';

const browserPolicy = {
  id: 'booking.request',
  transport: 'browser-form',
  origin: 'same-origin-required',
  csrf: 'required',
  abuseProtection: 'required',
  errorDisclosure: 'field-validation-only',
  externalEffects: 'none',
  browserForm: {
    csrfField: 'csrf_token',
    idempotencyKeyField: 'idempotency_key'
  }
} as const;

function publicOperation(
  overrides: Partial<OperationDefinition['policy']> = {}
) {
  return {
    id: 'booking.request',
    moduleId: 'booking',
    kind: 'command',
    description: 'Request a booking.',
    policy: {
      audiences: ['public-protocol'],
      scopes: [],
      sideEffect: 'draft',
      idempotency: 'required',
      optimisticLock: false,
      dataClassification: 'personal',
      automation: 'automatic',
      audit: { action: 'booking.request', entityType: 'booking_request' },
      publicProtocol: browserPolicy,
      ...overrides
    }
  } as const satisfies OperationDefinition;
}

function moduleWith(operations: readonly OperationDefinition[]): CmsModule {
  return {
    id: 'booking',
    label: 'Booking',
    version: '1.0.0',
    engineVersion: `^${CMS_ENGINE_VERSION}`,
    operations
  };
}

function request(
  headers: Record<string, string> = {},
  body = 'csrf_token=csrf-value&idempotency_key=booking-1234&guests=2',
  mediaType = 'application/x-www-form-urlencoded'
) {
  return new Request('https://example.test/book', {
    method: 'POST',
    headers: {
      'content-type': mediaType,
      'sec-fetch-site': 'same-origin',
      ...headers
    },
    body
  });
}

function protocolPorts(
  claim: PublicProtocolIdempotencyClaim = {
    kind: 'claimed',
    claimToken: 'claim-1',
    correlationId: 'server-corr-1234'
  },
  durable = true,
  csrfEnabled = true,
  releaseEnabled = false,
  abuseProofResult?: PublicProtocolAbuseProofResult
) {
  const auditEvents: PublicProtocolAuditEvent[] = [];
  const completed: PublicProtocolStoredResponse[] = [];
  const claims: unknown[] = [];
  const csrfTokens: string[] = [];
  const releaseCalls: string[] = [];
  const abuseProofCalls: unknown[] = [];
  const sequence: string[] = [];
  const ports: PublicProtocolGuardPorts = {
    canonicalOrigin: { isSameOrigin: () => true },
    abuseLimiter: { check: async () => ({ allowed: true }) },
    ...(abuseProofResult
      ? {
          abuseProof: {
            verify: async (input: unknown) => {
              abuseProofCalls.push(input);
              return abuseProofResult;
            }
          }
        }
      : {}),
    idempotency: {
      claim: async (input) => {
        claims.push(input);
        return claim;
      },
      complete: async ({ response }) => {
        sequence.push('complete');
        completed.push(response);
      },
      ...(releaseEnabled
        ? {
            releaseForRetry: async ({
              claimToken
            }: {
              readonly claimToken: string;
            }) => {
              sequence.push('release');
              releaseCalls.push(claimToken);
            }
          }
        : {})
    },
    ...(csrfEnabled
      ? {
          csrf: {
            validate: async ({ submittedToken }) => {
              csrfTokens.push(submittedToken);
              return submittedToken === 'csrf-value';
            }
          }
        }
      : {}),
    audit: {
      write: (event) => {
        sequence.push(`audit:${event.outcome}`);
        auditEvents.push(event);
      }
    },
    durableHandoff: { verify: async () => durable }
  };
  return {
    ports,
    auditEvents,
    completed,
    claims,
    csrfTokens,
    releaseCalls,
    abuseProofCalls,
    sequence
  };
}

function guardInput(
  operation = publicOperation(),
  extra: Record<string, unknown> = {}
) {
  const cms = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [moduleWith([operation])]
  });
  const registry = createServerOperationRegistry(cms, [
    {
      id: operation.id,
      handler: async () => ({ ok: true })
    }
  ]);
  const isBrowserForm =
    operation.policy?.publicProtocol?.transport === 'browser-form';
  return {
    request: isBrowserForm
      ? request()
      : request({}, '{"guests":2}', 'application/json'),
    operationId: operation.id,
    registry,
    partition: 'ip:hash:9f4e',
    idempotencyKey: 'booking-1234',
    maxBodyBytes: 1024,
    acceptedContentTypes: [
      isBrowserForm ? 'application/x-www-form-urlencoded' : 'application/json'
    ],
    cookieAuthenticated: false,
    ...extra
  } as Parameters<typeof guardPublicProtocolRequest>[0];
}

describe('public protocol policy validation', () => {
  it('requires and freezes an explicit coherent public protocol policy', () => {
    const operation = publicOperation();
    const registry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([operation])]
    });
    const policy = registry.getOperation(operation.id)!.policy!;
    expect(policy.publicProtocol).toEqual(browserPolicy);
    expect(Object.isFrozen(policy.publicProtocol)).toBe(true);
    expect(Object.isFrozen(policy.publicProtocol?.browserForm)).toBe(true);

    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [moduleWith([publicOperation({ publicProtocol: undefined })])]
      })
    ).toThrow('must declare a public protocol policy');
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            publicOperation({
              publicProtocol: { ...browserPolicy, csrf: 'not-applicable' }
            })
          ])
        ]
      })
    ).toThrow('must require same-origin and CSRF protection');
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            publicOperation({
              publicProtocol: {
                id: 'stripe.webhook',
                transport: 'signed-webhook',
                origin: 'signature-verified',
                csrf: 'not-applicable',
                abuseProtection: 'required',
                errorDisclosure: 'field-validation-only',
                externalEffects: 'none',
                browserForm: browserPolicy.browserForm
              }
            })
          ])
        ]
      })
    ).toThrow('must not declare browser-form fields');
    for (const browserForm of [
      undefined,
      { ...browserPolicy.browserForm, csrfField: 'bad field' },
      { ...browserPolicy.browserForm, idempotencyKeyField: 'csrf_token' },
      { ...browserPolicy.browserForm, honeypotField: 'bad field' },
      { ...browserPolicy.browserForm, abuseProofField: 'csrf_token' },
      {
        ...browserPolicy.browserForm,
        honeypotField: 'contact_company',
        abuseProofField: 'contact_company'
      }
    ]) {
      expect(() =>
        createCmsRegistry({
          engineVersion: CMS_ENGINE_VERSION,
          modules: [
            moduleWith([
              publicOperation({
                publicProtocol: { ...browserPolicy, browserForm }
              })
            ])
          ]
        })
      ).toThrow(/browser-form|invalid reserved field names|distinct/);
    }
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            publicOperation({
              idempotency: 'none'
            })
          ])
        ]
      })
    ).toThrow('Command operation');
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            {
              ...publicOperation(),
              kind: 'query',
              policy: {
                ...publicOperation().policy,
                sideEffect: 'none',
                idempotency: 'none',
                optimisticLock: false,
                publicProtocol: {
                  ...browserPolicy,
                  externalEffects: 'durable-required'
                }
              }
            }
          ])
        ]
      })
    ).toThrow('cannot require external effects');
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            publicOperation(),
            { ...publicOperation(), id: 'booking.request-copy' }
          ])
        ]
      })
    ).toThrow('Duplicate public protocol ID "booking.request"');
  });

  it('rejects public REST/MCP exposure and enforces human-only UI-only operations', () => {
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            {
              ...publicOperation(),
              adapters: {
                rest: {
                  method: 'POST',
                  path: '/api/v1/booking',
                  operationId: 'bookingRequest'
                }
              }
            }
          ])
        ]
      })
    ).toThrow('cannot declare a REST adapter');

    const humanOnly = publicOperation({
      audiences: ['staff'],
      role: 'admin',
      scopes: [],
      publicProtocol: undefined,
      dataClassification: 'restricted',
      automation: 'human-only',
      automationReason: 'A staff member must make this irreversible decision.'
    });
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [moduleWith([humanOnly])]
      })
    ).toThrow('requires a UI adapter');
    expect(() =>
      createCmsRegistry({
        engineVersion: CMS_ENGINE_VERSION,
        modules: [
          moduleWith([
            {
              ...humanOnly,
              adapters: {
                rest: {
                  method: 'POST',
                  path: '/api/v1/booking',
                  operationId: 'bookingRequest'
                },
                ui: { actions: ['admin.booking.decide'] }
              }
            }
          ])
        ]
      })
    ).toThrow('cannot declare a REST adapter');
    const humanOnlyRegistry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        moduleWith([
          {
            ...humanOnly,
            adapters: {
              ui: { actions: ['admin.booking.decide'] }
            }
          }
        ])
      ]
    });
    const serverRegistry = createServerOperationRegistry(humanOnlyRegistry, [
      {
        id: humanOnly.id,
        handler: async () => ({ ok: true })
      }
    ]);
    expect(
      operationCapabilityCatalog(northstarSiteDefinition, serverRegistry)
    ).toEqual([]);
  });
});

describe('public protocol guard', () => {
  it('strips layered abuse fields, rejects the honeypot before a claim, and verifies only new claims', async () => {
    const guardedPolicy = {
      ...browserPolicy,
      browserForm: {
        ...browserPolicy.browserForm,
        honeypotField: 'contact_company',
        abuseProofField: 'browser_proof'
      }
    } as const;
    const operation = publicOperation({ publicProtocol: guardedPolicy });
    const body =
      'csrf_token=csrf-value&idempotency_key=booking-1234&contact_company=&browser_proof=proof-1&guests=2';
    const accepted = protocolPorts(undefined, true, true, true, {
      outcome: 'accepted'
    });
    const prepared = await guardPublicProtocolRequest(
      guardInput(operation, { request: request({}, body) }),
      accepted.ports
    );
    expect(prepared.ok).toBe(true);
    expect(accepted.claims).toHaveLength(1);
    expect(accepted.abuseProofCalls).toEqual([
      expect.objectContaining({
        protocolId: 'booking.request',
        partition: 'ip:hash:9f4e',
        correlationId: 'server-corr-1234',
        token: 'proof-1'
      })
    ]);
    if (prepared.ok) {
      expect(prepared.form).toEqual([{ name: 'guests', value: '2' }]);
      expect(new TextDecoder().decode(prepared.body)).toBe('guests=2');
    }
    expect(JSON.stringify(accepted.auditEvents)).not.toContain('proof-1');

    const trapped = protocolPorts(undefined, true, true, true, {
      outcome: 'accepted'
    });
    const trappedResult = await guardPublicProtocolRequest(
      guardInput(operation, {
        request: request(
          {},
          body.replace('contact_company=', 'contact_company=Acme')
        )
      }),
      trapped.ports
    );
    expect(trappedResult.ok).toBe(false);
    expect(trapped.claims).toHaveLength(0);
    expect(trapped.abuseProofCalls).toHaveLength(0);
    expect(trapped.auditEvents).toContainEqual(
      expect.objectContaining({
        outcome: 'rejected',
        facts: expect.objectContaining({ honeypot: false })
      })
    );

    const missingTrap = protocolPorts(undefined, true, true, true, {
      outcome: 'accepted'
    });
    const missingTrapResult = await guardPublicProtocolRequest(
      guardInput(operation, {
        request: request({}, body.replace('&contact_company=', ''))
      }),
      missingTrap.ports
    );
    expect(missingTrapResult.ok).toBe(false);
    expect(missingTrap.claims).toHaveLength(0);

    const replay = protocolPorts(
      {
        kind: 'replay',
        correlationId: 'server-corr-1234',
        response: {
          status: 400,
          body: {
            error: {
              code: 'request_rejected',
              message: 'Request could not be processed.'
            }
          }
        }
      },
      true,
      true,
      true,
      { outcome: 'rejected' }
    );
    const replayResult = await guardPublicProtocolRequest(
      guardInput(operation, {
        request: request({}, body.replace('&browser_proof=proof-1', ''))
      }),
      replay.ports
    );
    expect(replayResult.ok).toBe(false);
    if (!replayResult.ok) expect(replayResult.replayed).toBe(true);
    expect(replay.abuseProofCalls).toHaveLength(0);
  });

  it('releases a fresh claim when abuse proof is rejected or unavailable', async () => {
    const operation = publicOperation({
      publicProtocol: {
        ...browserPolicy,
        browserForm: {
          ...browserPolicy.browserForm,
          abuseProofField: 'browser_proof'
        }
      }
    });
    const body =
      'csrf_token=csrf-value&idempotency_key=booking-1234&browser_proof=proof-1&guests=2';
    for (const [outcome, status] of [
      ['rejected', 400],
      ['unavailable', 503]
    ] as const) {
      const state = protocolPorts(undefined, true, true, true, { outcome });
      const result = await guardPublicProtocolRequest(
        guardInput(operation, { request: request({}, body) }),
        state.ports
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(status);
      expect(state.releaseCalls).toEqual(['claim-1']);
      expect(state.completed).toHaveLength(0);
      expect(state.auditEvents.at(-1)).toMatchObject({
        facts: expect.objectContaining({ abuseProof: false })
      });
    }
  });

  it('enforces transport, origin, fetch-site, CSRF, content, body, and signature prerequisites before parsing', async () => {
    const { ports } = protocolPorts();
    await expect(
      guardPublicProtocolRequest(
        guardInput(undefined, {
          request: new Request('https://example.test/book', { method: 'GET' })
        }),
        ports
      )
    ).resolves.toMatchObject({ ok: false, response: expect.any(Response) });

    for (const input of [
      guardInput(undefined, {
        request: request({ 'content-type': 'text/plain' })
      }),
      guardInput(undefined, {
        request: request({ 'sec-fetch-site': 'cross-site' })
      }),
      guardInput(undefined, { maxBodyBytes: 1 }),
      guardInput(undefined, {
        maxBodyBytes: PUBLIC_PROTOCOL_MAX_BODY_BYTES + 1
      })
    ]) {
      const result = await guardPublicProtocolRequest(input, ports);
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(await result.response.json()).toEqual({
          error: {
            code: 'request_rejected',
            message: 'Request could not be processed.'
          }
        });
    }

    const signed = publicOperation({
      publicProtocol: {
        id: 'stripe.webhook',
        transport: 'signed-webhook',
        origin: 'signature-verified',
        csrf: 'not-applicable',
        abuseProtection: 'required',
        errorDisclosure: 'field-validation-only',
        externalEffects: 'none'
      }
    });
    const invalidSignature = await guardPublicProtocolRequest(
      guardInput(signed, { cookieAuthenticated: true }),
      ports
    );
    expect(invalidSignature.ok).toBe(false);
    const validSignature = await guardPublicProtocolRequest(
      guardInput(signed, {
        signature: { verified: true, protocolId: 'stripe.webhook' }
      }),
      ports
    );
    expect(validSignature.ok).toBe(true);
    if (validSignature.ok) {
      await expect(
        parsePublicProtocolJsonBody(validSignature)
      ).resolves.toEqual({
        ok: true,
        value: { guests: 2 }
      });
    }

    const unavailable = protocolPorts();
    const unavailablePorts: PublicProtocolGuardPorts = {
      ...unavailable.ports,
      canonicalOrigin: {
        isSameOrigin: () => {
          throw new Error('origin provider details must not escape');
        }
      }
    };
    const unavailableResult = await guardPublicProtocolRequest(
      guardInput(),
      unavailablePorts
    );
    expect(unavailableResult.ok).toBe(false);
    if (!unavailableResult.ok) {
      expect(unavailableResult.response.status).toBe(503);
      expect(await unavailableResult.response.json()).toEqual({
        error: {
          code: 'request_rejected',
          message: 'Request could not be processed.'
        }
      });
    }
  });

  it('handles limiter and atomic idempotency outcomes without disclosing request data', async () => {
    const { ports, auditEvents } = protocolPorts();
    const limitedPorts: PublicProtocolGuardPorts = {
      ...ports,
      abuseLimiter: {
        check: async () => ({ allowed: false, retryAfterSeconds: 120 })
      }
    };
    let result = await guardPublicProtocolRequest(guardInput(), limitedPorts);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(429);
      expect(result.response.headers.get('retry-after')).toBe('120');
    }
    expect(auditEvents.at(-1)).toMatchObject({ outcome: 'rate-limited' });

    for (const claim of [
      {
        kind: 'replay',
        response: { status: 201, body: { result: { code: 'accepted' } } },
        correlationId: 'server-corr-1234'
      },
      { kind: 'conflict', correlationId: 'server-corr-1234' },
      { kind: 'in-progress', correlationId: 'server-corr-1234' }
    ] as const) {
      const state = protocolPorts(claim);
      result = await guardPublicProtocolRequest(guardInput(), state.ports);
      // Both conflict and in-progress answer 409; only one is in progress.
      expect(publicProtocolRequestIsInProgress(result)).toBe(
        claim.kind === 'in-progress'
      );
      expect(state.claims[0]).toMatchObject({ key: 'booking-1234' });
      expect(result.ok).toBe(false);
      if (!result.ok && claim.kind === 'replay') {
        expect(result.replayed).toBe(true);
        expect(await result.response.json()).toEqual({
          result: { code: 'accepted' }
        });
      } else if (!result.ok) {
        expect(result.response.status).toBe(409);
        expect(await result.response.json()).toEqual({
          error: {
            code: 'request_rejected',
            message: 'Request could not be processed.'
          }
        });
      }
    }
  });

  it('keeps replay correlation on the exact server result only', async () => {
    const state = protocolPorts({
      kind: 'replay',
      response: { status: 201, body: { result: { code: 'accepted' } } },
      correlationId: 'server-corr-1234'
    });
    const replay = await guardPublicProtocolRequest(guardInput(), state.ports);
    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.replayed).toBe(true);
    expect(publicProtocolReplayCorrelationId(replay)).toBe('server-corr-1234');
    expect(Object.hasOwn(replay, 'correlationId')).toBe(false);
    expect(JSON.stringify(replay)).not.toContain('server-corr-1234');
    expect(JSON.stringify(replay.response)).not.toContain('server-corr-1234');

    expect(
      publicProtocolReplayCorrelationId({
        ok: false,
        replayed: true,
        response: replay.response
      })
    ).toBeUndefined();
    expect(publicProtocolReplayCorrelationId({})).toBeUndefined();
    expect(publicProtocolReplayCorrelationId(null)).toBeUndefined();
    expect(
      publicProtocolReplayCorrelationId('server-corr-1234')
    ).toBeUndefined();

    const prepared = await guardPublicProtocolRequest(
      guardInput(),
      protocolPorts().ports
    );
    expect(prepared.ok).toBe(true);
    expect(publicProtocolReplayCorrelationId(prepared)).toBeUndefined();
    const rejected = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: new Request('https://example.test/book', { method: 'GET' })
      }),
      protocolPorts().ports
    );
    expect(publicProtocolReplayCorrelationId(rejected)).toBeUndefined();

    if (prepared.ok) {
      await completePublicProtocolRequest(prepared, {
        ok: true,
        response: { status: 201, body: { result: { code: 'accepted' } } }
      });
      expect(publicProtocolReplayCorrelationId(prepared)).toBeUndefined();
    }
  });

  it('accepts only the module-issued transient marker', async () => {
    const state = protocolPorts(undefined, true, true, true);
    const prepared = await guardPublicProtocolRequest(
      guardInput(),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const forged = {} as never;
    expect(isPublicProtocolTransientFailure(forged)).toBe(false);
    const rejected = await retryPublicProtocolRequest(prepared, forged);
    expect(rejected.status).toBe(503);
    expect(rejected.headers.get('cache-control')).toBe('no-store');
    expect(state.releaseCalls).toEqual([]);
    expect(state.completed).toEqual([]);

    await expect(
      completePublicProtocolRequest(prepared, {
        ok: true,
        response: { status: 201, body: { result: { code: 'accepted' } } }
      })
    ).resolves.toMatchObject({ status: 201 });
  });

  it('releases a genuine transient request before auditing and consumes it once', async () => {
    const state = protocolPorts(undefined, true, true, true);
    const prepared = await guardPublicProtocolRequest(
      guardInput(),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const marker = createPublicProtocolTransientFailure();
    expect(isPublicProtocolTransientFailure(marker)).toBe(true);
    expect(Reflect.ownKeys(marker)).toEqual([]);
    expect(Object.isFrozen(marker)).toBe(true);
    expect(publicProtocolBrowserRetryKey(prepared)).toBe('booking-1234');

    const response = await retryPublicProtocolRequest(prepared, marker);
    expect(publicProtocolBrowserRetryKey(prepared)).toBeUndefined();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('1');
    expect(await response.json()).toEqual({
      error: {
        code: 'request_rejected',
        message: 'Request could not be processed.'
      }
    });
    expect(state.releaseCalls).toEqual(['claim-1']);
    expect(state.completed).toEqual([]);
    expect(state.sequence.indexOf('release')).toBeGreaterThan(-1);
    expect(state.sequence.indexOf('release')).toBeLessThan(
      state.sequence.indexOf('audit:retry-released')
    );
    expect(state.auditEvents.at(-1)).toEqual({
      protocolId: 'booking.request',
      correlationId: 'server-corr-1234',
      outcome: 'retry-released',
      facts: { transientRetry: true }
    });
    expect(JSON.stringify(state.auditEvents.at(-1))).not.toContain('claim-1');
    expect(
      JSON.stringify(
        await (await retryPublicProtocolRequest(prepared, marker)).json()
      )
    ).not.toContain('server-corr-1234');

    await expect(
      completePublicProtocolRequest(prepared, {
        ok: true,
        response: { status: 201, body: { result: { code: 'accepted' } } }
      })
    ).resolves.toMatchObject({ status: 503 });
    await expect(
      invokeGuardedPublicProtocolOperation(prepared, {})
    ).rejects.toThrow('guarded public-protocol authorization');
    expect(state.releaseCalls).toHaveLength(1);
  });

  it('does not expose a retry key for an unguarded value', () => {
    expect(publicProtocolBrowserRetryKey({} as never)).toBeUndefined();
  });

  it('consumes the local prepared request when a custom port lacks retry release', async () => {
    const state = protocolPorts();
    const prepared = await guardPublicProtocolRequest(
      guardInput(),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const response = await retryPublicProtocolRequest(
      prepared,
      createPublicProtocolTransientFailure()
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('1');
    expect(state.completed).toEqual([]);
    expect(state.auditEvents.at(-1)?.outcome).toBe('accepted');
    await expect(
      completePublicProtocolRequest(prepared, {
        ok: true,
        response: { status: 201, body: { result: { code: 'accepted' } } }
      })
    ).resolves.toMatchObject({ status: 503 });
  });

  it('keeps the released claim fenced when the retry audit write fails', async () => {
    const state = protocolPorts(undefined, true, true, true);
    const writeAudit = state.ports.audit.write;
    const ports: PublicProtocolGuardPorts = {
      ...state.ports,
      audit: {
        async write(event) {
          if (event.outcome === 'retry-released')
            throw new Error('audit unavailable');
          await writeAudit(event);
        }
      }
    };
    const prepared = await guardPublicProtocolRequest(guardInput(), ports);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const response = await retryPublicProtocolRequest(
      prepared,
      createPublicProtocolTransientFailure()
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(state.releaseCalls).toEqual(['claim-1']);
    expect(state.completed).toEqual([]);
    await expect(
      completePublicProtocolRequest(prepared, {
        ok: true,
        response: { status: 201, body: { result: { code: 'accepted' } } }
      })
    ).resolves.toMatchObject({ status: 503 });
    await expect(
      invokeGuardedPublicProtocolOperation(prepared, {})
    ).rejects.toThrow('guarded public-protocol authorization');
    expect(state.releaseCalls).toHaveLength(1);
  });

  it('accepts only strict bounded forms and rejects parser or CSRF failures before claiming', async () => {
    const bodies = [
      'csrf_token=csrf-value&csrf_token=csrf-value&idempotency_key=booking-1234',
      'csrf_token=csrf-value&%69dempotency_key=booking-1234&idempotency_key=booking-1234',
      'idempotency_key=booking-1234&name=missing-csrf',
      'csrf_token=csrf-value&name=missing-idempotency',
      'csrf_token=csrf-value&idempotency_key=bad key',
      'csrf_token=csrf-value&idempotency_key=short',
      'csrf_token=csrf-value&name=%',
      'csrf_token=csrf-value&name=%C3%28',
      'csrf_token=csrf-value&&idempotency_key=booking-1234',
      'csrf_token=csrf-value&name-without-value&idempotency_key=booking-1234'
    ];
    for (const body of bodies) {
      const state = protocolPorts();
      const result = await guardPublicProtocolRequest(
        guardInput(undefined, {
          request: request({}, body)
        }),
        state.ports
      );
      expect(result.ok).toBe(false);
      expect(state.claims).toEqual([]);
    }

    const oversizedCsrf = protocolPorts();
    const oversizedResult = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: request(
          {},
          `csrf_token=${'x'.repeat(257)}&idempotency_key=booking-1234`
        )
      }),
      oversizedCsrf.ports
    );
    expect(oversizedResult.ok).toBe(false);
    expect(oversizedCsrf.claims).toEqual([]);

    for (const mediaType of [
      'application/x-www-form-urlencoded; charset=iso-8859-1',
      'application/x-www-form-urlencoded; boundary=ignored',
      'application/x-www-form-urlencoded; charset=UTF-8; charset=utf-8'
    ]) {
      const state = protocolPorts();
      const result = await guardPublicProtocolRequest(
        guardInput(undefined, {
          request: request({ 'content-type': mediaType })
        }),
        state.ports
      );
      expect(result.ok).toBe(false);
      expect(state.claims).toEqual([]);
      expect(state.csrfTokens).toEqual([]);
    }

    const noCsrfPort = protocolPorts(
      {
        kind: 'claimed',
        claimToken: 'claim-1',
        correlationId: 'server-corr-1234'
      },
      true,
      false
    );
    const missingPortResult = await guardPublicProtocolRequest(
      guardInput(),
      noCsrfPort.ports
    );
    expect(missingPortResult.ok).toBe(false);
    expect(noCsrfPort.claims).toEqual([]);

    const rejectedCsrf = protocolPorts();
    const rejectedCsrfResult = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: request({}, 'csrf_token=wrong&idempotency_key=booking-1234')
      }),
      rejectedCsrf.ports
    );
    expect(rejectedCsrfResult.ok).toBe(false);
    expect(rejectedCsrf.claims).toEqual([]);

    const malformedCsrf = protocolPorts();
    const malformedCsrfPorts: PublicProtocolGuardPorts = {
      ...malformedCsrf.ports,
      csrf: {
        validate: async () => 'false' as never
      }
    };
    const malformedCsrfResult = await guardPublicProtocolRequest(
      guardInput(),
      malformedCsrfPorts
    );
    expect(malformedCsrfResult.ok).toBe(false);
    expect(malformedCsrf.claims).toEqual([]);
  });

  it('hashes ordered raw domain fields while ignoring reserved field values and positions', async () => {
    const stateA = protocolPorts();
    const preparedA = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: request(
          {},
          'csrf_token=csrf-value&idempotency_key=booking-1234&name=Alice&name=Smith'
        )
      }),
      stateA.ports
    );
    const stateB = protocolPorts();
    const preparedB = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: request(
          {},
          'name=Alice&idempotency_key=booking-1234&name=Smith&csrf_token=csrf-value'
        )
      }),
      stateB.ports
    );
    expect(preparedA.ok).toBe(true);
    expect(preparedB.ok).toBe(true);
    expect(stateA.claims[0]).toMatchObject({ key: 'booking-1234' });
    expect(stateB.claims[0]).toMatchObject({ key: 'booking-1234' });
    expect((stateA.claims[0] as { payloadHash: string }).payloadHash).toBe(
      (stateB.claims[0] as { payloadHash: string }).payloadHash
    );
    if (preparedA.ok) {
      expect(preparedA.form).toEqual([
        { name: 'name', value: 'Alice' },
        { name: 'name', value: 'Smith' }
      ]);
      expect(new TextDecoder().decode(preparedA.body)).toBe(
        'name=Alice&name=Smith'
      );
      expect(new TextDecoder().decode(preparedA.body)).not.toContain(
        'csrf_token'
      );
      expect(new TextDecoder().decode(preparedA.body)).not.toContain(
        'csrf-value'
      );
      expect(new TextDecoder().decode(preparedA.body)).not.toContain(
        'idempotency_key'
      );
      expect(new TextDecoder().decode(preparedA.body)).not.toContain(
        'booking-1234'
      );
    }

    const changedRawField = protocolPorts();
    const changedRawPrepared = await guardPublicProtocolRequest(
      guardInput(undefined, {
        request: request(
          {},
          'csrf_token=csrf-value&idempotency_key=booking-1234&name=%41lice&name=Smith'
        )
      }),
      changedRawField.ports
    );
    expect(changedRawPrepared.ok).toBe(true);
    if (changedRawPrepared.ok) {
      expect(new TextDecoder().decode(changedRawPrepared.body)).toBe(
        'name=%41lice&name=Smith'
      );
      expect(new TextDecoder().decode(changedRawPrepared.body)).not.toContain(
        'csrf_token'
      );
      expect(new TextDecoder().decode(changedRawPrepared.body)).not.toContain(
        'idempotency_key'
      );
    }
    expect((stateA.claims[0] as { payloadHash: string }).payloadHash).not.toBe(
      (changedRawField.claims[0] as { payloadHash: string }).payloadHash
    );
  });

  it('parses only an accepted form and records safe completion responses', async () => {
    const state = protocolPorts();
    const prepared = await guardPublicProtocolRequest(
      guardInput(undefined, { idempotencyKey: 'caller-value-must-be-ignored' }),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    await expect(parsePublicProtocolFormBody(prepared)).resolves.toEqual({
      ok: true,
      value: [{ name: 'guests', value: '2' }]
    });
    expect(state.csrfTokens).toEqual(['csrf-value']);
    expect(state.claims[0]).toMatchObject({ key: 'booking-1234' });
    expect(state.auditEvents).toEqual([
      expect.objectContaining({
        protocolId: 'booking.request',
        correlationId: prepared.correlationId,
        outcome: 'accepted',
        facts: expect.objectContaining({ bodyBytes: expect.any(Number) })
      })
    ]);
    expect(JSON.stringify(state.auditEvents)).not.toContain('guests');

    const response = await completePublicProtocolRequest(prepared, {
      ok: false,
      fieldErrors: {
        email: 'invalid_email',
        'bad field': 'This key is not safe.',
        notes: 'x'.repeat(201)
      }
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: 'Some fields need attention.',
        fields: { email: 'invalid_email' }
      }
    });
    expect(state.completed).toHaveLength(1);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('persists only closed machine-code replay envelopes', async () => {
    const state = protocolPorts();
    const prepared = await guardPublicProtocolRequest(
      guardInput(),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const rejected = await completePublicProtocolRequest(prepared, {
      ok: true,
      response: { status: 201, body: { email: 'guest@example.test' } } as never
    });
    expect(rejected.status).toBe(503);
    expect(state.completed).toEqual([]);

    const accepted = await completePublicProtocolRequest(prepared, {
      ok: true,
      response: {
        status: 201,
        body: {
          result: {
            code: 'preferences_saved',
            reference: '123e4567-e89b-42d3-a456-426614174000'
          }
        }
      }
    });
    expect(accepted.status).toBe(201);
    expect(await accepted.json()).toEqual({
      result: {
        code: 'preferences_saved',
        reference: '123e4567-e89b-42d3-a456-426614174000'
      }
    });
    expect(JSON.stringify(state.completed)).not.toContain('guest@example.test');
  });

  it('rejects malformed signed JSON generically before it can acquire a claim', async () => {
    const state = protocolPorts();
    const signed = publicOperation({
      publicProtocol: {
        id: 'stripe.webhook',
        transport: 'signed-webhook',
        origin: 'signature-verified',
        csrf: 'not-applicable',
        abuseProtection: 'required',
        errorDisclosure: 'field-validation-only',
        externalEffects: 'none'
      }
    });
    const prepared = await guardPublicProtocolRequest(
      guardInput(signed, {
        request: request(
          {},
          '{"email":"guest@example.test"',
          'application/json'
        ),
        signature: { verified: true, protocolId: 'stripe.webhook' }
      }),
      state.ports
    );
    expect(prepared.ok).toBe(false);
    if (!prepared.ok) {
      expect(prepared.response.status).toBe(400);
      expect(await prepared.response.json()).toEqual({
        error: {
          code: 'request_rejected',
          message: 'Request could not be processed.'
        }
      });
    }
    expect(state.completed).toEqual([]);
    expect(state.claims).toEqual([]);
    expect(JSON.stringify(state.auditEvents)).not.toContain(
      'guest@example.test'
    );
  });

  it('requires durable handoff proof before reporting a durable public success', async () => {
    const operation = publicOperation({
      publicProtocol: {
        ...browserPolicy,
        externalEffects: 'durable-required',
        errorDisclosure: 'generic'
      }
    });
    const state = protocolPorts(
      {
        kind: 'claimed',
        claimToken: 'claim-1',
        correlationId: 'server-corr-1234'
      },
      false
    );
    const prepared = await guardPublicProtocolRequest(
      guardInput(operation),
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const denied = await completePublicProtocolRequest(prepared, {
      ok: true,
      response: { status: 202, body: { result: { code: 'accepted' } } },
      durableHandoffProof: {
        id: '123e4567-e89b-12d3-a456-426614174000',
        kind: 'booking-email'
      }
    });
    expect(denied.status).toBe(503);
    expect(state.completed).toHaveLength(0);
    expect(state.auditEvents.at(-1)).toMatchObject({
      outcome: 'durable-handoff-unproven'
    });

    const genericState = protocolPorts();
    const genericPrepared = await guardPublicProtocolRequest(
      guardInput(
        publicOperation({
          publicProtocol: {
            ...browserPolicy,
            errorDisclosure: 'generic'
          }
        })
      ),
      genericState.ports
    );
    expect(genericPrepared.ok).toBe(true);
    if (!genericPrepared.ok) return;
    const genericValidation = await completePublicProtocolRequest(
      genericPrepared,
      { ok: false, fieldErrors: { email: 'private validation detail' } }
    );
    expect(await genericValidation.json()).toEqual({
      error: {
        code: 'request_rejected',
        message: 'Request could not be processed.'
      }
    });
  });

  it('permits invocation only through a guard-bound canonical operation', async () => {
    const operation = publicOperation();
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([operation])]
    });
    let handlerCorrelation: string | undefined;
    const registry = createServerOperationRegistry(cms, [
      {
        id: operation.id,
        handler: async (_input, context) => {
          if (context.principal.kind === 'public-protocol') {
            handlerCorrelation = context.principal.correlationId;
          }
          return { ok: true };
        }
      }
    ]);
    await expect(
      registry.invoke(
        operation.id,
        {},
        {
          surface: 'public-protocol',
          principal: {
            kind: 'public-protocol',
            protocolId: 'booking.request',
            correlationId: 'forged-correlation',
            ipAddress: 'ip:hash'
          },
          idempotencyKey: 'booking-1234'
        }
      )
    ).rejects.toMatchObject({
      code: 'operation_forbidden',
      message: 'Operation invocation is not permitted.'
    });
    await expect(
      registry.invoke(
        operation.id,
        {},
        {
          surface: 'public-protocol',
          principal: {
            kind: 'public-protocol',
            protocolId: 'wrong.protocol',
            correlationId: 'forged-correlation',
            ipAddress: 'ip:hash'
          },
          idempotencyKey: 'booking-1234'
        }
      )
    ).rejects.toMatchObject({
      code: 'operation_forbidden',
      message: 'Operation invocation is not permitted.'
    });

    let handlerReceivedAt: string | undefined;
    const state = protocolPorts({
      kind: 'claimed',
      claimToken: 'claim-1',
      correlationId: 'server-corr-1234',
      receivedAt: '2026-08-24T00:00:00.123Z'
    });
    const registryWithTimestamp = createServerOperationRegistry(cms, [
      {
        id: operation.id,
        handler: async (_input, context) => {
          if (context.principal.kind === 'public-protocol') {
            handlerCorrelation = context.principal.correlationId;
          }
          handlerReceivedAt =
            context.surface === 'public-protocol'
              ? context.receivedAt
              : undefined;
          return { ok: true };
        }
      }
    ]);
    const prepared = await guardPublicProtocolRequest(
      {
        ...guardInput(operation),
        registry: registryWithTimestamp,
        operationId: operation.id
      },
      state.ports
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.receivedAt).toBe('2026-08-24T00:00:00.123Z');
    expect(JSON.stringify(state.auditEvents)).not.toContain('receivedAt');
    await expect(
      invokeGuardedPublicProtocolOperation(prepared, { request: 'from-guard' })
    ).resolves.toEqual({ ok: true });
    expect(handlerCorrelation).toBe(prepared.correlationId);
    expect(handlerReceivedAt).toBe(prepared.receivedAt);

    const forgedRegistry = {
      ...registry,
      get: () => ({
        definition: {
          ...operation,
          policy: {
            ...operation.policy,
            dataClassification: 'public',
            automation: 'automatic'
          }
        },
        invoke: async () => ({ bypassed: true })
      })
    } as unknown as typeof registry;
    const rejectedForgedRegistry = await guardPublicProtocolRequest(
      {
        ...guardInput(operation),
        registry: forgedRegistry,
        operationId: operation.id
      },
      protocolPorts().ports
    );
    expect(rejectedForgedRegistry.ok).toBe(false);
    if (!rejectedForgedRegistry.ok) {
      expect(rejectedForgedRegistry.response.status).toBe(403);
    }
  });

  it('ignores caller correlation and rejects malformed idempotency-provider state', async () => {
    const state = protocolPorts();
    const callerCorrelation = await guardPublicProtocolRequest(
      guardInput(undefined, { correlationId: 'guest@example.test' }),
      state.ports
    );
    expect(callerCorrelation.ok).toBe(true);
    if (callerCorrelation.ok) {
      expect(callerCorrelation.correlationId).toBe('server-corr-1234');
      expect(callerCorrelation.correlationId).not.toContain('guest');
    }
    expect(state.claims[0]).not.toHaveProperty('correlationId');
    expect(JSON.stringify(state.auditEvents)).not.toContain(
      'guest@example.test'
    );

    const invalidClaim = protocolPorts({
      kind: 'claimed',
      claimToken: '',
      correlationId: 'server-corr-1234'
    });
    const invalidClaimResult = await guardPublicProtocolRequest(
      guardInput(),
      invalidClaim.ports
    );
    expect(invalidClaimResult.ok).toBe(false);
    if (!invalidClaimResult.ok)
      expect(invalidClaimResult.response.status).toBe(503);

    const malformedTimestamp = protocolPorts({
      kind: 'claimed',
      claimToken: 'claim-1',
      correlationId: 'server-corr-1234',
      receivedAt: '2026-08-24T00:00:00Z'
    });
    const malformedTimestampResult = await guardPublicProtocolRequest(
      guardInput(),
      malformedTimestamp.ports
    );
    expect(malformedTimestampResult.ok).toBe(false);
    if (!malformedTimestampResult.ok)
      expect(malformedTimestampResult.response.status).toBe(503);
  });
});
