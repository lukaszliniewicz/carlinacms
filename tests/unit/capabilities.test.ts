import { describe, expect, it } from 'vitest';
import {
  defineCapability,
  defineCapabilityRequirement,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import {
  createCapabilityContainer,
  type CapabilityProvider
} from '@carlinacms/sveltekit/server/capabilities';

interface DirectoryContract {
  find(id: string): string | undefined;
}

const directory = defineCapability<DirectoryContract>({
  id: 'crm.party-directory',
  version: 1,
  description: 'Read and resolve CRM party records.'
});

const newerDirectory = defineCapability<DirectoryContract>({
  id: 'crm.party-directory',
  version: 2,
  description: 'Read and resolve CRM party records.'
});

const notifications = defineCapability({
  id: 'notifications.send',
  version: 1,
  description: 'Send a rendered notification.'
});

const directoryProvider: CapabilityProvider<DirectoryContract> = {
  capability: directory,
  value: { find: (id) => (id === 'party-1' ? 'Party 1' : undefined) }
};

describe('capability contracts and container', () => {
  it('validates definitions and preserves typed runtime identity', () => {
    expect(Object.isFrozen(directory)).toBe(true);
    expect(directory.id).toBe('crm.party-directory');
    expect(directory.version).toBe(1);
    expect(directory.description).toContain('CRM');

    expect(() =>
      defineCapability({
        id: 'CRM.party-directory',
        version: 1,
        description: 'Invalid identifier.'
      })
    ).toThrow('lowercase');
    expect(() =>
      defineCapability({
        id: 'crm.invalid-version',
        version: 0,
        description: 'Invalid version.'
      })
    ).toThrow('positive integer');
    expect(() =>
      defineCapability({
        id: 'crm.invalid-description',
        version: 1,
        description: '   '
      })
    ).toThrow('human-readable description');

    const sameToken = directory as CapabilityContract<DirectoryContract>;
    expect(sameToken).toBe(directory);
    expect(directoryProvider.capability).toBe(directory);
    expect(sameToken.id).toBe(directory.id);
  });

  it('registers, looks up, and resolves one provider by exact token version', () => {
    const container = createCapabilityContainer();
    container.register(directory, directoryProvider);

    expect(container.get(directory)?.find('party-1')).toBe('Party 1');
    expect(container.resolve(directory).find('missing')).toBeUndefined();
    expect(container.get(notifications)).toBeUndefined();
    expect(() => container.resolve(notifications)).toThrow('not registered');
    expect(() => container.resolve(newerDirectory)).toThrow(
      'requires contract version 2'
    );
    expect(Object.isFrozen(container)).toBe(true);
  });

  it('rejects duplicate registration and provider token mismatches', () => {
    const container = createCapabilityContainer();
    container.register(directory, directoryProvider);
    expect(() => container.register(directory, directoryProvider)).toThrow(
      'Duplicate capability provider ID'
    );

    const mismatch = createCapabilityContainer();
    expect(() =>
      mismatch.register(directory, {
        capability: newerDirectory,
        value: { find: () => undefined }
      })
    ).toThrow('provider token mismatch');
  });

  it('snapshots runtime tokens so later mutation cannot change compatibility', () => {
    const mutableDefinition = {
      id: 'crm.mutable-directory',
      version: 1,
      description: 'A runtime-forged mutable token.'
    };
    const mutable = mutableDefinition as CapabilityContract<DirectoryContract>;
    const container = createCapabilityContainer();
    container.register(mutable, {
      capability: mutable,
      value: directoryProvider.value
    });
    const requirement = defineCapabilityRequirement(mutable);

    mutableDefinition.version = 2;
    expect(requirement.capability.version).toBe(1);
    expect(
      container
        .resolve(
          defineCapability<DirectoryContract>({
            id: 'crm.mutable-directory',
            version: 1,
            description: 'The original contract.'
          })
        )
        .find('party-1')
    ).toBe('Party 1');
    expect(() =>
      container.resolve(
        defineCapability<DirectoryContract>({
          id: 'crm.mutable-directory',
          version: 2,
          description: 'A different contract.'
        })
      )
    ).toThrow('requires contract version 2');
  });

  it('reports required and optional missing or incompatible requirements deterministically', () => {
    const container = createCapabilityContainer();
    container.register(directory, directoryProvider);

    const requirements = [
      defineCapabilityRequirement(notifications, false),
      defineCapabilityRequirement(newerDirectory),
      defineCapabilityRequirement(directory)
    ];
    const readiness = container.evaluate(requirements);

    expect(readiness.ready).toBe(false);
    expect(
      readiness.diagnostics.map(({ id, status, required }) => ({
        id,
        status,
        required
      }))
    ).toEqual([
      { id: 'crm.party-directory', status: 'incompatible', required: true },
      { id: 'notifications.send', status: 'missing', required: false }
    ]);
    expect(container.evaluate([...requirements].reverse()).diagnostics).toEqual(
      readiness.diagnostics
    );
    expect(readiness.missing).toHaveLength(1);
    expect(readiness.incompatible).toHaveLength(1);
    expect(Object.isFrozen(readiness)).toBe(true);
    expect(Object.isFrozen(readiness.diagnostics)).toBe(true);

    const optionalOnly = createCapabilityContainer().evaluate([
      defineCapabilityRequirement(notifications, false)
    ]);
    expect(optionalOnly.ready).toBe(true);
    expect(optionalOnly.missing[0]).toMatchObject({
      id: notifications.id,
      required: false,
      status: 'missing'
    });
  });
});
