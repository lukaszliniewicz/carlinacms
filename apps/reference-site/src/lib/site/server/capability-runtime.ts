import { randomUUID } from 'node:crypto';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution
} from '@carlinacms/core/application-runtime';
import {
  createCapabilityContainer,
  type CapabilityContainer
} from '@carlinacms/sveltekit/server/capabilities';
import {
  siteCapabilityRequirements,
  siteClockCapability,
  siteIdGeneratorCapability,
  type SiteClock,
  type SiteIdGenerator
} from '../capabilities';

export interface SiteCapabilityOverrides {
  readonly clock?: SiteClock;
  readonly idGenerator?: SiteIdGenerator;
}

const productionClock: SiteClock = {
  now: () => new Date()
};

const productionIdGenerator: SiteIdGenerator = {
  generate: () => randomUUID()
};

/** Compose server-only providers without putting values into browser-safe tokens. */
export function createSiteCapabilityContainer(
  overrides: SiteCapabilityOverrides = {}
): CapabilityContainer {
  const container = createCapabilityContainer();
  const clock = overrides.clock ?? productionClock;
  const idGenerator = overrides.idGenerator ?? productionIdGenerator;
  container.register(siteClockCapability, {
    capability: siteClockCapability,
    value: clock
  });
  container.register(siteIdGeneratorCapability, {
    capability: siteIdGeneratorCapability,
    value: idGenerator
  });
  return container;
}

function readinessDetails(container: CapabilityContainer): {
  readonly ready: boolean;
  readonly diagnostics: readonly Record<string, unknown>[];
} {
  const readiness = container.evaluate(siteCapabilityRequirements);
  return {
    ready: readiness.ready,
    diagnostics: readiness.diagnostics.map((diagnostic) => ({
      id: diagnostic.id,
      requestedVersion: diagnostic.requestedVersion,
      required: diagnostic.required,
      status: diagnostic.status,
      ...(diagnostic.availableVersion === undefined
        ? {}
        : { availableVersion: diagnostic.availableVersion })
    }))
  };
}

/** Expose readiness without exposing provider values or implementation details. */
export function createSiteCapabilityHealthRuntime(
  container: CapabilityContainer
): ApplicationModuleRuntime {
  return {
    moduleId: 'site-capabilities',
    async health(): Promise<readonly ModuleHealthContribution[]> {
      const readiness = readinessDetails(container);
      return [
        {
          id: 'site.health.capabilities',
          status: readiness.ready ? 'ok' : 'error',
          summary: readiness.ready
            ? 'Required site capabilities are ready.'
            : 'Required site capabilities are unavailable.',
          details: readiness
        }
      ];
    }
  };
}

export const siteCapabilityContainer = createSiteCapabilityContainer();

export const siteCapabilityHealthRuntime = createSiteCapabilityHealthRuntime(
  siteCapabilityContainer
);
