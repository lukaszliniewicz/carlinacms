import { desc } from 'drizzle-orm';
import { symmetricDecrypt } from 'better-auth/crypto';
import { db } from '@carlinacms/sveltekit/server/db';
import { jwks } from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { resolveCmsAuthSecretConfiguration } from '@carlinacms/sveltekit/server/auth-secrets';

export type CmsAuthSigningReadinessCode =
  | 'database-not-configured'
  | 'signing-key-not-created'
  | 'signing-key-compatible'
  | 'signing-key-rotation-due'
  | 'secret-configuration-invalid'
  | 'signing-key-unreadable';

export interface CmsAuthSigningReadiness {
  readonly ok: boolean;
  readonly code: CmsAuthSigningReadinessCode;
  readonly message: string;
}

interface StoredSigningKey {
  readonly privateKey: string;
  readonly expiresAt: Date | null;
}

export async function inspectCmsAuthSigningKey(
  key: StoredSigningKey | undefined,
  environment: NodeJS.ProcessEnv = process.env,
  now = new Date()
): Promise<CmsAuthSigningReadiness> {
  let encryptionKey;
  try {
    encryptionKey =
      resolveCmsAuthSecretConfiguration(environment).encryptionKey;
  } catch {
    return {
      ok: false,
      code: 'secret-configuration-invalid',
      message: 'The authentication secret configuration is invalid.'
    };
  }

  if (!key) {
    return {
      ok: true,
      code: 'signing-key-not-created',
      message: 'The OAuth signing key will be created on first use.'
    };
  }
  if (key.expiresAt && key.expiresAt <= now) {
    return {
      ok: true,
      code: 'signing-key-rotation-due',
      message: 'The OAuth signing key is ready for automatic rotation.'
    };
  }

  try {
    const encryptedPrivateKey = JSON.parse(key.privateKey);
    if (typeof encryptedPrivateKey !== 'string') {
      throw new Error('The encrypted signing key is malformed.');
    }
    const privateKey = JSON.parse(
      await symmetricDecrypt({
        key: encryptionKey,
        data: encryptedPrivateKey
      })
    );
    if (
      !privateKey ||
      typeof privateKey !== 'object' ||
      typeof privateKey.d !== 'string'
    ) {
      throw new Error('The decrypted signing key is malformed.');
    }
  } catch {
    return {
      ok: false,
      code: 'signing-key-unreadable',
      message:
        'The OAuth signing key cannot be decrypted with the configured authentication secrets.'
    };
  }

  return {
    ok: true,
    code: 'signing-key-compatible',
    message:
      'The OAuth signing key is compatible with the configured authentication secrets.'
  };
}

export async function getCmsAuthSigningReadiness() {
  if (!db) {
    return {
      ok: true,
      code: 'database-not-configured',
      message: 'Persistent authentication is not configured.'
    } satisfies CmsAuthSigningReadiness;
  }
  const [latestKey] = await db
    .select({
      privateKey: jwks.privateKey,
      expiresAt: jwks.expiresAt
    })
    .from(jwks)
    .orderBy(desc(jwks.createdAt))
    .limit(1);
  return inspectCmsAuthSigningKey(latestKey);
}

export async function assertCmsAuthSigningReady() {
  const readiness = await getCmsAuthSigningReadiness();
  if (!readiness.ok) throw new Error(readiness.message);
  return readiness;
}
