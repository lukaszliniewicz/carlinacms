import { describe, expect, it, vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { paymentsCmsModule } from '@carlinacms/module-payments/definition';
import {
  createPaymentsOperationRegistrations,
  type PaymentsOperationDependencies
} from '@carlinacms/module-payments/server/operations';
import {
  createServerOperationRegistry,
  operationContextFromEditor,
  type OperationContext
} from '@carlinacms/sveltekit/server/operations';

const id = '11111111-1111-4111-8111-111111111111';
const adminContext = operationContextFromEditor(
  { user: { id: 'admin-1' }, isAdmin: true },
  '127.0.0.1'
);

function dependencies() {
  const result = {
    ok: true,
    status: 200,
    data: { sentinel: true },
    replayed: false
  };
  const service = {
    createObligation: vi.fn(async () => result),
    cancelObligation: vi.fn(async () => result),
    beginCollection: vi.fn(async () => result),
    requestRefund: vi.fn(async () => result),
    recordDispute: vi.fn(async () => result)
  } as unknown as PaymentsOperationDependencies['service'];
  const repository = {
    findObligation: vi.fn(async () => ({ id }))
  } as unknown as PaymentsOperationDependencies['repository'];
  return { service, repository, result };
}

function inputs() {
  return {
    cancel: {
      obligationId: id,
      ownerReference: 'owner-1',
      lockVersion: 1,
      requestId: 'cancel-1',
      correlationId: 'correlation-1'
    },
    create: {
      ownerReference: 'owner-1',
      kind: 'deposit',
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'request-1',
      correlationId: 'correlation-1'
    },
    begin: {
      obligationId: id,
      providerKey: 'provider',
      idempotencyKey: 'attempt-1',
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'request-1',
      correlationId: 'correlation-1'
    },
    refund: {
      settlementId: id,
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'request-1',
      correlationId: 'correlation-1'
    },
    dispute: {
      settlementId: id,
      providerKey: 'provider',
      providerDisputeReference: 'dispute-1',
      state: 'open',
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'request-1',
      correlationId: 'correlation-1'
    }
  } as const;
}

describe('Payments operation registrations', () => {
  it('declares administrator operations for staff and API with a version lock only for cancellation', () => {
    const operations = paymentsCmsModule.operations;
    expect(operations.map((operation) => operation.id)).toEqual([
      'payments.obligation.read',
      'payments.obligation.create',
      'payments.collection-attempt.begin',
      'payments.refund.request',
      'payments.dispute.record',
      'payments.obligation.cancel'
    ]);
    expect(
      operations.every((operation) =>
        operation.policy?.audiences.includes('staff')
      )
    ).toBe(true);
    expect(
      operations.every(
        (operation) =>
          operation.policy?.audiences.length === 2 &&
          operation.policy.audiences.includes('api')
      )
    ).toBe(true);
    expect(
      operations.every((operation) => operation.policy?.role === 'admin')
    ).toBe(true);
    expect(
      Object.fromEntries(
        operations.map((operation) => [operation.id, operation.policy?.scopes])
      )
    ).toEqual({
      'payments.obligation.read': ['payments:read'],
      'payments.obligation.create': ['payments:write'],
      'payments.collection-attempt.begin': ['payments:write'],
      'payments.refund.request': ['payments:refund'],
      'payments.dispute.record': ['payments:write'],
      'payments.obligation.cancel': ['payments:write']
    });
    expect(
      Object.fromEntries(
        operations.map((operation) => [
          operation.id,
          operation.policy?.automation
        ])
      )
    ).toEqual({
      'payments.obligation.read': 'automatic',
      'payments.obligation.create': 'automatic',
      'payments.collection-attempt.begin': 'automatic',
      'payments.refund.request': 'human-confirmed',
      'payments.dispute.record': 'automatic',
      'payments.obligation.cancel': 'automatic'
    });
    const refund = operations.find(
      (operation) => operation.id === 'payments.refund.request'
    );
    expect(refund?.policy?.attestation).toBe('operator');
    expect(refund?.policy?.automationReason).toMatch(/does not move money/u);
    expect(
      operations
        .filter((operation) => operation.policy?.optimisticLock)
        .map((operation) => operation.id)
    ).toEqual(['payments.obligation.cancel']);
    expect(operations.map((operation) => operation.adapters)).toEqual(
      operations.map((operation) => ({
        ui: { actions: [`admin.${operation.id}`] },
        mcp: {
          name: operation.id.replace(/[.-]/gu, '_'),
          title: operation.description
        },
        omitted: { rest: expect.any(String) }
      }))
    );
    expect(
      operations.every(
        (operation) => (operation.adapters?.omitted?.rest?.length ?? 0) > 0
      )
    ).toBe(true);
    expect(
      operations.some((operation) =>
        /provider|reconcil|attach|webhook|public/iu.test(operation.id)
      )
    ).toBe(false);
  });

  it('delegates all six handlers with the raw input and a minimal staff actor', async () => {
    const { service, repository, result } = dependencies();
    const registrations = createPaymentsOperationRegistrations({
      service,
      repository
    });
    const value = inputs();

    await expect(
      registrations[0]!.handler({ obligationId: id }, adminContext)
    ).resolves.toEqual({
      ok: true,
      status: 200,
      data: { id },
      replayed: false
    });
    await expect(
      registrations[1]!.handler(value.create, adminContext)
    ).resolves.toBe(result);
    await expect(
      registrations[2]!.handler(value.begin, adminContext)
    ).resolves.toBe(result);
    await expect(
      registrations[3]!.handler(value.refund, adminContext)
    ).resolves.toBe(result);
    await expect(
      registrations[4]!.handler(value.dispute, adminContext)
    ).resolves.toBe(result);

    await expect(
      registrations[5]!.handler(value.cancel, adminContext)
    ).resolves.toBe(result);
    expect(service.cancelObligation).toHaveBeenCalledWith(value.cancel, {
      surface: 'admin',
      actorId: 'admin-1'
    });
    expect(repository.findObligation).toHaveBeenCalledWith(id);
    expect(service.createObligation).toHaveBeenCalledWith(value.create, {
      surface: 'admin',
      actorId: 'admin-1'
    });
    expect(service.beginCollection).toHaveBeenCalledWith(value.begin, {
      surface: 'admin',
      actorId: 'admin-1'
    });
    expect(service.requestRefund).toHaveBeenCalledWith(value.refund, {
      surface: 'admin',
      actorId: 'admin-1'
    });
    expect(service.recordDispute).toHaveBeenCalledWith(value.dispute, {
      surface: 'admin',
      actorId: 'admin-1'
    });
  });

  it('accepts an administrator API principal on the MCP surface and records its surface', async () => {
    const { service, repository, result } = dependencies();
    const registrations = createPaymentsOperationRegistrations({
      service,
      repository
    });
    const mcpContext: OperationContext = {
      surface: 'mcp',
      principal: {
        kind: 'api',
        userId: 'api-admin-1',
        isAdmin: true,
        canPublish: true,
        scopes: ['payments:write', 'payments:refund'],
        credentialId: 'credential-1',
        ipAddress: '127.0.0.1'
      }
    };
    const value = inputs();
    await expect(
      registrations[3]!.handler(value.refund, mcpContext)
    ).resolves.toBe(result);
    expect(service.requestRefund).toHaveBeenCalledWith(value.refund, {
      surface: 'mcp',
      actorId: 'api-admin-1',
      credentialId: 'credential-1'
    });

    const nonAdminContext: OperationContext = {
      surface: 'mcp',
      principal: {
        ...mcpContext.principal,
        isAdmin: false,
        canPublish: false,
        userId: 'api-editor-1'
      }
    };
    await expect(
      registrations[3]!.handler(value.refund, nonAdminContext)
    ).rejects.toThrow(
      'Payments administration requires an authenticated administrator.'
    );
    expect(service.requestRefund).toHaveBeenCalledTimes(1);
  });

  it('keeps older service adapters compatible and cancellation unavailable', async () => {
    const { service, repository } = dependencies();
    const { cancelObligation: _cancel, ...legacyService } = service;
    const registrations = createPaymentsOperationRegistrations({
      service: legacyService,
      repository
    });
    const cancellation = registrations.find(
      (entry) => entry.id === 'payments.obligation.cancel'
    );
    expect(cancellation).toBeDefined();
    await expect(
      cancellation!.handler(inputs().cancel, adminContext)
    ).resolves.toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    const editor = operationContextFromEditor(
      { user: { id: 'editor-1' }, isAdmin: false },
      '127.0.0.1'
    );
    await expect(
      cancellation!.handler(inputs().cancel, editor)
    ).rejects.toThrow();
  });

  it('rejects malformed or non-administrator contexts before any dependency call', async () => {
    const { service, repository } = dependencies();
    const registrations = createPaymentsOperationRegistrations({
      service,
      repository
    });
    const value = inputs();
    const contexts: OperationContext[] = [
      operationContextFromEditor(
        { user: { id: 'editor-1' }, isAdmin: false },
        '127.0.0.1'
      ),
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '127.0.0.1',
        'frontend'
      ),
      null as unknown as OperationContext,
      {} as OperationContext
    ];

    for (const context of contexts) {
      await expect(
        registrations[0]!.handler({ obligationId: id }, context)
      ).rejects.toThrow();
      await expect(
        registrations[1]!.handler(value.create, context)
      ).rejects.toThrow();
      await expect(
        registrations[2]!.handler(value.begin, context)
      ).rejects.toThrow();
      await expect(
        registrations[3]!.handler(value.refund, context)
      ).rejects.toThrow();
      await expect(
        registrations[4]!.handler(value.dispute, context)
      ).rejects.toThrow();
      await expect(
        registrations[5]!.handler(value.cancel, context)
      ).rejects.toThrow();
    }

    expect(repository.findObligation).not.toHaveBeenCalled();
    expect(service.createObligation).not.toHaveBeenCalled();
    expect(service.cancelObligation).not.toHaveBeenCalled();
    expect(service.beginCollection).not.toHaveBeenCalled();
    expect(service.requestRefund).not.toHaveBeenCalled();
    expect(service.recordDispute).not.toHaveBeenCalled();
  });

  it('does not require a fictitious lockVersion for an admin command invocation', async () => {
    const { service, repository, result } = dependencies();
    const cmsRegistry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, paymentsCmsModule]
    });
    const registry = createServerOperationRegistry(cmsRegistry, [
      ...cmsRegistry.operations
        .filter((operation) => operation.moduleId !== 'payments')
        .map((operation) => ({
          id: operation.id,
          handler: async () => ({ ok: true })
        })),
      ...createPaymentsOperationRegistrations({ service, repository })
    ]);

    await expect(
      registry.invoke(
        'payments.obligation.create',
        inputs().create,
        adminContext
      )
    ).resolves.toBe(result);
    expect(service.createObligation).toHaveBeenCalledTimes(1);
    await expect(
      registry.invoke(
        'payments.obligation.cancel',
        inputs().cancel,
        adminContext
      )
    ).resolves.toBe(result);
    expect(service.cancelObligation).toHaveBeenCalledTimes(1);
  });
});
