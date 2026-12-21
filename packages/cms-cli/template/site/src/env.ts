import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * The site's canonical origin. It is optional: the server reads
 * `PUBLIC_SITE_URL`, or `ORIGIN`, from its own environment, and the SEO
 * components fall back to the request origin. A static build reads the value
 * from `.env` or the build environment.
 */
export const variables = defineEnvVars({
  PUBLIC_SITE_URL: {
    public: true,
    description: 'The public origin, such as https://example.com',
    schema: (input) => input
  }
});
