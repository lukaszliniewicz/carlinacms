import {
  defineContribution,
  provide,
  type CompositionEnvironment,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import {
  publicProtocolAbuseProofCapability,
  publicProtocolAbuseProofProtocolCollection,
  type PublicProtocolAbuseProofProvider
} from '@carlinacms/sveltekit/server/operations/abuse-proof';
import { altchaCmsModule } from './definition';
import {
  altchaChallengeResponse,
  createDatabaseBackedAltchaIntegration,
  type AltchaDatabase,
  type AltchaIntegration,
  type AltchaProtocolPolicy
} from './server';

const MASTER_SECRET_MINIMUM_BYTES = 32;
const MASTER_SECRET_MAXIMUM_BYTES = 512;
// eslint-disable-next-line no-control-regex -- Deliberate secret byte grammar; reviewed in docs/static-debt-exceptions.md.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/u;

/**
 * The proof-of-work policy Booking's guest form used before this contribution:
 * light enough for a guest form on a phone.
 */
export const ALTCHA_DEFAULT_CONTRIBUTION_POLICY: AltchaProtocolPolicy =
  Object.freeze({
    cost: 1_000,
    counterMinimum: 1_000,
    counterMaximum: 3_000,
    ttlSeconds: 20 * 60
  });

export interface AltchaContributionOptions {
  /** One policy for every registered protocol; defaults to the light policy. */
  readonly policy?: AltchaProtocolPolicy;
}

export interface AltchaServices {
  readonly provider: PublicProtocolAbuseProofProvider;
}

/** What configure hands to bind. */
interface AltchaConfiguration {
  readonly masterSecret: string;
}

/**
 * Read the master secret exactly as the public abuse-proof configuration
 * requires it: one bounded UTF-8 value without C0 or DEL bytes.
 */
function readMasterSecret(environment: CompositionEnvironment): string {
  const value = environment.ALTCHA_MASTER_SECRET;
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim() !== value ||
    CONTROL_CHARACTER.test(value)
  ) {
    throw new Error(
      'ALTCHA configuration is invalid: ALTCHA_MASTER_SECRET must be configured.'
    );
  }
  const bytes = Buffer.byteLength(value, 'utf8');
  if (
    bytes < MASTER_SECRET_MINIMUM_BYTES ||
    bytes > MASTER_SECRET_MAXIMUM_BYTES
  ) {
    throw new Error(
      'ALTCHA configuration is invalid: ALTCHA_MASTER_SECRET must be 32 to 512 bytes.'
    );
  }
  return value;
}

/**
 * The self-hosted ALTCHA integration: one abuse-proof challenge issuer and
 * verifier for every public protocol another contribution registers.
 */
export function altchaContribution(
  options?: AltchaContributionOptions
): SiteContribution<AltchaConfiguration, AltchaServices> {
  return defineContribution<AltchaConfiguration, AltchaServices>({
    id: '@carlinacms/integration-altcha',
    moduleId: altchaCmsModule.id,
    provides: [publicProtocolAbuseProofCapability],
    collects: [publicProtocolAbuseProofProtocolCollection],
    configure: (context) => {
      const masterSecret = readMasterSecret(context.environment);
      context.claimKeys?.('altcha.master-secret', [
        Buffer.from(masterSecret, 'utf8')
      ]);
      return Object.freeze({ masterSecret });
    },
    bind: (context) => {
      const policy = options?.policy ?? ALTCHA_DEFAULT_CONTRIBUTION_POLICY;
      // A null-prototype record keeps every registered id an own key.
      const protocols: Record<string, AltchaProtocolPolicy> = Object.create(
        null
      ) as Record<string, AltchaProtocolPolicy>;
      for (const entry of context.collect(
        publicProtocolAbuseProofProtocolCollection
      )) {
        if (Object.hasOwn(protocols, entry.protocolId)) {
          throw new Error(
            `ALTCHA has a duplicate abuse-proof protocol: ${entry.protocolId}.`
          );
        }
        protocols[entry.protocolId] = policy;
      }
      if (Object.keys(protocols).length === 0) {
        throw new Error(
          'ALTCHA is listed, but no contribution registers a protocol that requires an abuse proof.'
        );
      }
      const integration: AltchaIntegration =
        createDatabaseBackedAltchaIntegration({
          database: context.database<AltchaDatabase>(),
          masterSecret: context.configuration.masterSecret,
          protocols
        });
      const issueChallenge: PublicProtocolAbuseProofProvider['issueChallenge'] =
        async (input) =>
          altchaChallengeResponse(await integration.issueChallenge(input));
      const verifyProof: PublicProtocolAbuseProofProvider['verifyProof'] = (
        input
      ) => integration.abuseProof.verify(input);
      const provider: PublicProtocolAbuseProofProvider = Object.freeze({
        issueChallenge,
        verifyProof
      });
      return {
        services: Object.freeze({ provider }),
        ports: [provide(publicProtocolAbuseProofCapability, provider)]
      };
    }
  });
}
