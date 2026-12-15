import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { CapabilityContract } from '@carlinacms/core/capabilities';
import type {
  CompositionEnvironment,
  ContributionConfigureContext,
  SiteContribution
} from '../composition';

/** One contribution's configuration failure, without key material. */
export interface ConfigurationIssue {
  readonly contribution: string;
  readonly message: string;
}

export interface ConfigurationOutcome {
  readonly issues: readonly ConfigurationIssue[];
  /** Undefined when every contribution configured successfully. */
  readonly error: Error | undefined;
  readonly values: ReadonlyMap<string, unknown>;
}

interface RecordedClaim {
  readonly domain: string;
  readonly contribution: string;
  readonly keys: readonly Uint8Array[];
}

const keyDomainPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function sharesKeyMaterial(
  left: readonly Uint8Array[],
  right: readonly Uint8Array[]
): boolean {
  return left.some((leftKey) =>
    right.some((rightKey) => sameBytes(leftKey, rightKey))
  );
}

/**
 * Reads every contribution's configuration once, in list order. A failure is
 * recorded rather than thrown, so readiness can report it without recursing.
 * `provides` answers from the providers the composition collected, so an
 * optional requirement can be checked before any contribution binds.
 */
export function readSiteConfiguration(
  contributions: readonly SiteContribution<unknown, unknown>[],
  site: SiteDefinition,
  environment: () => CompositionEnvironment,
  provides: (capability: CapabilityContract) => boolean
): ConfigurationOutcome {
  const environmentValues = environment();
  const values = new Map<string, unknown>();
  const issues: ConfigurationIssue[] = [];
  const claims: RecordedClaim[] = [];
  const claimedDomains = new Map<string, string>();

  for (const contribution of contributions) {
    const configure = contribution.configure;
    if (!configure) {
      values.set(contribution.id, undefined);
      continue;
    }

    const localClaims: { domain: string; keys: Uint8Array[] }[] = [];
    const claimKeys = (domain: string, keys: readonly Uint8Array[]): void => {
      if (typeof domain !== 'string' || !keyDomainPattern.test(domain)) {
        throw new Error(`Key domain "${String(domain)}" is invalid.`);
      }
      if (
        !Array.isArray(keys) ||
        keys.length === 0 ||
        keys.some((key) => !(key instanceof Uint8Array))
      ) {
        throw new Error(`Key domain "${domain}" needs at least one key.`);
      }
      const existing = claimedDomains.get(domain);
      if (existing !== undefined) {
        throw new Error(
          `Key domain "${domain}" is already claimed by "${existing}".`
        );
      }
      claimedDomains.set(domain, contribution.id);
      // Copy now so later mutation of the caller's buffers cannot alter a claim.
      localClaims.push({
        domain,
        keys: keys.map((key) => new Uint8Array(key))
      });
    };

    const provided = (capability: CapabilityContract): boolean => {
      const declared = (contribution.requires ?? []).some(
        (requirement) =>
          requirement.capability.id === capability.id &&
          requirement.capability.version === capability.version
      );
      if (!declared) {
        throw new Error(
          `Contribution "${contribution.id}" asks about capability "${capability.id}", which it does not require.`
        );
      }
      return provides(capability);
    };

    const context: ContributionConfigureContext = Object.freeze({
      environment: environmentValues,
      site,
      claimKeys,
      provided
    });

    try {
      values.set(contribution.id, configure(context));
      for (const claim of localClaims) {
        claims.push({
          domain: claim.domain,
          contribution: contribution.id,
          keys: claim.keys
        });
      }
    } catch (error) {
      for (const claim of localClaims) claimedDomains.delete(claim.domain);
      issues.push(
        Object.freeze({
          contribution: contribution.id,
          message: failureMessage(error)
        })
      );
    }
  }

  for (let earlierIndex = 0; earlierIndex < claims.length; earlierIndex += 1) {
    for (
      let laterIndex = earlierIndex + 1;
      laterIndex < claims.length;
      laterIndex += 1
    ) {
      const earlier = claims[earlierIndex];
      const later = claims[laterIndex];
      if (earlier.domain === later.domain) continue;
      if (!sharesKeyMaterial(earlier.keys, later.keys)) continue;
      issues.push(
        Object.freeze({
          contribution: later.contribution,
          message: `Key material of "${later.domain}" ("${later.contribution}") repeats key material of "${earlier.domain}" ("${earlier.contribution}"); every key domain needs its own keys.`
        })
      );
    }
  }
  // Key bytes are only needed for the comparison above.
  claims.length = 0;

  if (issues.length > 0) {
    const error = new Error(
      'Site configuration failed:\n' +
        issues
          .map((issue) => '- "' + issue.contribution + '": ' + issue.message)
          .join('\n')
    );
    return Object.freeze({
      issues: Object.freeze(issues),
      error,
      values: new Map<string, unknown>()
    });
  }

  return Object.freeze({
    issues: Object.freeze(issues),
    error: undefined,
    values
  });
}
