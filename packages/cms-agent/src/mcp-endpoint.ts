import type { RequestEvent } from '@sveltejs/kit';
import { authenticateApiRequest } from '@carlinacms/sveltekit/server/api/auth';
import { agentResource } from '@carlinacms/sveltekit/server/oauth-resource-config';
import { allowedMcpOrigins } from './mcp-config';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';

/** The authenticated credential, in the shape the MCP SDK passes to tools. */
export interface McpAuthInfo {
  readonly token: string;
  readonly clientId: string;
  readonly scopes: string[];
  readonly expiresAt?: number;
  readonly resource?: URL;
  readonly extra?: Record<string, unknown>;
}

export interface McpRequestHandler {
  fetch(
    request: Request,
    options: { authInfo: McpAuthInfo }
  ): Promise<Response>;
}

export interface McpEndpointOptions {
  /** The installation's MCP server, for example from `createCmsMcpHandler`. */
  readonly handler: McpRequestHandler;
  /** The site definition's `agent.appPasswordHeader`, allowed in CORS preflight. */
  readonly appPasswordHeader: string;
}

type McpEvent = Pick<RequestEvent, 'request' | 'getClientAddress'>;

function withCors(response: Response, origin: string | null) {
  if (!origin || !allowedMcpOrigins().has(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set(
    'Access-Control-Expose-Headers',
    'MCP-Session-Id, WWW-Authenticate, Idempotency-Replayed'
  );
  const vary = new Set(
    (headers.get('Vary') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  );
  vary.add('Origin');
  headers.set('Vary', [...vary].join(', '));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

/**
 * The `/api/mcp` endpoint: browser-origin checks, API credential
 * authentication with an OAuth challenge, and CORS for allowed origins.
 */
export function createMcpEndpoint(options: McpEndpointOptions) {
  const allowedHeaders = [
    'Authorization',
    'Content-Type',
    'Accept',
    'MCP-Protocol-Version',
    'MCP-Session-Id',
    'Last-Event-ID',
    // The 2026-07-28 revision sends its method and tool or resource name as
    // body-derived routing headers (SEP-2243), so a browser must be allowed
    // to send both. Its `Mcp-Param-<name>` headers are named by each tool's
    // own `x-mcp-header` declaration and the SDK mirrors them only outside a
    // browser, so no fixed name belongs here.
    'Mcp-Method',
    'Mcp-Name',
    options.appPasswordHeader
  ].join(', ');

  const handle = async ({ request, getClientAddress }: McpEvent) => {
    const origin = request.headers.get('origin');
    if (origin && !allowedMcpOrigins().has(origin)) {
      return Response.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32000, message: 'Forbidden Origin header.' }
        },
        { status: 403 }
      );
    }
    const authentication = await authenticateApiRequest(
      request,
      getClientAddress(),
      [],
      // The consent screen offers every scope whatever the client asks for.
      // Naming them all here also brings that screen back when a person signs
      // a client in again, so they can change what they chose.
      [...API_SCOPES]
    );
    if (!authentication.ok) return withCors(authentication.response, origin);
    const credential = authentication.credential;
    const authInfo: McpAuthInfo = {
      token: credential.token,
      clientId: credential.clientId,
      scopes: credential.scopes,
      expiresAt: credential.expiresAt,
      resource: new URL(agentResource()),
      extra: { credential }
    };
    return withCors(await options.handler.fetch(request, { authInfo }), origin);
  };

  const preflight = ({ request }: McpEvent) => {
    const origin = request.headers.get('origin');
    if (!origin || !allowedMcpOrigins().has(origin)) {
      return Response.json(
        {
          error: {
            code: 'forbidden_origin',
            message: 'This browser origin is not allowed.'
          }
        },
        { status: 403 }
      );
    }
    return withCors(
      new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': allowedHeaders,
          'Access-Control-Max-Age': '600'
        }
      }),
      origin
    );
  };

  return { GET: handle, POST: handle, DELETE: handle, OPTIONS: preflight };
}
