import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

import {
  GOOGLE_CALENDAR_LIST_READ_SCOPE,
  GOOGLE_CALENDAR_OWNED_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SHARED_EVENTS_SCOPE,
  GoogleCalendarIntegrationError,
  googleCalendarBounds,
  type GoogleCalendarOAuthClient,
  type GoogleCalendarAuthorizationCode,
  type GoogleCalendarAuthorizationRequest,
  type GoogleCalendarOAuthConfig,
  type GoogleCalendarPermissionProfile
} from './contracts';
import {
  boundedString,
  exactKeys,
  invalidConfig,
  invalidRequest,
  plainRecord,
  redirectUri
} from './validation';

const CONFIG_KEYS = new Set([
  'clientId',
  'clientSecret',
  'permissionProfile',
  'redirectUri'
]);
const CONFIG_REQUIRED_KEYS = new Set(CONFIG_KEYS);
const AUTHORIZATION_KEYS = new Set(['state']);
const AUTHORIZATION_CODE_KEYS = new Set(['code', 'codeVerifier']);
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/u;

interface NormalizedOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  readonly permissionProfile: GoogleCalendarPermissionProfile;
  readonly scopes: readonly string[];
}

function normalizeConfig(
  value: GoogleCalendarOAuthConfig
): NormalizedOAuthConfig {
  const input = plainRecord(value, true);
  exactKeys(input, CONFIG_KEYS, CONFIG_REQUIRED_KEYS, true);
  const permissionProfile = input.permissionProfile;
  if (permissionProfile !== 'owned' && permissionProfile !== 'shared')
    invalidConfig();
  return Object.freeze({
    clientId: boundedString(
      input.clientId,
      googleCalendarBounds.clientIdCharacters,
      { config: true }
    ),
    clientSecret: boundedString(
      input.clientSecret,
      googleCalendarBounds.clientSecretCharacters,
      {
        config: true
      }
    ),
    redirectUri: redirectUri(input.redirectUri),
    permissionProfile,
    scopes: Object.freeze([
      permissionProfile === 'owned'
        ? GOOGLE_CALENDAR_OWNED_EVENTS_SCOPE
        : GOOGLE_CALENDAR_SHARED_EVENTS_SCOPE,
      GOOGLE_CALENDAR_LIST_READ_SCOPE
    ])
  });
}

function makeClient(config: NormalizedOAuthConfig): OAuth2Client {
  return new OAuth2Client({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri
  });
}

function providerFailure(error: unknown): never {
  if (error instanceof GoogleCalendarIntegrationError) throw error;
  throw new GoogleCalendarIntegrationError('unavailable', true);
}

export function createGoogleCalendarOAuthClient(
  configValue: GoogleCalendarOAuthConfig
): GoogleCalendarOAuthClient {
  const config = normalizeConfig(configValue);
  return Object.freeze({
    async prepareAuthorization(
      requestValue: GoogleCalendarAuthorizationRequest
    ) {
      const request = plainRecord(requestValue);
      exactKeys(request, AUTHORIZATION_KEYS, AUTHORIZATION_KEYS);
      const state = boundedString(
        request.state,
        googleCalendarBounds.stateCharacters,
        {
          minimum: 32,
          token: true
        }
      );
      try {
        const client = makeClient(config);
        const verifier = await client.generateCodeVerifierAsync();
        if (
          !verifier.codeChallenge ||
          !CODE_VERIFIER.test(verifier.codeVerifier)
        )
          invalidRequest();
        const url = client.generateAuthUrl({
          access_type: 'offline',
          include_granted_scopes: true,
          prompt: 'consent',
          scope: [...config.scopes],
          state,
          code_challenge_method: CodeChallengeMethod.S256,
          code_challenge: verifier.codeChallenge
        });
        return Object.freeze({ url, codeVerifier: verifier.codeVerifier });
      } catch (error) {
        providerFailure(error);
      }
    },

    async exchangeAuthorizationCode(
      requestValue: GoogleCalendarAuthorizationCode
    ) {
      const request = plainRecord(requestValue);
      exactKeys(request, AUTHORIZATION_CODE_KEYS, AUTHORIZATION_CODE_KEYS);
      const code = boundedString(
        request.code,
        googleCalendarBounds.codeCharacters
      );
      const codeVerifier = boundedString(request.codeVerifier, 128);
      if (!CODE_VERIFIER.test(codeVerifier)) invalidRequest();
      try {
        const client = makeClient(config);
        const response = await client.getToken({ code, codeVerifier });
        const refreshToken = boundedString(
          response.tokens.refresh_token,
          googleCalendarBounds.refreshTokenCharacters
        );
        const accessToken = boundedString(response.tokens.access_token, 8_192);
        const info = await client.getTokenInfo(accessToken);
        const scopes = [...new Set(info.scopes)].sort();
        if (config.scopes.some((scope) => !scopes.includes(scope))) {
          throw new GoogleCalendarIntegrationError('forbidden', false);
        }
        return Object.freeze({
          refreshToken,
          grantedScopes: Object.freeze(scopes)
        });
      } catch (error) {
        if (error instanceof GoogleCalendarIntegrationError) throw error;
        throw new GoogleCalendarIntegrationError('unauthorized', false);
      }
    },

    createAccessTokenProvider(refreshTokenValue: string) {
      const refreshToken = boundedString(
        refreshTokenValue,
        googleCalendarBounds.refreshTokenCharacters,
        { config: true }
      );
      const client = makeClient(config);
      client.setCredentials({ refresh_token: refreshToken });
      return Object.freeze({
        async getAccessToken() {
          try {
            const result = await client.getAccessToken();
            return boundedString(result.token, 8_192, { config: true });
          } catch {
            throw new GoogleCalendarIntegrationError('unauthorized', false);
          }
        }
      });
    }
  });
}
