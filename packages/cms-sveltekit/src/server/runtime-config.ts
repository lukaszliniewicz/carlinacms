import { validateCmsRegistry } from '@carlinacms/core/cms-registry';
import { getConfiguredCmsRegistry } from '@carlinacms/core/application-context';
import { resolveCmsAuthSecretConfiguration } from '@carlinacms/sveltekit/server/auth-secrets';

const production = process.env.NODE_ENV === 'production';

export const contentFallbackAllowed =
  !production ||
  process.env.NODE_ENV === 'test' ||
  process.env.ALLOW_CONTENT_FALLBACK === 'true';

let validated = false;
let registryValidated = false;

export function validateRuntimeConfiguration() {
  if (!registryValidated) {
    validateCmsRegistry(getConfiguredCmsRegistry());
    registryValidated = true;
  }
  if (validated || !production) return;
  const problems: string[] = [];
  if (!process.env.DATABASE_URL && !contentFallbackAllowed)
    problems.push('DATABASE_URL is required');
  try {
    resolveCmsAuthSecretConfiguration(process.env);
  } catch (cause) {
    problems.push(
      cause instanceof Error
        ? cause.message
        : 'the authentication secret configuration is invalid'
    );
  }
  const origin = process.env.ORIGIN ?? process.env.PUBLIC_SITE_URL;
  if (!origin) problems.push('ORIGIN or PUBLIC_SITE_URL is required');
  else {
    try {
      const parsed = new URL(origin);
      if (!contentFallbackAllowed && parsed.protocol !== 'https:')
        problems.push('the production origin must use HTTPS');
    } catch {
      problems.push('ORIGIN/PUBLIC_SITE_URL must be an absolute URL');
    }
  }
  if (process.env.DATABASE_URL && !process.env.MEDIA_ROOT)
    problems.push('MEDIA_ROOT is required with persistent content');
  if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)) {
    problems.push('SMTP_USER and SMTP_PASSWORD must be configured together');
  }
  if (problems.length)
    throw new Error(
      `Invalid production configuration: ${problems.join('; ')}.`
    );
  validated = true;
}

export function requirePersistentContent(feature: string) {
  if (!process.env.DATABASE_URL && !contentFallbackAllowed) {
    throw new Error(`${feature} requires a configured database.`);
  }
}
