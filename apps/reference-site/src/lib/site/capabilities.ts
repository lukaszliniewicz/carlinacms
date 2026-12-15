import {
  defineCapability,
  defineCapabilityRequirement,
  type CapabilityRequirement
} from '@carlinacms/core/capabilities';

/** A small installation-owned clock seam for time-dependent infrastructure. */
export interface SiteClock {
  now(): Date;
}

/** A small installation-owned identifier seam for durable records and jobs. */
export interface SiteIdGenerator {
  generate(): string;
}

export const siteClockCapability = defineCapability<SiteClock>({
  id: 'site.clock',
  version: 1,
  description: 'Read the current installation time.'
});

export const siteIdGeneratorCapability = defineCapability<SiteIdGenerator>({
  id: 'site.id-generator',
  version: 1,
  description: 'Generate unique installation identifiers.'
});

export const siteCapabilityRequirements = [
  defineCapabilityRequirement(siteClockCapability),
  defineCapabilityRequirement(siteIdGeneratorCapability)
] as const satisfies readonly CapabilityRequirement[];
