import {
  defineCapability,
  defineCapabilityCollection
} from '@carlinacms/core/capabilities';
import type { PublicProtocolGuardPorts } from './public-protocol';

/** A public protocol whose browser-form policy requires an abuse proof. */
export interface PublicProtocolAbuseProofProtocol {
  readonly protocolId: string;
}

/** One browser request for a challenge in a server-selected partition. */
export interface PublicProtocolAbuseChallengeInput {
  readonly protocolId: string;
  readonly partition: string;
}

/**
 * Provider-neutral abuse proof for public protocols.
 *
 * `issueChallenge` returns the challenge as a no-store JSON response for the
 * browser widget and rejects a protocol nobody registered; `verifyProof` is
 * what the public protocol guard calls.
 */
export interface PublicProtocolAbuseProofProvider {
  readonly issueChallenge: (
    input: PublicProtocolAbuseChallengeInput
  ) => Promise<Response>;
  readonly verifyProof: NonNullable<
    PublicProtocolGuardPorts['abuseProof']
  >['verify'];
}

/** Issue abuse-proof challenges and verify proofs for public protocols. */
export const publicProtocolAbuseProofCapability =
  defineCapability<PublicProtocolAbuseProofProvider>({
    id: 'engine.public-protocol-abuse-proof',
    version: 1,
    description:
      'Issue abuse-proof challenges and verify proofs for public protocols.'
  });

/** Register the public protocols that require an abuse proof. */
export const publicProtocolAbuseProofProtocolCollection =
  defineCapabilityCollection<PublicProtocolAbuseProofProtocol>({
    id: 'engine.public-protocol-abuse-proof-protocols',
    version: 1,
    description: 'Register the public protocols that require an abuse proof.'
  });
