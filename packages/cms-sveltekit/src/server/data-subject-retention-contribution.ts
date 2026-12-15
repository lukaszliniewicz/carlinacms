import { defineCapabilityRequirement } from '@carlinacms/core/capabilities';
import {
  dataSubjectIdentityCapability,
  dataSubjectRetentionCapability,
  dataSubjectRetentionParticipantCollection,
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectRetentionCoordinatorV2
} from '@carlinacms/core/private-domain-capabilities';
import {
  defineContribution,
  provide,
  type SiteContribution
} from './composition';
import { createDataSubjectRetentionCoordinatorV2 } from './data-subject-retention';

export interface DataSubjectRetentionServices {
  readonly coordinator: DataSubjectRetentionCoordinatorV2;
}

/**
 * The engine-owned retention coordinator. It collects every registered
 * participant and requires the identity capability, which the private CRM
 * module provides.
 */
export function dataSubjectRetentionContribution(): SiteContribution<
  undefined,
  DataSubjectRetentionServices
> {
  return defineContribution({
    id: '@carlinacms/sveltekit/data-subject-retention',
    provides: [dataSubjectRetentionCapability],
    collects: [dataSubjectRetentionParticipantCollection],
    requires: [defineCapabilityRequirement(dataSubjectIdentityCapability)],
    bind: (context) => {
      const coordinator = createDataSubjectRetentionCoordinatorV2({
        identityResolver: context.port(dataSubjectIdentityCapability),
        composition: normalizeDataSubjectRetentionCompositionV2(
          context.collect(dataSubjectRetentionParticipantCollection)
        )
      });
      return {
        services: Object.freeze({ coordinator }),
        ports: [provide(dataSubjectRetentionCapability, coordinator)]
      };
    }
  });
}
