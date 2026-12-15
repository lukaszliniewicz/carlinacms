export interface CmsAuthVersionedSecret {
  readonly version: number;
  readonly value: string;
}

export type CmsAuthEncryptionKey =
  | string
  | {
      readonly keys: Map<number, string>;
      readonly currentVersion: number;
      readonly legacySecret?: string;
    };

export interface CmsAuthSecretConfiguration {
  readonly currentSecret: string;
  readonly legacySecret?: string;
  readonly versionedSecrets?: readonly CmsAuthVersionedSecret[];
  readonly encryptionKey: CmsAuthEncryptionKey;
}

const MINIMUM_SECRET_LENGTH = 32;

function requireStrongSecret(value: string, label: string) {
  if (value.length < MINIMUM_SECRET_LENGTH) {
    throw new Error(`${label} must contain at least 32 characters`);
  }
}

function parseVersionedSecrets(value: string) {
  const entries = value.split(',').map((entry) => entry.trim());
  if (!entries.length || entries.some((entry) => !entry)) {
    throw new Error(
      'BETTER_AUTH_SECRETS must contain comma-separated <version>:<secret> entries'
    );
  }

  const seen = new Set<number>();
  return entries.map((entry) => {
    const separator = entry.indexOf(':');
    if (separator < 1) {
      throw new Error(
        'BETTER_AUTH_SECRETS entries must use <version>:<secret>'
      );
    }
    const versionText = entry.slice(0, separator);
    const version = Number(versionText);
    const secret = entry.slice(separator + 1).trim();
    if (
      !Number.isInteger(version) ||
      version < 0 ||
      String(version) !== versionText
    ) {
      throw new Error(
        'BETTER_AUTH_SECRETS versions must be unique non-negative integers'
      );
    }
    if (seen.has(version)) {
      throw new Error(
        'BETTER_AUTH_SECRETS versions must be unique non-negative integers'
      );
    }
    seen.add(version);
    requireStrongSecret(secret, `BETTER_AUTH_SECRETS version ${version}`);
    return { version, value: secret };
  });
}

export function resolveCmsAuthSecretConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
  developmentFallback?: string
): CmsAuthSecretConfiguration {
  const legacySecret =
    environment.BETTER_AUTH_SECRET?.trim() || developmentFallback;
  if (legacySecret) {
    requireStrongSecret(legacySecret, 'BETTER_AUTH_SECRET');
  }

  const configuredVersionedSecrets = environment.BETTER_AUTH_SECRETS?.trim();
  if (configuredVersionedSecrets) {
    const versionedSecrets = parseVersionedSecrets(configuredVersionedSecrets);
    const keys = new Map(
      versionedSecrets.map(({ version, value }) => [version, value])
    );
    return {
      currentSecret: versionedSecrets[0].value,
      legacySecret,
      versionedSecrets,
      encryptionKey: {
        keys,
        currentVersion: versionedSecrets[0].version,
        ...(legacySecret ? { legacySecret } : {})
      }
    };
  }

  if (!legacySecret) {
    throw new Error('BETTER_AUTH_SECRET or BETTER_AUTH_SECRETS is required');
  }
  return {
    currentSecret: legacySecret,
    legacySecret,
    encryptionKey: legacySecret
  };
}
