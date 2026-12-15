import { randomUUID } from 'node:crypto';
import type {
  ApplicationModuleRuntime,
  ModuleHealthContribution
} from '@carlinacms/core/application-runtime';
import type { CapabilityReadinessDiagnostic } from '@carlinacms/core/capabilities';
import {
  createCapabilityContainer,
  type CapabilityContainer
} from '@carlinacms/sveltekit/server/capabilities';
import type { SiteComposition } from '@carlinacms/sveltekit/server/composition';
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

function diagnosticDetails(
  diagnostic: CapabilityReadinessDiagnostic
): Record<string, unknown> {
  return {
    id: diagnostic.id,
    requestedVersion: diagnostic.requestedVersion,
    required: diagnostic.required,
    status: diagnostic.status,
    ...(diagnostic.availableVersion === undefined
      ? {}
      : { availableVersion: diagnostic.availableVersion })
  };
}

function readinessDetails(container: CapabilityContainer): {
  readonly ready: boolean;
  readonly diagnostics: readonly Record<string, unknown>[];
} {
  const readiness = container.evaluate(siteCapabilityRequirements);
  return {
    ready: readiness.ready,
    diagnostics: readiness.diagnostics.map(diagnosticDetails)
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

/**
 * Report whether the selected contributions are configured and their required
 * capabilities provided. Contributions' configuration messages name the
 * setting at fault rather than its value; this detail reaches administrators
 * only, and the public readiness endpoint stays terse.
 */
export function createSiteCompositionHealthRuntime(
  composition: Pick<SiteComposition, 'readiness'>
): ApplicationModuleRuntime {
  return {
    moduleId: 'site-composition',
    async health(): Promise<readonly ModuleHealthContribution[]> {
      const readiness = composition.readiness();
      return [
        {
          id: 'site.health.composition',
          status: readiness.ready ? 'ok' : 'error',
          summary: readiness.ready
            ? 'The selected contributions are configured and ready.'
            : 'A selected contribution is misconfigured or misses a capability.',
          details: {
            ready: readiness.ready,
            diagnostics:
              readiness.capabilities.diagnostics.map(diagnosticDetails),
            configuration: readiness.configuration.map((issue) => ({
              contribution: issue.contribution,
              message: issue.message
            }))
          }
        }
      ];
    }
  };
}

export const siteCapabilityContainer = createSiteCapabilityContainer();

export const siteCapabilityHealthRuntime = createSiteCapabilityHealthRuntime(
  siteCapabilityContainer
);
