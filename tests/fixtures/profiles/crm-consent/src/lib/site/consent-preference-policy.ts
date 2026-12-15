import type {
  ConsentPreferencePolicy,
  ConsentProviderGateBinding
} from '@carlinacms/module-consent/server/contracts';
import type { ConsentPreferencePresentationPaths } from '@carlinacms/module-consent/server/presentation-readiness';

/**
 * Installation-owned consent policy.
 *
 * The starter deliberately begins necessary-only. Adding an optional purpose
 * is a controller decision: version this object, add the corresponding
 * catalogue/document records and localized messages, and review the public
 * route before enabling it. Every enabled optional purpose requires a real
 * published global-policy path and a version-pinned notice path template for
 * its `noticeDocumentCode` below. The installation route behind that template
 * must render the exact immutable published localization, not a latest-only
 * document route.
 */
export const consentPreferencePolicy: ConsentPreferencePolicy = Object.freeze({
  policyVersion: 'necessary-only-v1',
  publicProtocolId: 'consent.preference.replace',
  optionalPurposes: Object.freeze([])
});

/** The necessary-only starter deliberately loads no optional provider gates. */
export const consentProviderGateBindings = Object.freeze(
  []
) satisfies readonly ConsentProviderGateBinding[];

/**
 * Link destinations are installation-owned. The necessary-only starter has no
 * policy link because it does not pretend a route exists. Before enabling any
 * optional purpose, configure a real global policy and, for every purpose
 * notice, the `consentNoticePathTemplate` this profile's notice route serves.
 */
export const consentPreferencePresentation: ConsentPreferencePresentationPaths =
  Object.freeze({
    globalPolicyPath: null,
    noticePathTemplates: Object.freeze({})
  });
