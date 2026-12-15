import { createHash } from 'node:crypto';
import type {
  DataSubjectIdentityRequest,
  DataSubjectIdentityResolution,
  DataSubjectIdentityResolutionResult
} from '@carlinacms/core/private-domain-capabilities';
import type { CrmDatabase } from './database';

/** Server-only repository boundary for the CRM identity-family participant. */
export interface CrmIdentityFamilyRepository {
  resolveIdentityFamily(
    request: DataSubjectIdentityRequest
  ): Promise<DataSubjectIdentityResolutionResult>;
}

export interface CrmIdentityFamilyRepositoryOptions {
  readonly database: CrmDatabase;
}

export interface CrmIdentityProviderOptions {
  readonly database: CrmDatabase;
}

/**
 * Stable, non-PII commitment for one complete identity-family projection.
 * Domain separation prevents this digest from being confused with any other
 * CRM hash, while the sorted member list makes ordering irrelevant to the
 * commitment's input.
 */
export function computeCrmIdentityFamilyCommitment(
  value: Pick<
    DataSubjectIdentityResolution,
    | 'canonicalSubjectId'
    | 'canonicalState'
    | 'canonicalVersion'
    | 'memberSubjectIds'
  >
): string {
  const serialized = [
    'carlinacms:data-subject-family:v1',
    value.canonicalSubjectId,
    value.canonicalState,
    String(value.canonicalVersion),
    [...value.memberSubjectIds].sort().join('\u0000')
  ].join('\u0000');
  return createHash('sha256').update(serialized).digest('hex');
}
